/**
 * E2E — organisation members and instance accounts (SPEC §4.2, §16.2, §27).
 *
 * Each test creates its own organisation and fictitious users through the real
 * API, then drives the browser UI. Local-mode E2E proves the CRUD and account
 * disable/enable journeys; team-role gating and active-session revocation are
 * covered by the integration suites because they require real sessions.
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

type Json = Record<string, unknown>;
type Member = { id: string; role: string; revision: number; displayName: string };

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

async function selectOrg(page: Page, orgId: string): Promise<void> {
  await page.addInitScript((id) => {
    try {
      localStorage.setItem('astree.orgId', id);
      localStorage.setItem('astree.lang', 'fr');
    } catch {
      /* ignore */
    }
  }, orgId);
}

async function addMemberThroughApi(
  request: APIRequestContext,
  orgId: string,
  key: string,
  displayName: string,
  subject: string,
  role: string,
): Promise<Member> {
  const created = await call(
    request,
    'POST',
    `/orgs/${orgId}/members`,
    {
      subject,
      provider: 'ldap',
      displayName,
      email: `${subject}@example.test`,
      role,
    },
    { 'Idempotency-Key': `e2e-member-${key}` },
  );
  expect(created.status).toBe(201);
  return created.json as unknown as Member;
}

test.describe('members and accounts', () => {
  test.setTimeout(60_000);

  test('member creation, role revision and confirmed removal are available in the organisation UI', async ({
    page,
    request,
  }) => {
    await ensureOnboarded(request);
    const org = await ensureOrg(request, 'E2E Members Org (fictif)');
    const orgId = org.id as string;
    await selectOrg(page, orgId);

    await page.goto('/#/organisation');
    await page.getByRole('tab', { name: 'Membres', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Membres de l’organisation' })).toBeVisible();

    const addThroughUi = async (displayName: string, subject: string, role: string) => {
      await page.getByRole('button', { name: 'Ajouter un membre' }).click();
      const dialog = page.getByRole('dialog');
      await dialog.locator('#member-display-name').fill(displayName);
      await dialog.locator('#member-subject').fill(subject);
      await dialog.locator('#member-email').fill(`${subject}@example.test`);
      await dialog.locator('#member-role').selectOption(role);
      await dialog.getByRole('button', { name: 'Ajouter', exact: true }).click();
      await expect(page.getByText('Membre ajouté.')).toBeVisible();
      await expect(page.locator('tr', { hasText: displayName })).toBeVisible();
    };

    await addThroughUi('Alice Admin E2E (fictif)', 'alice.admin.e2e', 'org_admin');
    await addThroughUi('Bob Reader E2E (fictif)', 'bob.reader.e2e', 'reader');

    const readerRow = page.locator('tr', { hasText: 'Bob Reader E2E (fictif)' });
    await readerRow.locator('select').selectOption('writer');
    await expect(page.getByText('Rôle mis à jour.')).toBeVisible();
    let members = await call(request, 'GET', `/orgs/${orgId}/members`);
    expect(members.status).toBe(200);
    const reader = (members.json.items as unknown as Member[]).find(
      (member) => member.displayName === 'Bob Reader E2E (fictif)',
    );
    expect(reader?.role).toBe('writer');
    expect(reader?.revision).toBe(2);

    await readerRow.getByRole('button', { name: 'Retirer', exact: true }).click();
    const removeDialog = page.getByRole('dialog');
    await expect(removeDialog.getByText(/L’utilisateur perdra l’accès/)).toBeVisible();
    await removeDialog.getByRole('button', { name: 'Retirer', exact: true }).click();
    await expect(page.getByText('Membre retiré.')).toBeVisible();
    await expect(page.locator('tr', { hasText: 'Bob Reader E2E (fictif)' })).toHaveCount(0);

    members = await call(request, 'GET', `/orgs/${orgId}/members`);
    const remaining = members.json.items as unknown as Member[];
    expect(remaining).toHaveLength(1);
    expect(remaining[0]?.displayName).toBe('Alice Admin E2E (fictif)');
    expect(remaining[0]?.role).toBe('org_admin');
  });

  test('account search, disable and re-enable update the instance UI and API', async ({
    page,
    request,
  }) => {
    await ensureOnboarded(request);
    const org = await ensureOrg(request, 'E2E Accounts Org (fictif)');
    const orgId = org.id as string;
    await addMemberThroughApi(request, orgId, 'accounts-alice', 'Alice Account E2E (fictif)', 'alice.account.e2e', 'org_admin');
    await addMemberThroughApi(request, orgId, 'accounts-bob', 'Bob Account E2E (fictif)', 'bob.account.e2e', 'reader');
    await selectOrg(page, orgId);

    await page.goto('/#/accounts');
    await expect(page.getByRole('heading', { name: 'Comptes de l’instance' })).toBeVisible();
    const aliceRow = page.locator('tr', { hasText: 'Alice Account E2E (fictif)' });
    const bobRow = page.locator('tr', { hasText: 'Bob Account E2E (fictif)' });
    await expect(aliceRow).toBeVisible();
    await expect(bobRow).toBeVisible();

    const searchForm = page.locator('form').filter({ has: page.locator('#account-search') });
    await searchForm.locator('#account-search').fill('Bob Account');
    await searchForm.getByRole('button', { name: 'Rechercher', exact: true }).click();
    await expect(bobRow).toBeVisible();
    await expect(aliceRow).toHaveCount(0);
    await searchForm.locator('#account-search').fill('');
    await searchForm.getByRole('button', { name: 'Rechercher', exact: true }).click();
    await expect(aliceRow).toBeVisible();
    await expect(bobRow).toBeVisible();

    await bobRow.getByRole('button', { name: 'Désactiver', exact: true }).click();
    const confirmation = page.locator('section[aria-labelledby="account-action-title"]');
    await expect(confirmation).toBeVisible();
    await confirmation.getByRole('button', { name: 'Désactiver', exact: true }).click();
    await expect(page.getByText('Compte désactivé.')).toBeVisible();
    await expect(bobRow.getByText('Désactivé', { exact: true })).toBeVisible();

    let accounts = await call(request, 'GET', '/accounts?search=bob.account.e2e');
    expect(accounts.status).toBe(200);
    let account = (accounts.json.items as Json[])[0];
    expect(account?.disabled).toBe(true);
    expect(account?.revision).toBe(2);
    expect(account?.activeSessions).toBe(0);

    await bobRow.getByRole('button', { name: 'Réactiver', exact: true }).click();
    await expect(page.getByText('Compte réactivé.')).toBeVisible();
    await expect(bobRow.getByText('Active', { exact: true })).toBeVisible();
    accounts = await call(request, 'GET', '/accounts?search=bob.account.e2e');
    account = (accounts.json.items as Json[])[0];
    expect(account?.disabled).toBe(false);
    expect(account?.revision).toBe(3);
    await expect(bobRow.getByRole('button', { name: 'Révoquer les sessions', exact: true })).toBeDisabled();
  });
});
