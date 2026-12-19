/**
 * E2E — multi-organisation mode: header selector, data partitioning between
 * organisations, and import of a processor alert package on the controller
 * side (SPEC §27: « mode plusieurs organisations », « import du paquet »;
 * §4.1, §10.5).
 *
 * Self-sufficient: creates two organisations (one processor-side, one
 * controller-side) through the real API, then imports the alert package through
 * the real controller-side UI and verifies the resulting deadline and partition.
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
  'parties:read',
  'parties:write',
  'processor_records:read',
  'processor_records:write',
  'breaches:read',
  'breaches:write',
  'processor_alerts:prepare',
  'imports:write',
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

async function createSetupKey(request: APIRequestContext, orgIds: string[], label: string): Promise<void> {
  const created = await callLocal(request, 'POST', '/keys', {
    label,
    type: 'integration',
    scopes: [...SETUP_SCOPES],
    orgIds,
  });
  expect(created.status).toBe(201);
  bearer = (created.json as { secret: string }).secret;
}

async function gotoHash(page: Page, hash: string): Promise<void> {
  await page.evaluate((value) => {
    window.location.hash = value;
  }, hash);
}

const ORG_A = 'E2E Multi A — sous-traitant (fictif)';
const ORG_B = 'E2E Multi B — responsable (fictif)';
const ST_RECORD_NAME = 'E2E ST record for client (fictif)';
const BREACH_DESCRIPTION = 'E2E multi-org breach — processor side (fictif)';

test.describe('multi-organisation mode', () => {
  test('selector switches organisations, data stays partitioned, alert package imports with 72 h from receipt', async ({
    page,
    request,
  }) => {
    await ensureOnboarded(request);
    const orgA = await ensureOrg(request, ORG_A, { roles: ['processor'] });
    const orgB = await ensureOrg(request, ORG_B, { roles: ['controller'] });
    const orgAId = orgA.id as string;
    const orgBId = orgB.id as string;
    // One setup key covering both organisations (its own rate-limit bucket).
    await createSetupKey(request, [orgAId, orgBId], 'E2E setup key — multi-org (fictif)');

    /* ---- Processor-side data in org A: client, ST record, breach, alert ---- */
    const party = await call(request, 'POST', `/orgs/${orgAId}/parties`, {
      name: 'Client E2E Multi (fictif)',
      types: ['client'],
      alertHours: 24,
      language: 'fr',
      contractReference: 'E2E-MULTI-CONTRACT-001',
    });
    expect(party.status).toBe(201);
    const clientId = (party.json as IdDto).id;

    const processor = await call(request, 'POST', `/orgs/${orgAId}/processor-records`, {
      name: ST_RECORD_NAME,
      clientId,
      processingCategories: ['Payroll processing'],
      securityMeasures: ['MFA', 'Encryption at rest'],
      contractReference: 'E2E-MULTI-CONTRACT-001',
      article283Clauses: ['instructions'],
      alertHours: 24,
    });
    expect(processor.status).toBe(201);
    const processorId = (processor.json as IdDto).id;

    const awarenessAt = new Date(Date.now() - 3_600_000).toISOString();
    const breach = await call(request, 'POST', `/orgs/${orgAId}/breaches`, {
      awarenessAt,
      description: BREACH_DESCRIPTION,
      nature: ['confidentiality'],
      circumstances: ['wrong_recipient'],
      affectedPeopleCount: 10,
      affectedRecordCount: 20,
      processorRecordIds: [processorId],
      clientCounts: [{ clientId, people: 10, records: 20 }],
      dpcCategory: 'simple',
      eiLevel: 'limited',
      measuresTaken: 'Recall requested (fictive).',
    });
    expect(breach.status).toBe(201);
    const breachId = (breach.json as IdDto).id;

    const alert = await call(request, 'POST', `/orgs/${orgAId}/breaches/${breachId}/alerts`, { clientId });
    expect(alert.status).toBe(201);
    const alertId = (alert.json as IdDto).id;
    const pkg = await call(request, 'GET', `/orgs/${orgAId}/alerts/${alertId}/package`);
    expect(pkg.status).toBe(200);
    expect(pkg.json.schema).toBe('astree.processor-alert/v1');

    /* ---- Header selector switches organisations ---- */
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Tableau de bord' })).toBeVisible();
    const selector = page.getByLabel('Organisation');
    await expect(selector).toBeVisible();
    await expect(selector.locator('option', { hasText: ORG_A })).toHaveCount(1);
    await expect(selector.locator('option', { hasText: ORG_B })).toHaveCount(1);
    await selector.selectOption({ label: ORG_A });

    // Org A sees its processor record.
    await gotoHash(page, '#/records/processor');
    await expect(page.getByRole('link', { name: ST_RECORD_NAME })).toBeVisible();

    // Org B does not see org A's record (partitioning, SPEC §4.1).
    await selector.selectOption({ label: ORG_B });
    await gotoHash(page, '#/records/processor');
    await expect(page.getByText(/Aucune fiche/)).toBeVisible();
    await expect(page.getByRole('link', { name: ST_RECORD_NAME })).toHaveCount(0);

    // ... and org A still sees it when switching back.
    await selector.selectOption({ label: ORG_A });
    await gotoHash(page, '#/records/processor');
    await expect(page.getByRole('link', { name: ST_RECORD_NAME })).toBeVisible();

    /* ---- Import the alert package through the controller-side UI (org B) ---- */
    await selector.selectOption({ label: ORG_B });
    await gotoHash(page, '#/breaches');
    const importPanel = page.locator('details').filter({ hasText: 'Importer un paquet d’alerte' });
    await importPanel.locator('summary').click();
    await importPanel.locator('#import-alert-package').fill(JSON.stringify(pkg.json));
    const importResponsePromise = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        response.url().includes(`/orgs/${orgBId}/imports/processor-alert`),
    );
    await importPanel.getByRole('button', { name: 'Créer', exact: true }).click();
    const importResponse = await importResponsePromise;
    expect(importResponse.status()).toBe(201);
    const imported = (await importResponse.json()) as {
      breach: {
        id: string;
        controllerDeadline: string;
        data: { importedFromAlert: boolean; awarenessAt: string };
      };
    };
    const importedBreach = imported.breach;
    expect(importedBreach.data.importedFromAlert).toBe(true);
    // Receipt is the default awareness timestamp; the controller's 72 h start there (art. 33.2).
    expect(Date.parse(importedBreach.controllerDeadline) - Date.parse(importedBreach.data.awarenessAt)).toBe(72 * 3_600_000);

    // The imported breach is visible in org B's register only.
    await expect(page.getByRole('link', { name: BREACH_DESCRIPTION })).toBeVisible();
    const orgABreaches = await call(request, 'GET', `/orgs/${orgAId}/breaches?limit=100`);
    const orgBBreaches = await call(request, 'GET', `/orgs/${orgBId}/breaches?limit=100`);
    expect(((orgABreaches.json.items as Json[]) ?? []).filter((item) => item.id === importedBreach.id)).toHaveLength(0);
    expect(((orgBBreaches.json.items as Json[]) ?? []).filter((item) => item.id === importedBreach.id)).toHaveLength(1);
  });
});
