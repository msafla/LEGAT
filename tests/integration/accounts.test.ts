import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ALL_SCOPES,
  localIdentity,
  scopesForRole,
} from '../../src/server/core/authz';
import {
  listAccounts,
  revokeAccountSessions,
  updateAccount,
} from '../../src/server/core/accounts';
import { addMember, getUserBySubject } from '../../src/server/core/members';
import { createSession } from '../../src/server/auth/sessions';
import { fixedClock } from '../../src/server/clock';
import { loadConfig } from '../../src/server/config';
import type { IdentityContext } from '../../src/server/context';
import { createRuntime, type Runtime } from '../../src/server/runtime';
import { buildApp } from '../../src/server/app';
import type { AccountDto } from '../../src/shared/gdpr';
import { createOrganisation, createTestContext, HEADERS, TEST_NOW, type TestContext } from '../helpers';

const closables: Array<{ close(): Promise<void> }> = [];
afterEach(async () => {
  while (closables.length > 0) await closables.pop()?.close();
});

function track<T extends { close(): Promise<void> }>(context: T): T {
  closables.push(context);
  return context;
}

async function createAccountContext(env: Record<string, string> = {}): Promise<TestContext> {
  const dir = mkdtempSync(join(tmpdir(), 'astree-accounts-test-'));
  const config = loadConfig({ ASTREE_DATA_DIR: dir, ...env });
  const runtime = createRuntime(config, fixedClock(TEST_NOW));
  const app = await buildApp({ config, runtime });
  return track({
    app,
    runtime,
    dir,
    async close() {
      await app.close();
      runtime.close();
      rmSync(dir, { recursive: true, force: true });
    },
  });
}

function provision(runtime: Runtime, orgId: string, subject: string, displayName: string): AccountDto {
  addMember(
    runtime,
    orgId,
    {
      subject,
      provider: 'ldap',
      displayName,
      email: `${subject}@example.test`,
      role: 'reader',
    },
    localIdentity(),
  );
  const user = getUserBySubject(runtime, `ldap:${subject}`);
  if (!user) throw new Error('provisioned user not found');
  return {
    id: user.id,
    subject: user.subject,
    displayName: user.display_name,
    email: user.email,
    provider: user.provider,
    disabled: Boolean(user.disabled),
    instanceAdmin: runtime.config.auth.instanceAdmins.includes(user.subject),
    activeSessions: 0,
    revision: user.revision,
    createdAt: user.created_at,
    updatedAt: user.updated_at,
  };
}

async function createKey(
   app: TestContext['app'],
   orgId: string,
   scopes: string[],
   type: 'integration' | 'assistant_ai' = 'integration',
): Promise<string> {
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/keys',
    headers: HEADERS,
    payload: { label: 'Fictive accounts key', type, scopes, orgIds: [orgId] },
  });
  expect(response.statusCode).toBe(201);
  return response.json().secret as string;
}

function bearer(secret: string): Record<string, string> {
  return { ...HEADERS, authorization: `Bearer ${secret}` };
}

function integrationIdentity(scopes: string[] = ['accounts:write']): IdentityContext {
  return {
    kind: 'api_key',
    actor: 'api-key:fictive-admin',
    role: 'instance_admin',
    orgIds: [],
    scopes,
    apiKeyId: 'fictive-admin',
    apiKeyType: 'integration',
  };
}

describe('instance accounts', () => {
  it('lists paginated accounts without exposing session material and keeps scopes out of org roles', async () => {
    const context = track(await createTestContext());
    const { app, runtime } = context;
    const org = await createOrganisation(app, 'Fictive accounts org');
    const first = provision(runtime, org.id, 'alice', 'Alice Fictive');
    provision(runtime, org.id, 'bob', 'Bob Fictive');
    const session = createSession(runtime, first.id, 3_600_000, 7_200_000, 'fictive-agent');

    const firstPage = await app.inject({
      method: 'GET',
      url: '/api/v1/accounts?limit=1',
      headers: HEADERS,
    });
    expect(firstPage.statusCode).toBe(200);
    expect(firstPage.json().total).toBe(2);
    expect(firstPage.json().items).toHaveLength(1);
    expect(firstPage.json().nextCursor).toBe('1');
    expect(firstPage.json().items[0].activeSessions).toBe(1);
    expect(firstPage.body).not.toContain(session.token);
    expect(firstPage.body).not.toContain('id_hash');

    const secondPage = await app.inject({
      method: 'GET',
      url: '/api/v1/accounts?limit=1&cursor=1',
      headers: HEADERS,
    });
    expect(secondPage.json().items).toHaveLength(1);
    expect(secondPage.json().nextCursor).toBeNull();
    const search = await app.inject({
      method: 'GET',
      url: '/api/v1/accounts?search=alice',
      headers: HEADERS,
    });
    expect(search.json().total).toBe(1);
    expect(search.json().items[0].subject).toBe('ldap:alice');

    expect(scopesForRole('reader')).not.toContain('accounts:read');
    expect(scopesForRole('org_admin')).not.toContain('accounts:write');
    expect(scopesForRole('instance_admin')).toEqual(expect.arrayContaining(['accounts:read', 'accounts:write']));
    expect(ALL_SCOPES).toEqual(expect.arrayContaining(['accounts:read', 'accounts:write']));
  });

  it('disables, enables and revokes sessions atomically with revisions, events and audit', async () => {
    const context = track(await createTestContext());
    const { app, runtime } = context;
    const org = await createOrganisation(app);
    const account = provision(runtime, org.id, 'alice', 'Alice Fictive');
    createSession(runtime, account.id, 3_600_000, 7_200_000);
    const instanceBefore = (await app.inject({ method: 'GET', url: '/api/v1/instance', headers: HEADERS })).json()
      .revision as number;

    const missingRevision = await app.inject({
      method: 'PATCH',
      url: `/api/v1/accounts/${account.id}`,
      headers: HEADERS,
      payload: { disabled: true },
    });
    expect(missingRevision.statusCode).toBe(428);

    const disabled = await app.inject({
      method: 'PATCH',
      url: `/api/v1/accounts/${account.id}`,
      headers: { ...HEADERS, 'if-match': '"1"' },
      payload: { disabled: true },
    });
    expect(disabled.statusCode).toBe(200);
    expect(disabled.json()).toMatchObject({ disabled: true, activeSessions: 0, revision: 2 });
    expect(disabled.headers.etag).toBe('"2"');
    expect(
      (runtime.db.db.prepare('SELECT COUNT(*) AS count FROM auth_sessions WHERE user_id = ?').get(account.id) as { count: number }).count,
    ).toBe(0);
    const audit = runtime.db.db
      .prepare("SELECT * FROM audit_events WHERE entity_id = ? AND action = 'disable'")
      .get(account.id) as { source: string; actor: string; before_json: string; after_json: string };
    expect(audit.source).toBe('ui');
    expect(audit.actor).toBe('local');
    expect(JSON.parse(audit.before_json).activeSessions).toBe(1);
    expect(JSON.parse(audit.after_json).activeSessions).toBe(0);
    const event = runtime.db.db
      .prepare("SELECT payload_json FROM events WHERE subject_id = ? AND type = 'account.disabled'")
      .get(account.id) as { payload_json: string };
    expect(JSON.parse(event.payload_json).revokedSessions).toBe(1);
    expect((await app.inject({ method: 'GET', url: '/api/v1/instance', headers: HEADERS })).json().revision).toBe(
      instanceBefore + 1,
    );

    const enabled = await app.inject({
      method: 'PATCH',
      url: `/api/v1/accounts/${account.id}`,
      headers: { ...HEADERS, 'if-match': '"2"' },
      payload: { disabled: false },
    });
    expect(enabled.statusCode).toBe(200);
    expect(enabled.json()).toMatchObject({ disabled: false, activeSessions: 0, revision: 3 });
    createSession(runtime, account.id, 3_600_000, 7_200_000);

    const revoked = await app.inject({
      method: 'POST',
      url: `/api/v1/accounts/${account.id}/sessions/revoke`,
      headers: { ...HEADERS, 'if-match': '"3"' },
      payload: {},
    });
    expect(revoked.statusCode).toBe(200);
    expect(revoked.json().revokedSessions).toBe(1);
    expect(revoked.json().account).toMatchObject({ activeSessions: 0, revision: 4 });
    const auditCount = (runtime.db.db.prepare('SELECT COUNT(*) AS count FROM audit_events').get() as { count: number }).count;
    const instanceRevision = (await app.inject({ method: 'GET', url: '/api/v1/instance', headers: HEADERS })).json().revision;

    const noop = await app.inject({
      method: 'POST',
      url: `/api/v1/accounts/${account.id}/sessions/revoke`,
      headers: { ...HEADERS, 'if-match': '"4"' },
      payload: {},
    });
    expect(noop.statusCode).toBe(200);
    expect(noop.json().revokedSessions).toBe(0);
    expect(noop.json().account.revision).toBe(4);
    expect((runtime.db.db.prepare('SELECT COUNT(*) AS count FROM audit_events').get() as { count: number }).count).toBe(auditCount);
    expect((await app.inject({ method: 'GET', url: '/api/v1/instance', headers: HEADERS })).json().revision).toBe(instanceRevision);

    const stale = await app.inject({
      method: 'PATCH',
      url: `/api/v1/accounts/${account.id}`,
      headers: { ...HEADERS, 'if-match': '"1"' },
      payload: { disabled: true },
    });
    expect(stale.statusCode).toBe(412);
  });

  it('allows explicitly delegated integration keys and refuses Assistant IA and MCP account access', async () => {
    const context = track(await createTestContext());
    const { app } = context;
    const org = await createOrganisation(app);
    provision(context.runtime, org.id, 'alice', 'Alice Fictive');
    const readSecret = await createKey(app, org.id, ['accounts:read']);
    const allowed = await app.inject({ method: 'GET', url: '/api/v1/accounts', headers: bearer(readSecret) });
    expect(allowed.statusCode).toBe(200);
    expect(allowed.json().total).toBe(1);

    const noScopeSecret = await createKey(app, org.id, ['definitions:read']);
    const forbidden = await app.inject({ method: 'GET', url: '/api/v1/accounts', headers: bearer(noScopeSecret) });
    expect(forbidden.statusCode).toBe(403);
    expect(forbidden.json().code).toBe('insufficient_scope');

    const aiCreated = await app.inject({
      method: 'POST',
      url: '/api/v1/keys',
      headers: HEADERS,
      payload: {
        label: 'Fictive forbidden assistant',
        type: 'assistant_ai',
        scopes: ['accounts:write'],
        orgIds: [org.id],
      },
    });
    expect(aiCreated.statusCode).toBe(422);
    expect(aiCreated.json().code).toBe('ai_scope_forbidden');

    const aiSecret = await createKey(app, org.id, ['definitions:read'], 'assistant_ai');
    const aiHttp = await app.inject({ method: 'GET', url: '/api/v1/accounts', headers: bearer(aiSecret) });
    expect(aiHttp.statusCode).toBe(403);
    expect(aiHttp.json().code).toBe('mcp_operation_forbidden');
    const dispatch = await app.inject({
      method: 'POST',
      url: '/api/v1/mcp/dispatch',
      headers: bearer(aiSecret),
      payload: { operation: 'accounts.list', arguments: {} },
    });
    expect(dispatch.statusCode).toBe(404);
  });

  it('blocks self-disable and the last enabled instance admin without partial writes', async () => {
    const context = await createAccountContext({
      ASTREE_INSTANCE_ADMINS: 'ldap:admin,ldap:successor,ldap:ghost',
    });
    const { app, runtime } = context;
    const org = await createOrganisation(app);
    const admin = provision(runtime, org.id, 'admin', 'Admin Fictive');
    const successor = provision(runtime, org.id, 'successor', 'Successor Fictive');

    const selfIdentity: IdentityContext = {
      kind: 'session',
      actor: `user:${admin.id}`,
      role: 'instance_admin',
      orgIds: [],
      scopes: ALL_SCOPES,
    };
    expect(() => updateAccount(runtime, admin.id, { disabled: true }, 1, selfIdentity)).toThrowError(
      expect.objectContaining({ statusCode: 409, code: 'cannot_disable_self' }),
    );

    // A allowlisted but never provisioned ghost is not an enabled successor.
    const ghostOnly = await createAccountContext({ ASTREE_INSTANCE_ADMINS: 'ldap:admin,ldap:ghost' });
    const ghostOrg = await createOrganisation(ghostOnly.app);
    const ghostAdmin = provision(ghostOnly.runtime, ghostOrg.id, 'admin', 'Admin Fictive');
    expect(() =>
      updateAccount(ghostOnly.runtime, ghostAdmin.id, { disabled: true }, 1, integrationIdentity()),
    ).toThrowError(expect.objectContaining({ statusCode: 422, code: 'last_instance_admin' }));

    const disabled = updateAccount(runtime, admin.id, { disabled: true }, 1, integrationIdentity());
    expect(disabled.disabled).toBe(true);
    const auditBefore = (runtime.db.db.prepare('SELECT COUNT(*) AS count FROM audit_events').get() as { count: number }).count;
    expect(() =>
      updateAccount(runtime, successor.id, { disabled: true }, 1, integrationIdentity()),
    ).toThrowError(expect.objectContaining({ statusCode: 422, code: 'last_instance_admin' }));
    expect(getUserBySubject(runtime, 'ldap:successor')?.disabled).toBe(0);
    expect((runtime.db.db.prepare('SELECT COUNT(*) AS count FROM audit_events').get() as { count: number }).count).toBe(auditBefore);

    const listed = listAccounts(runtime, { limit: 50 }, localIdentity());
    expect(listed.items.find((item) => item.id === admin.id)?.instanceAdmin).toBe(true);
    expect(listed.items.find((item) => item.id === successor.id)?.instanceAdmin).toBe(true);
    expect(revokeAccountSessions(runtime, successor.id, 1, integrationIdentity()).revokedSessions).toBe(0);
  });
});
