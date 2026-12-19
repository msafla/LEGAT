/**
 * E2E — DPIA screening (AIPD) and obligations (SPEC §27: « criblage AIPD,
 * obligations »; §11, §12).
 *
 * Self-sufficient: creates its own public-body organisation (which triggers
 * the mandatory-DPO obligation, art. 37.1.a) and a controller record whose
 * data prefill three WP248 criteria, then drives the screening and the
 * obligations page from the UI.
 *
 * Rate limiting (SPEC §25): setup/verification calls go through a per-spec
 * integration API key (the server keys its rate-limit bucket by apiKeyId);
 * instance-admin operations stay on the local identity.
 */
import { expect, test } from '@playwright/test';
import type { APIRequestContext, Page } from '@playwright/test';

const ORIGIN = 'http://127.0.0.1:4318';
const API = `${ORIGIN}/api/v1`;
const HEADERS = {
  Origin: ORIGIN,
  'X-Astree-Request': '1',
  'Content-Type': 'application/json',
  'Accept-Language': 'fr',
};

const SETUP_SCOPES = [
  'organisations:read',
  'controller_records:read',
  'controller_records:write',
  'dpia_screening:read',
  'dpia_screening:write',
  'obligations:read',
  'obligations:override',
] as const;

type Json = Record<string, unknown>;
type IdDto = { id: string; revision: number };

let bearer: string | null = null;

async function call(
  request: APIRequestContext,
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
  useBearer = true,
): Promise<{ status: number; json: Json }> {
  const merged: Record<string, string> = { ...HEADERS, ...headers };
  if (useBearer && bearer) merged.Authorization = `Bearer ${bearer}`;
  let last: { status: number; json: Json } = { status: 0, json: {} };
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const response = await request.fetch(`${API}${path}`, {
      method,
      headers: merged,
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
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 1500));
  }
  return last;
}

async function callLocal(
  request: APIRequestContext,
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<{ status: number; json: Json }> {
  return call(request, method, path, body, headers, false);
}

async function ensureOnboarded(request: APIRequestContext): Promise<void> {
  const instance = await callLocal(request, 'GET', '/instance');
  if (instance.json.onboarded === true && instance.json.mode === 'multiple') return;
  const updated = await callLocal(
    request,
    'PUT',
    '/instance',
    { mode: 'multiple', language: 'fr', onboarded: true },
    { 'If-Match': `"${String(instance.json.revision)}"` },
  );
  expect(updated.status).toBe(200);
}

async function ensureOrg(request: APIRequestContext, name: string, input: Json = {}): Promise<Json> {
  const orgs = await callLocal(request, 'GET', '/orgs');
  const existing = ((orgs.json.items as Json[]) ?? []).find((org) => org.name === name);
  if (existing) return existing;
  const created = await callLocal(request, 'POST', '/orgs', {
    name,
    roles: ['controller'],
    exportLanguage: 'fr',
    establishedInEu: true,
    ...input,
  });
  expect(created.status).toBe(201);
  return created.json;
}

async function createSetupKey(request: APIRequestContext, orgId: string, label: string): Promise<void> {
  const created = await callLocal(request, 'POST', '/keys', {
    label,
    type: 'integration',
    scopes: [...SETUP_SCOPES],
    orgIds: [orgId],
  });
  expect(created.status).toBe(201);
  bearer = (created.json as { secret: string }).secret;
}

async function gotoHash(page: Page, hash: string): Promise<void> {
  await page.evaluate((value) => {
    window.location.hash = value;
  }, hash);
}

const ORG_NAME = 'E2E DPIA Org (fictif)';

test.describe('DPIA screening and obligations', () => {
  test('screening concludes "AIPD nécessaire", DPO obligation alert shows, override works', async ({
    page,
    request,
  }) => {
    await ensureOnboarded(request);
    // Public body without a designated DPO -> obligation « dpo » applicable
    // with the alert « DPO obligatoire, aucun DPO renseigné » (art. 37.1.a).
    const org = await ensureOrg(request, ORG_NAME, { publicBody: true });
    const orgId = org.id as string;
    await createSetupKey(request, orgId, 'E2E setup key — dpia (fictif)');

    // Record prefilling three WP248 criteria: sensitive data, vulnerable
    // people (minors) and large scale.
    const created = await call(request, 'POST', `/orgs/${orgId}/controller-records`, {
      name: 'E2E cantine scolaire (fictif)',
      purposes: [
        {
          text: 'Gérer les inscriptions et les régimes alimentaires de la cantine scolaire',
          legalBasis: 'public_task',
          coreActivity: true,
        },
      ],
      dataSubjectCategories: ['Enfants scolarisés', 'Parents'],
      minors: true,
      vulnerablePeople: true,
      volumeBand: '1000_10000',
      dataCategories: [
        { name: 'Identité et coordonnées' },
        {
          name: 'Régime alimentaire (donnée de santé)',
          sensitive: true,
          article92Condition: 'Art. 9.2.a — autorisation explicite des représentants légaux',
        },
      ],
      source: 'person',
      recipientNames: ['Service cantine'],
      retentions: [{ category: 'Dossiers', activeDuration: 'Durée de la scolarité', startPoint: 'Dernière inscription' }],
      securityMeasures: ['Accès par rôles', 'Chiffrement au repos'],
    });
    expect(created.status).toBe(201);
    const recordId = (created.json as IdDto).id;

    await page.addInitScript((id) => {
      try {
        localStorage.setItem('astree.orgId', id);
        localStorage.setItem('astree.lang', 'fr');
      } catch {
        /* ignore */
      }
    }, orgId);

    /* ---- DPIA screening from the record page ---- */
    await page.goto(`/#/records/controller/${recordId}`);
    const dpiaPanel = page.getByRole('region', { name: 'Criblage AIPD (art. 35)' });
    await expect(dpiaPanel).toBeVisible();
    // Preview computed from the record: three criteria -> required.
    await expect(dpiaPanel.getByText('AIPD nécessaire', { exact: true })).toBeVisible();
    await expect(dpiaPanel.locator('#dpia-criterion-sensitive_data')).toBeChecked();
    await expect(dpiaPanel.locator('#dpia-criterion-large_scale')).toBeChecked();
    await expect(dpiaPanel.locator('#dpia-criterion-vulnerable_people')).toBeChecked();

    // A human confirms the criteria and saves the screening.
    await dpiaPanel.locator('#dpia-confirmed').check();
    await dpiaPanel.getByRole('button', { name: 'Enregistrer le criblage' }).click();
    await expect(dpiaPanel.getByText('Criblage enregistré.')).toBeVisible();
    await expect(dpiaPanel.getByText('Trace du calcul')).toBeVisible();
    const dpia = await call(request, 'GET', `/orgs/${orgId}/controller-records/${recordId}/dpia`);
    expect(dpia.json.conclusion).toBe('required');
    expect(dpia.json.confirmed).toBe(true);

    /* ---- Obligations page ---- */
    await gotoHash(page, '#/obligations');
    const dpoCard = page.locator('article', { hasText: 'Désigner un DPO' });
    await expect(dpoCard).toBeVisible();
    await expect(dpoCard.getByText('Applicable', { exact: true })).toBeVisible();
    await expect(dpoCard.getByText('DPO obligatoire, aucun DPO renseigné')).toBeVisible();

    const dpiaCard = page.locator('article', { hasText: 'Réaliser une AIPD lorsque nécessaire' });
    await expect(dpiaCard).toBeVisible();
    await expect(dpiaCard.getByText(/AIPD nécessaire non référencée/)).toBeVisible();

    /* ---- Human override of an obligation (audited) ---- */
    const infoCard = page.locator('article', { hasText: 'Information des personnes' });
    await infoCard.getByRole('button', { name: /Forcer/ }).click();
    const overrideDialog = page.getByRole('dialog');
    await overrideDialog.locator('#override-justification').fill('Exception E2E justifiée (fictif).');
    await overrideDialog.getByRole('button', { name: 'Confirmer' }).click();
    await expect(page.getByText('Exception enregistrée.')).toBeVisible();
    await expect(infoCard.getByText('Non applicable', { exact: true })).toBeVisible();
    await expect(infoCard.getByText('Forcée par une personne')).toBeVisible();
  });
});
