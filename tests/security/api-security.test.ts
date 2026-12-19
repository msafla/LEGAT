import { afterEach, describe, expect, it } from 'vitest';
import { createOrganisation, createTestContext, HEADERS, type TestContext } from '../helpers';

let context: TestContext | undefined;
afterEach(async () => {
  await context?.close();
  context = undefined;
});

async function createKey(app: TestContext['app'], orgId: string, payload: Record<string, unknown> = {}) {
  return app.inject({
    method: 'POST',
    url: '/api/v1/keys',
    headers: HEADERS,
    payload: {
      label: 'Restricted fictional key',
      type: 'integration',
      scopes: ['organisations:read', 'controller_records:read', 'controller_records:write'],
      orgIds: [orgId],
      ...payload,
    },
  });
}

describe('HTTP and API key security', () => {
  it('refuses foreign hosts, cross-site writes and unknown query fields', async () => {
    context = await createTestContext();
    const { app } = context;
    const org = await createOrganisation(app);
    const foreign = await app.inject({ method: 'GET', url: '/health', headers: { host: 'evil.example' } });
    expect(foreign.statusCode).toBe(403);
    expect(foreign.json().code).toBe('host_not_allowed');
    const crossSite = await app.inject({
      method: 'POST',
      url: '/api/v1/orgs',
      headers: { ...HEADERS, origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' },
      payload: { name: 'Should not exist' },
    });
    expect(crossSite.statusCode).toBe(403);
    const unknown = await app.inject({
      method: 'GET',
      url: `/api/v1/orgs/${org.id}/controller-records?actor=spoofed`,
      headers: HEADERS,
    });
    expect(unknown.statusCode).toBe(422);
    expect(unknown.json().code).toBe('validation_error');
  });

  it('enforces expiration, AI forbidden scopes, revocation and no escalation', async () => {
    context = await createTestContext();
    const { app } = context;
    const org = await createOrganisation(app);
    const tooLate = await createKey(app, org.id, { expiresAt: '2029-04-16T10:00:00.000Z' });
    expect(tooLate.statusCode).toBe(422);
    const forbidden = await createKey(app, org.id, { type: 'assistant_ai', scopes: ['keys:manage'] });
    expect(forbidden.statusCode).toBe(422);
    expect(forbidden.json().code).toBe('ai_scope_forbidden');

    const created = await createKey(app, org.id);
    expect(created.statusCode).toBe(201);
    const { secret, key } = created.json();
    const revoked = await app.inject({
      method: 'POST',
      url: `/api/v1/keys/${key.id}/revoke`,
      headers: { ...HEADERS, 'if-match': '"1"' },
      payload: {},
    });
    expect(revoked.statusCode).toBe(200);
    const afterRevoke = await app.inject({
      method: 'GET',
      url: `/api/v1/orgs/${org.id}/controller-records`,
      headers: { host: '127.0.0.1:4318', authorization: `Bearer ${secret}` },
    });
    expect(afterRevoke.statusCode).toBe(401);
    expect(afterRevoke.json().code).toBe('invalid_api_key');
  });

  it('keeps keys inside their organisations and granted scopes', async () => {
    context = await createTestContext();
    const { app } = context;
    const orgA = await createOrganisation(app, 'Organisation A');
    const orgB = await createOrganisation(app, 'Organisation B');
    const created = await createKey(app, orgA.id, { scopes: ['keys:manage', 'controller_records:read'] });
    expect(created.statusCode).toBe(201);
    const { secret } = created.json();
    const headers = { host: '127.0.0.1:4318', authorization: `Bearer ${secret}` };
    const allowed = await app.inject({ method: 'GET', url: `/api/v1/orgs/${orgA.id}/controller-records`, headers });
    expect(allowed.statusCode).toBe(200);
    const forbidden = await app.inject({ method: 'GET', url: `/api/v1/orgs/${orgB.id}/controller-records`, headers });
    expect(forbidden.statusCode).toBe(403);
    const wrongScope = await app.inject({ method: 'GET', url: `/api/v1/orgs/${orgA.id}/breaches`, headers });
    expect(wrongScope.statusCode).toBe(403);
    const escalation = await app.inject({
      method: 'POST',
      url: '/api/v1/keys',
      headers: { ...headers, 'content-type': 'application/json' },
      payload: {
        label: 'Escalation attempt',
        type: 'integration',
        scopes: ['keys:manage', 'backups:restore'],
        orgIds: [orgA.id, orgB.id],
      },
    });
    expect(escalation.statusCode).toBe(403);
  });

  it('does not expose purge or organisation deletion through public API or MCP', async () => {
    context = await createTestContext();
    const { app } = context;
    const org = await createOrganisation(app);
    const purge = await app.inject({
      method: 'POST',
      url: `/api/v1/orgs/${org.id}/retention/purge`,
      headers: HEADERS,
      payload: { entityIds: ['x'], confirmation: 'EFFACER' },
    });
    expect(purge.statusCode).toBe(404);
    const remove = await app.inject({
      method: 'POST',
      url: `/api/v1/orgs/${org.id}/delete`,
      headers: HEADERS,
      payload: { confirmationName: 'Fictive Organisation' },
    });
    expect(remove.statusCode).toBe(404);
  });
});
