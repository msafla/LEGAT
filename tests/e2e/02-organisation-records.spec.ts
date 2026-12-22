/**
 * E2E — organisation profile, parties, controller (RT) and processor (ST)
 * records (SPEC §27: « organisation, fiche RT, fiche ST »).
 *
 * Self-sufficient: ensures onboarding + its own organisation through the real
 * API, then drives the interface with accessible selectors (labels, roles,
 * field ids present in src/web). Record validation is exercised from the UI on
 * records whose Article 30 fields were filled through the API.
 *
 * Rate limiting (SPEC §25, 120 req/min): setup and verification calls go
 * through a dedicated integration API key — the server keys its rate-limit
 * bucket by apiKeyId — so the browser keeps the loopback IP bucket for the UI
 * traffic only. Instance-admin operations (PUT /instance, POST /orgs) stay on
 * the local identity, as API keys cannot hold that role.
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

/** Scopes granted to the per-spec setup key (integration type). */
const SETUP_SCOPES = [
  'organisations:read',
  'parties:read',
  'parties:write',
  'controller_records:read',
  'controller_records:write',
  'controller_records:validate',
  'processor_records:read',
  'processor_records:write',
  'processor_records:validate',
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

/** Instance-admin operations cannot use an API key: local identity only. */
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
    roles: ['controller', 'processor'],
    exportLanguage: 'fr',
    establishedInEu: true,
    ...input,
  });
  expect(created.status).toBe(201);
  return created.json;
}

/** Creates the per-spec setup key; subsequent call()s use its own rate bucket. */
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

/** SPA hash navigation without a document reload (no instance/orgs refetch). */
async function gotoHash(page: Page, hash: string): Promise<void> {
  await page.evaluate((value) => {
    window.location.hash = value;
  }, hash);
}

const ORG_NAME = 'E2E Records Org (fictif)';

const VALID_CONTROLLER = {
  name: 'E2E recruitment processing (fictif)',
  purposes: [
    {
      text: 'Evaluate applications for open positions',
      legalBasis: 'legitimate_interest',
      legitimateInterest: 'Fill open positions with qualified candidates',
    },
  ],
  dataSubjectCategories: ['Job candidates'],
  dataCategories: [{ name: 'Identity and contact details' }],
  recipientNames: ['Human resources team'],
  retentions: [{ category: 'Identity and contact details', activeDuration: '2 years', startPoint: 'Last candidate contact' }],
  securityMeasures: ['Role-based access control', 'Encryption at rest'],
};

test.describe('organisation and records', () => {
  test('profile edit, party creation, RT/ST record creation and validation from the UI', async ({
    page,
    request,
  }) => {
    await ensureOnboarded(request);
    const org = await ensureOrg(request, ORG_NAME, { sector: 'Initial sector (fictif)' });
    const orgId = org.id as string;
    await createSetupKey(request, orgId, 'E2E setup key — records (fictif)');

    // Pre-select the organisation before the first document load.
    await page.addInitScript((id) => {
      try {
        localStorage.setItem('astree.orgId', id);
        localStorage.setItem('astree.lang', 'fr');
      } catch {
        /* ignore */
      }
    }, orgId);

    /* ---- Organisation profile ---- */
    await page.goto('/#/organisation');
    await expect(page.locator('#org-name')).toHaveValue(ORG_NAME);
    await page.locator('#org-sector').fill('Secteur E2E modifié (fictif)');
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await expect(page.getByText('Profil enregistré.')).toBeVisible();
    const saved = await call(request, 'GET', `/orgs/${orgId}`);
    expect(saved.json.sector).toBe('Secteur E2E modifié (fictif)');

    /* ---- Party (client) creation through the dialog ---- */
    await page.getByRole('tab', { name: 'Parties prenantes' }).click();
    await page.getByRole('button', { name: 'Ajouter une partie' }).click();
    const partyDialog = page.getByRole('dialog');
    await partyDialog.locator('#party-name').fill('Client E2E (fictif)');
    await partyDialog.locator('#party-type-client').check();
    await partyDialog.locator('#party-alert-hours').fill('24');
    await partyDialog.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await expect(page.getByRole('cell', { name: 'Client E2E (fictif)' })).toBeVisible();
    const parties = await call(request, 'GET', `/orgs/${orgId}/parties?limit=100`);
    const client = ((parties.json.items as Json[]) ?? []).find((party) => party.name === 'Client E2E (fictif)') as IdDto;
    expect(client.id).toBeTruthy();

    /* ---- Controller (RT) record created from the UI stays a draft ---- */
    await gotoHash(page, '#/records/controller');
    await page.getByRole('button', { name: 'Nouvelle fiche' }).click();
    const recordDialog = page.getByRole('dialog');
    await recordDialog.locator('#new-record-name').fill('Brouillon RT créé depuis l’UI (fictif)');
    await recordDialog.getByRole('button', { name: 'Créer' }).click();
    await expect(page.getByText('Fiche créée en brouillon.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Brouillon RT créé depuis l’UI (fictif)' })).toBeVisible();

    // The draft shows its missing Article 30 fields in the guidance panel.
    await page.getByRole('link', { name: 'Brouillon RT créé depuis l’UI (fictif)' }).click();
    await expect(page.getByText('Champs manquants')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Valider la fiche' })).toBeVisible();

    /* ---- A complete RT record is validated from the UI ---- */
    const createdController = await call(request, 'POST', `/orgs/${orgId}/controller-records`, VALID_CONTROLLER);
    expect(createdController.status).toBe(201);
    const controllerId = (createdController.json as IdDto).id;
    await gotoHash(page, `#/records/controller/${controllerId}`);
    await page.getByRole('button', { name: 'Valider la fiche' }).click();
    await expect(page.getByText('Fiche validée : elle devient la version de référence du registre.')).toBeVisible();
    await expect(page.getByText('Validée', { exact: true }).first()).toBeVisible();
    const validatedController = await call(request, 'GET', `/orgs/${orgId}/controller-records/${controllerId}`);
    expect(validatedController.json.status).toBe('validated');

    /* ---- Processor (ST) record: UI draft + API-complete record validated from the UI ---- */
    await gotoHash(page, '#/records/processor');
    await page.getByRole('button', { name: 'Nouvelle fiche' }).click();
    const stDialog = page.getByRole('dialog');
    await stDialog.locator('#new-record-name').fill('Brouillon ST créé depuis l’UI (fictif)');
    await stDialog.getByRole('button', { name: 'Créer' }).click();
    await expect(page.getByText('Fiche créée en brouillon.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Brouillon ST créé depuis l’UI (fictif)' })).toBeVisible();

    const createdProcessor = await call(request, 'POST', `/orgs/${orgId}/processor-records`, {
      name: 'E2E payroll processing for client (fictif)',
      clientId: client.id,
      processingCategories: ['Payroll processing'],
      securityMeasures: ['MFA', 'Encryption at rest'],
      contractReference: 'E2E-CONTRACT-001',
      article283Clauses: ['instructions'],
      alertHours: 24,
    });
    expect(createdProcessor.status).toBe(201);
    const processorId = (createdProcessor.json as IdDto).id;
    await gotoHash(page, `#/records/processor/${processorId}`);
    await page.getByRole('button', { name: 'Valider la fiche' }).click();
    await expect(page.getByText('Fiche validée : elle devient la version de référence du registre.')).toBeVisible();
    const validatedProcessor = await call(request, 'GET', `/orgs/${orgId}/processor-records/${processorId}`);
    expect(validatedProcessor.json.status).toBe('validated');
  });
});
