/**
 * E2E — two-part breach, ENISA evaluation, CNIL notification preparation and
 * client alert package (SPEC §27: « violation à deux volets, notification
 * CNIL, paquet d'alerte »; §8–§10).
 *
 * Self-sufficient: builds its own organisation (controller + processor), a
 * client party, one RT and one ST record and the breach through the real API,
 * then drives the breach workspace from the UI. ASTRÉE MS never sends anything:
 * the notification and the alert package stay in « ready » state.
 *
 * Rate limiting (SPEC §25): setup/verification calls go through a per-spec
 * integration API key (the server keys its rate-limit bucket by apiKeyId);
 * instance-admin operations stay on the local identity.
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

const SETUP_SCOPES = [
  'organisations:read',
  'parties:read',
  'parties:write',
  'controller_records:read',
  'controller_records:write',
  'processor_records:read',
  'processor_records:write',
  'breaches:read',
  'breaches:write',
  'cnil_notifications:prepare',
  'processor_alerts:prepare',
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
    roles: ['controller', 'processor'],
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

const ORG_NAME = 'E2E Breach Org (fictif)';
const BREACH_DESCRIPTION = 'E2E fictive breach — payroll file sent to the wrong recipient';

test.describe('breach, CNIL notification and client alert', () => {
  test('two-part breach shows both countdowns, ENISA score, ready notification and alert package', async ({
    page,
    request,
  }) => {
    await ensureOnboarded(request);
    const org = await ensureOrg(request, ORG_NAME, { breachContact: 'dpo@e2e-breach.example.test' });
    const orgId = org.id as string;
    await createSetupKey(request, orgId, 'E2E setup key — breach (fictif)');

    // Client party with a 24 h contractual alert delay.
    const party = await call(request, 'POST', `/orgs/${orgId}/parties`, {
      name: 'Client E2E Breach (fictif)',
      types: ['client'],
      alertHours: 24,
      language: 'fr',
      contractReference: 'E2E-BREACH-CONTRACT-001',
    });
    expect(party.status).toBe(201);
    const clientId = (party.json as IdDto).id;

    // One controller record (feeds the notification prefill) and one processor
    // record for the client (feeds the alert package and the client deadline).
    const controller = await call(request, 'POST', `/orgs/${orgId}/controller-records`, {
      name: 'E2E breach controller record (fictif)',
      purposes: [{ text: 'Provide payroll services for the client', legalBasis: 'contract' }],
      dataSubjectCategories: ['Client employees'],
      dataCategories: [{ name: 'Payroll and contact details' }],
      recipientNames: ['Payroll team'],
      retentions: [{ category: 'Payroll files', activeDuration: '5 years', startPoint: 'End of contract' }],
      securityMeasures: ['MFA', 'Encryption at rest'],
    });
    expect(controller.status).toBe(201);
    const controllerId = (controller.json as IdDto).id;

    const processor = await call(request, 'POST', `/orgs/${orgId}/processor-records`, {
      name: 'E2E payroll for client (fictif)',
      clientId,
      processingCategories: ['Payroll processing'],
      securityMeasures: ['MFA', 'Encryption at rest'],
      contractReference: 'E2E-BREACH-CONTRACT-001',
      article283Clauses: ['instructions'],
      alertHours: 24,
    });
    expect(processor.status).toBe(201);
    const processorId = (processor.json as IdDto).id;

    // The two-part breach: linked to both records, awareness one hour ago so
    // the 72 h CNIL deadline is still running (no late reason required).
    const awarenessAt = new Date(Date.now() - 3_600_000).toISOString();
    const breach = await call(request, 'POST', `/orgs/${orgId}/breaches`, {
      awarenessAt,
      description: BREACH_DESCRIPTION,
      nature: ['confidentiality'],
      circumstances: ['wrong_recipient'],
      origin: 'internal',
      originIntent: 'accidental',
      affectedPeopleCount: 150,
      affectedRecordCount: 200,
      controllerRecordIds: [controllerId],
      processorRecordIds: [processorId],
      clientCounts: [{ clientId, people: 150, records: 200 }],
      dpcCategory: 'financial',
      eiLevel: 'maximum',
      cbConfidentiality: 0.5,
      consequences: 'Possible misuse of payroll data (fictive).',
      measuresTaken: 'Recall requested from the recipient (fictive).',
      notifyCnil: true,
      communicateToPeople: true,
      communicationJustification: 'High risk for the people concerned (fictive).',
    });
    expect(breach.status).toBe(201);
    const breachId = (breach.json as IdDto).id;
    // ENISA: SE = 3 (financial) × 1 (maximum) + 0.5 = 3.5 -> high.
    expect((breach.json.evaluation as { score: number; level: string }).score).toBe(3.5);
    expect((breach.json.evaluation as { level: string }).level).toBe('high');
    const controllerDeadline = breach.json.controllerDeadline as string;
    expect(Date.parse(controllerDeadline) - Date.parse(awarenessAt)).toBe(72 * 3_600_000);

    await page.addInitScript((id) => {
      try {
        localStorage.setItem('astree.orgId', id);
        localStorage.setItem('astree.lang', 'fr');
      } catch {
        /* ignore */
      }
    }, orgId);

    /* ---- Breach register: row + CNIL countdown ---- */
    await page.goto('/#/breaches');
    await expect(page.getByRole('link', { name: BREACH_DESCRIPTION })).toBeVisible();
    await expect(page.getByText(/Échéance CNIL \(72 h\)/)).toBeVisible();

    /* ---- Breach workspace: both deadlines (two volets) ---- */
    await page.getByRole('link', { name: BREACH_DESCRIPTION }).click();
    await expect(page.getByText('Comptes à rebours')).toBeVisible();
    await expect(page.getByText(/Notification CNIL \(72 h réelles, art\. 33\.1\)/)).toBeVisible();
    await expect(page.getByText(/Alerte client \(délai contractuel, art\. 33\.2\)/)).toBeVisible();

    /* ---- ENISA evaluation tab ---- */
    await page.getByRole('tab', { name: 'Évaluation ENISA' }).click();
    await expect(page.getByText('Résultat calculé par le serveur')).toBeVisible();
    await expect(page.getByText(/SE = DPC × EI \+ CB = 3 × 1 \+ 0\.5 = 3\.5/)).toBeVisible();
    // The severity badge appears in the header and in the result panel.
    await expect(page.getByText('Élevé', { exact: true }).first()).toBeVisible();
    await expect(page.getByText(/Plus de 100 personnes concernées/)).toBeVisible();

    /* ---- CNIL notification tab: prepared and ready (never sent) ---- */
    await page.getByRole('tab', { name: 'Notification CNIL' }).click();
    await page.getByRole('button', { name: 'Préparer une notification' }).click();
    await expect(page.getByText(/Prête à notifier/)).toBeVisible();
    // Prefilled from the profile and the breach.
    await expect(page.locator('#notif-contact-name')).toHaveValue('dpo@e2e-breach.example.test');
    await expect(page.locator('#notif-people-count')).toHaveValue('150');
    const notifications = await call(request, 'GET', `/orgs/${orgId}/breaches/${breachId}/notifications`);
    const notificationList = (notifications.json.items as Array<{ status: string; ready: boolean }>) ?? [];
    expect(notificationList).toHaveLength(1);
    expect(notificationList[0]?.status).toBe('ready');
    expect(notificationList[0]?.ready).toBe(true);

    /* ---- Client alerts tab: package prepared for the client ---- */
    await page.getByRole('tab', { name: 'Alertes clients' }).click();
    await page.getByRole('button', { name: 'Préparer un paquet' }).click();
    await expect(page.locator('#alert-client')).toHaveValue(clientId);
    await page.getByRole('button', { name: 'Enregistrer le paquet' }).click();
    await expect(page.getByText('Paquet enregistré.')).toBeVisible();

    // Open the versioned package and load its JSON.
    await page.getByRole('button', { name: /Client E2E Breach \(fictif\) · v1/ }).click();
    await page.getByRole('button', { name: /Paquet JSON \(astree\.processor-alert\/v1\)/ }).click();
    await expect(page.locator('pre', { hasText: 'astree.processor-alert/v1' })).toBeVisible();
    const alerts = await call(request, 'GET', `/orgs/${orgId}/breaches/${breachId}/alerts`);
    const alertList = (alerts.json.items as Array<{ status: string; clientId: string }>) ?? [];
    expect(alertList).toHaveLength(1);
    expect(alertList[0]?.status).toBe('ready');
    expect(alertList[0]?.clientId).toBe(clientId);
  });
});
