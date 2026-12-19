/**
 * E2E — first launch (SPEC §27: « premier lancement »).
 *
 * Runs against the shared Playwright webServer (fresh data directory per run,
 * see playwright.config.ts). The test first resets the instance to a pristine
 * state through the real API (organisation deletion is a browser-only
 * /internal/ui operation, SPEC §16.2) so it is independent of file order, then
 * walks the onboarding screen exactly as a first-time user would.
 *
 * Selectors rely on accessible roles/labels actually present in src/web
 * (no data-testid exists in the application).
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

/** Returns the instance to a pristine, not-onboarded state (real API only). */
async function resetInstance(request: APIRequestContext): Promise<void> {
  const orgs = await call(request, 'GET', '/orgs');
  for (const org of (orgs.json.items as Array<{ id: string; name: string }>) ?? []) {
    // Browser-only deletion route (SPEC §16.2): lives under /internal/ui, not
    // /api/v1, and requires the double confirmation body.
    let status = 0;
    for (let attempt = 0; attempt < 3 && status !== 200; attempt += 1) {
      const response = await request.fetch(`${ORIGIN}/internal/ui/orgs/${org.id}/delete`, {
        method: 'POST',
        headers: HEADERS,
        data: JSON.stringify({ confirmationName: org.name, exportConfirmed: true, doubleConfirmation: 'DELETE' }),
      });
      status = response.status();
      if (status === 429) await new Promise((resolvePromise) => setTimeout(resolvePromise, 1500));
    }
    expect(status).toBe(200);
  }
  const instance = await call(request, 'GET', '/instance');
  const updated = await call(
    request,
    'PUT',
    '/instance',
    { mode: 'single', language: 'fr', onboarded: false },
    { 'If-Match': `"${String(instance.json.revision)}"` },
  );
  expect(updated.status).toBe(200);
}

test.describe('first launch', () => {
  test('onboarding creates the first organisation and lands on the dashboard, FR then EN', async ({
    page,
    request,
  }) => {
    await resetInstance(request);

    await page.goto('/');
    // Onboarding screen (French by default on a fresh browser context).
    await expect(page.getByRole('heading', { name: 'Bienvenue dans ASTRÉE MS' })).toBeVisible();

    // Working mode: several organisations (radio wrapped in its label).
    await page.getByText('Plusieurs organisations', { exact: true }).click();
    await expect(page.locator('input[name="mode"][value="multiple"]')).toBeChecked();

    // First organisation name.
    await page.locator('#onboarding-org').fill('Organisation E2E Launch (fictif)');
    await page.getByRole('button', { name: 'Commencer' }).click();

    // Dashboard in multi-organisation mode: heading + organisation selector.
    await expect(page.getByRole('heading', { name: 'Tableau de bord' })).toBeVisible();
    await expect(page.getByLabel('Organisation')).toBeVisible();

    // The created organisation is selectable in the header selector.
    const selector = page.getByLabel('Organisation');
    await expect(selector.locator('option', { hasText: 'Organisation E2E Launch (fictif)' })).toHaveCount(1);

    // FR → EN switch in the header (accessible buttons, aria-pressed).
    await page.getByRole('button', { name: 'EN', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('link', { name: 'Breaches', exact: true })).toBeVisible();

    // EN → FR.
    await page.getByRole('button', { name: 'FR', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Tableau de bord' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  });
});
