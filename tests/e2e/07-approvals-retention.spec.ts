/**
 * E2E — human approval of an MCP write and UI-only retention purge
 * (SPEC §18.3–18.4, §20, §27). Setup uses the real API; the decisions are
 * made in the browser. Only the closed-at fixture is backdated directly in
 * SQLite to make a one-year retention period elapsed without waiting a year.
 */
import { expect, test } from '@playwright/test';
import type { APIRequestContext, Page } from '@playwright/test';
import Database from 'better-sqlite3';
import { resolve } from 'node:path';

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
  return { status: response.status(), json };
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

async function ensureOrg(request: APIRequestContext, name: string, input: Json = {}): Promise<Json> {
  const orgs = await call(request, 'GET', '/orgs');
  const existing = ((orgs.json.items as Json[]) ?? []).find((org) => org.name === name);
  if (existing) return existing;
  const created = await call(request, 'POST', '/orgs', {
    name,
    roles: ['controller'],
    exportLanguage: 'fr',
    establishedInEu: true,
    ...input,
  });
  expect(created.status).toBe(201);
  return created.json;
}

async function selectOrg(page: Page, name: string, hash: string): Promise<void> {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Tableau de bord' })).toBeVisible();
  await page.getByLabel('Organisation').selectOption({ label: name });
  await page.evaluate((value) => {
    window.location.hash = value;
  }, hash);
}

const VALID_RECORD = {
  name: 'E2E retention record (fictif)',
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

test.describe('human approval and retention', () => {
  test('an MCP write stays pending until a human approves it in LEGAT', async ({ page, request }) => {
    await ensureOnboarded(request);
    const org = await ensureOrg(request, 'E2E Approval Org (fictif)');
    const orgId = org.id as string;
    const key = await call(request, 'POST', '/keys', {
      label: 'E2E approval assistant (fictif)',
      type: 'assistant_ai',
      scopes: ['organisations:read', 'controller_records:read', 'controller_records:write', 'proposals:read'],
      orgIds: [orgId],
      modes: [{ scope: 'controller_records:write', mode: 'approval', location: 'astree_only' }],
    });
    expect(key.status).toBe(201);
    const secret = key.json.secret as string;

    const dispatched = await call(
      request,
      'POST',
      '/mcp/dispatch',
      {
        operation: 'controllerRecords.create',
        arguments: { orgId, data: { name: 'E2E approved MCP draft (fictif)' } },
        supportsElicitation: false,
      },
      { Authorization: `Bearer ${secret}` },
    );
    expect(dispatched.status).toBe(200);
    expect(dispatched.json.kind).toBe('proposal');
    const proposal = dispatched.json.proposal as { id: string; state: string; location: string };
    expect(proposal.state).toBe('pending');
    expect(proposal.location).toBe('astree');

    const before = await call(request, 'GET', `/orgs/${orgId}/controller-records?limit=100`);
    expect(before.status).toBe(200);
    expect(before.json.items).toEqual([]);

    await selectOrg(page, org.name as string, '#/keys');
    await page.getByRole('tab', { name: 'Propositions IA à approuver' }).click();
    const article = page.locator('article').filter({ hasText: 'controllerRecords.create' });
    await expect(article).toBeVisible();
    const approvalResponsePromise = page.waitForResponse(
      (response) => response.request().method() === 'POST' && response.url().includes(`/proposals/${proposal.id}/approve`),
    );
    await article.getByRole('button', { name: 'Approuver', exact: true }).click();
    expect((await approvalResponsePromise).status()).toBe(200);
    await expect(page.getByText('Proposition approuvée et appliquée.')).toBeVisible();

    const after = await call(request, 'GET', `/orgs/${orgId}/controller-records?limit=100`);
    expect(after.status).toBe(200);
    expect((after.json.items as Json[]).some((item) => (item.data as Json).name === 'E2E approved MCP draft (fictif)')).toBe(true);
    const proposals = await call(request, 'GET', `/proposals?orgId=${orgId}`);
    expect((proposals.json.items as Json[]).find((item) => item.id === proposal.id)?.state).toBe('applied');
  });

  test('an expired closed record is purged from the UI with double confirmation and an erasure report', async ({
    page,
    request,
  }) => {
    await ensureOnboarded(request);
    const org = await ensureOrg(request, 'E2E Retention Org (fictif)', { retentionYears: 1 });
    const orgId = org.id as string;
    const created = await call(request, 'POST', `/orgs/${orgId}/controller-records`, VALID_RECORD);
    expect(created.status).toBe(201);
    const recordId = created.json.id as string;
    const validated = await call(
      request,
      'POST',
      `/orgs/${orgId}/controller-records/${recordId}/validate`,
      {},
      { 'If-Match': `"${String(created.json.revision)}"` },
    );
    expect(validated.status).toBe(200);
    const closed = await call(
      request,
      'POST',
      `/orgs/${orgId}/controller-records/${recordId}/close`,
      {},
      { 'If-Match': `"${String(validated.json.revision)}"` },
    );
    expect(closed.status).toBe(200);

    // Time-travel fixture only: the real close action above used the real clock.
    // Backdate closedAt so the configured one-year retention is elapsed.
    const dataDir = process.env.ASTREE_E2E_DIR;
    expect(dataDir).toBeTruthy();
    const database = new Database(resolve(process.cwd(), dataDir as string, 'astree.sqlite'));
    try {
      database.pragma('busy_timeout = 5000');
      const row = database.prepare('SELECT data_json FROM controller_records WHERE id = ? AND org_id = ?').get(recordId, orgId) as {
        data_json: string;
      };
      const data = JSON.parse(row.data_json) as { closedAt?: string };
      data.closedAt = '2020-01-01';
      database.prepare('UPDATE controller_records SET data_json = ? WHERE id = ? AND org_id = ?').run(JSON.stringify(data), recordId, orgId);
    } finally {
      database.close();
    }

    await selectOrg(page, org.name as string, '#/retention');
    await expect(page.getByRole('heading', { name: 'Conservation et effacement', exact: true })).toBeVisible();
    const candidate = page.locator(`input[type="checkbox"][aria-label*="${recordId}"]`);
    await expect(candidate).toBeVisible();
    await candidate.check();
    await page.locator('#purge-confirmation').fill('EFFACER');
    await page.getByRole('checkbox', { name: 'Je confirme l’effacement définitif de ces éléments', exact: true }).check();
    const purgeResponsePromise = page.waitForResponse(
      (response) => response.request().method() === 'POST' && response.url().includes(`/internal/ui/orgs/${orgId}/retention/purge`),
    );
    await page.getByRole('button', { name: 'Effacer définitivement', exact: true }).click();
    expect((await purgeResponsePromise).status()).toBe(200);
    await expect(page.getByText(/SHA-256/)).toBeVisible();
    await expect(page.getByText('Aucun élément effaçable.')).toBeVisible();

    const deleted = await call(request, 'GET', `/orgs/${orgId}/controller-records/${recordId}`);
    expect(deleted.status).toBe(404);
    const erasures = await call(request, 'GET', `/orgs/${orgId}/retention/erasures`);
    expect(erasures.status).toBe(200);
    expect((erasures.json.items as Json[]).some((item) => item.entityId === recordId)).toBe(true);
  });
});
