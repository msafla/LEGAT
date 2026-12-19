/**
 * E2E — API keys (create, single-display secret, revoke) and FR/EN bilingualism
 * (SPEC §27: « clés », « FR/EN »; §17, §21).
 *
 * Self-sufficient: ensures onboarding + its own organisation through the real
 * API, then drives the keys page and the header language switch from the UI.
 */
import { expect, test } from '@playwright/test';
import type { APIRequestContext } from '@playwright/test';

const ORIGIN = 'http://127.0.0.1:4318';
const API = `${ORIGIN}/api/v1`;
const HEADERS = {
  Origin: ORIGIN,
  'X-Astree-Request': '1',
  'Content-Type': 'application/json',
  'Accept-Language': 'fr',
};

type Json = Record<string, unknown>;

async function call(
  request: APIRequestContext,
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<{ status: number; json: Json }> {
  let last: { status: number; json: Json } = { status: 0, json: {} };
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const response = await request.fetch(`${API}${path}`, {
      method,
      headers: { ...HEADERS, ...headers },
      data: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    let json: Json = {};
    try {
      json = JSON.parse(text) as Json;
    } catch {
      json = { raw: text };
    }
    last = { status: response.status(), json };
    if (response.status() !== 429) return last;
    // Rate limit (SPEC §25): back off briefly and retry.
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 1500));
  }
  return last;
}

async function ensureOnboarded(request: APIRequestContext): Promise<void> {
  const instance = await call(request, 'GET', '/instance');
  if (instance.json.onboarded === true && instance.json.mode === 'multiple') return;
  const updated = await call(
    request,
    'PUT',
    '/instance',
    { mode: 'multiple', language: 'fr', onboarded: true },
    { 'If-Match': `"${String(instance.json.revision)}"` },
  );
  expect(updated.status).toBe(200);
}

async function ensureOrg(request: APIRequestContext, name: string): Promise<Json> {
  const orgs = await call(request, 'GET', '/orgs');
  const existing = ((orgs.json.items as Json[]) ?? []).find((org) => org.name === name);
  if (existing) return existing;
  const created = await call(request, 'POST', '/orgs', {
    name,
    roles: ['controller'],
    exportLanguage: 'fr',
    establishedInEu: true,
  });
  expect(created.status).toBe(201);
  return created.json;
}

const ORG_NAME = 'E2E Keys Org (fictif)';
const KEY_LABEL = 'Clé E2E (fictif)';

test.describe('API keys and bilingualism', () => {
  test('key created with one-time secret, listed, revoked; FR/EN switch updates the UI', async ({
    page,
    request,
  }) => {
    await ensureOnboarded(request);
    await ensureOrg(request, ORG_NAME);

    await page.goto('/#/keys');
    await expect(page.getByRole('heading', { name: 'Clés d’API' })).toBeVisible();

    /* ---- Create a key ---- */
    await page.getByRole('button', { name: 'Créer une clé' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.locator('#key-label').fill(KEY_LABEL);
    // Default scope definitions:read and all organisations are pre-checked.
    await expect(dialog.locator('#scope-definitions\\:read')).toBeChecked();
    await dialog.getByRole('button', { name: 'Créer' }).click();

    // The secret is displayed exactly once.
    await expect(dialog.getByText('Clé secrète — affichée une seule fois')).toBeVisible();
    const secretCode = dialog.locator('code', { hasText: 'astree_k1_' });
    await expect(secretCode).toBeVisible();
    const secretText = (await secretCode.textContent()) ?? '';
    expect(secretText.startsWith('astree_k1_')).toBe(true);
    await expect(dialog.getByText(/Copiez-la maintenant/)).toBeVisible();
    await dialog.getByRole('button', { name: 'Fermer' }).click();

    // The key is listed with its prefix…lastFour and « Active » badge.
    const card = page.locator('article', { hasText: KEY_LABEL });
    await expect(card).toBeVisible();
    await expect(card.getByText('Active', { exact: true })).toBeVisible();
    await expect(card.locator('p.font-mono')).toContainText('…');
    const keys = await call(request, 'GET', '/keys');
    const created = ((keys.json.items as Json[]) ?? []).find((key) => key.label === KEY_LABEL) as {
      id: string;
      prefix: string;
      lastFour: string;
      revokedAt: string | null;
    };
    expect(created.id).toBeTruthy();
    expect(created.revokedAt).toBeNull();
    // Only the prefix and last four characters remain visible: the full secret
    // is never stored nor re-displayed (SHA-256 fingerprint server-side only).
    expect(JSON.stringify(keys.json)).not.toContain(secretText);
    expect(JSON.stringify(keys.json)).toContain(created.prefix);

    /* ---- Revoke the key ---- */
    await card.getByRole('button', { name: 'Révoquer' }).click();
    const revokeDialog = page.getByRole('dialog');
    await expect(revokeDialog.getByText(/Révoquer immédiatement cette clé/)).toBeVisible();
    await revokeDialog.getByRole('button', { name: 'Révoquer' }).click();
    await expect(page.getByText('Clé révoquée.')).toBeVisible();
    await expect(card.getByText('Révoquée', { exact: true })).toBeVisible();
    const afterRevoke = await call(request, 'GET', '/keys');
    const revoked = ((afterRevoke.json.items as Json[]) ?? []).find((key) => key.label === KEY_LABEL) as {
      revokedAt: string | null;
    };
    expect(revoked.revokedAt).toBeTruthy();

    /* ---- FR / EN switch ---- */
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Tableau de bord' })).toBeVisible();
    await page.getByRole('button', { name: 'EN', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('link', { name: 'Obligations', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Breaches', exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'FR', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Tableau de bord' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
    await expect(page.getByRole('link', { name: 'Violations', exact: true })).toBeVisible();
  });
});
