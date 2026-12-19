import { afterEach, describe, expect, it } from 'vitest';
import { createOrganisation, createTestContext, HEADERS, type TestContext } from '../helpers';

let context: TestContext | undefined;
afterEach(async () => {
  await context?.close();
  context = undefined;
});

async function createAiKey(app: TestContext['app'], orgId: string, mode: 'direct' | 'approval') {
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/keys',
    headers: HEADERS,
    payload: {
      label: 'Fictive MCP assistant',
      type: 'assistant_ai',
      scopes: ['organisations:read', 'controller_records:read', 'controller_records:write', 'proposals:read'],
      orgIds: [orgId],
      modes: [{ scope: 'controller_records:write', mode }],
    },
  });
  expect(response.statusCode).toBe(201);
  return response.json() as { secret: string; key: { id: string } };
}

function bearer(secret: string) {
  return { host: '127.0.0.1:4318', 'content-type': 'application/json', authorization: `Bearer ${secret}` };
}

describe('MCP direct and approved writes', () => {
  it('creates a proposal, applies it once as a human and never reveals the key secret', async () => {
    context = await createTestContext();
    const { app, runtime } = context;
    const org = await createOrganisation(app);
    const { secret, key } = await createAiKey(app, org.id, 'approval');
    const dispatched = await app.inject({
      method: 'POST',
      url: '/api/v1/mcp/dispatch',
      headers: bearer(secret),
      payload: { operation: 'controllerRecords.create', arguments: { orgId: org.id, data: { name: 'MCP draft' } } },
    });
    expect(dispatched.statusCode).toBe(200);
    expect(dispatched.json().kind).toBe('proposal');
    const proposal = dispatched.json().proposal;
    expect(proposal.state).toBe('pending');
    expect(proposal.location).toBe('astree');

    const approved = await app.inject({
      method: 'POST',
      url: `/api/v1/proposals/${proposal.id}/approve`,
      headers: HEADERS,
      payload: {},
    });
    expect(approved.statusCode).toBe(200);
    expect(approved.json().proposal.state).toBe('applied');
    expect(approved.json().result.status).toBe('draft');
    const records = await app.inject({
      method: 'GET',
      url: `/api/v1/orgs/${org.id}/controller-records`,
      headers: bearer(secret),
    });
    expect(records.statusCode).toBe(200);
    expect(records.json().items).toHaveLength(1);
    expect(records.json().items[0].name).toBeUndefined();
    expect(records.json().items[0].data.name).toBe('MCP draft');

    const metadata = await app.inject({ method: 'GET', url: '/api/v1/keys', headers: HEADERS });
    expect(JSON.stringify(metadata.json())).not.toContain(secret);
    const stored = runtime.db.db.prepare('SELECT key_hash FROM api_keys WHERE id = ?').get(key.id) as { key_hash: string };
    expect(stored.key_hash).toHaveLength(64);
    expect(stored.key_hash).not.toBe(secret);
    const replay = await app.inject({
      method: 'POST',
      url: `/api/v1/proposals/${proposal.id}/approve`,
      headers: HEADERS,
      payload: {},
    });
    expect(replay.statusCode).toBe(409);
  });

  it('applies direct mode immediately and filters the MCP catalog by scopes', async () => {
    context = await createTestContext();
    const { app } = context;
    const org = await createOrganisation(app);
    const { secret } = await createAiKey(app, org.id, 'direct');
    const catalog = await app.inject({ method: 'GET', url: '/api/v1/mcp/catalog', headers: bearer(secret) });
    expect(catalog.statusCode).toBe(200);
    expect(catalog.json().items.some((item: { id: string }) => item.id === 'controllerRecords.create')).toBe(true);
    expect(catalog.json().items.some((item: { id: string }) => item.id === 'keys.create')).toBe(false);
    const dispatched = await app.inject({
      method: 'POST',
      url: '/api/v1/mcp/dispatch',
      headers: bearer(secret),
      payload: { operation: 'controllerRecords.create', arguments: { orgId: org.id, data: { name: 'Direct MCP draft' } } },
    });
    expect(dispatched.statusCode).toBe(200);
    expect(dispatched.json().kind).toBe('result');
    expect(dispatched.json().result.data.name).toBe('Direct MCP draft');
  });

  it('updates an organisation through MCP with its optimistic revision', async () => {
    context = await createTestContext();
    const { app } = context;
    const org = await createOrganisation(app);
    const createdKey = await app.inject({
      method: 'POST',
      url: '/api/v1/keys',
      headers: HEADERS,
      payload: {
        label: 'Fictive organisation assistant',
        type: 'assistant_ai',
        scopes: ['organisations:read', 'organisations:write'],
        orgIds: [org.id],
        modes: [{ scope: 'organisations:write', mode: 'direct' }],
      },
    });
    expect(createdKey.statusCode).toBe(201);
    const secret = createdKey.json().secret as string;
    const current = await app.inject({
      method: 'GET',
      url: `/api/v1/orgs/${org.id}`,
      headers: bearer(secret),
    });
    expect(current.statusCode).toBe(200);

    const dispatched = await app.inject({
      method: 'POST',
      url: '/api/v1/mcp/dispatch',
      headers: bearer(secret),
      payload: {
        operation: 'organisations.update',
        arguments: {
          orgId: org.id,
          data: { name: 'Organisation modified by MCP (fictive)' },
          expectedRevision: current.json().revision,
        },
      },
    });
    expect(dispatched.statusCode).toBe(200);
    expect(dispatched.json().result.name).toBe('Organisation modified by MCP (fictive)');

    const stale = await app.inject({
      method: 'POST',
      url: '/api/v1/mcp/dispatch',
      headers: bearer(secret),
      payload: {
        operation: 'organisations.update',
        arguments: {
          orgId: org.id,
          data: { name: 'Stale write must fail' },
          expectedRevision: current.json().revision,
        },
      },
    });
    expect(stale.statusCode).toBe(412);
  });

  it('keeps proposal lists isolated between Assistant IA keys', async () => {
    context = await createTestContext();
    const { app } = context;
    const org = await createOrganisation(app);
    const first = await createAiKey(app, org.id, 'approval');
    const second = await createAiKey(app, org.id, 'approval');
    const dispatched = await app.inject({
      method: 'POST',
      url: '/api/v1/mcp/dispatch',
      headers: bearer(first.secret),
      payload: { operation: 'controllerRecords.create', arguments: { orgId: org.id, data: { name: 'Private proposal' } } },
    });
    expect(dispatched.statusCode).toBe(200);
    const proposalId = dispatched.json().proposal.id as string;

    const otherKey = await app.inject({
      method: 'POST',
      url: '/api/v1/mcp/dispatch',
      headers: bearer(second.secret),
      payload: { operation: 'proposals.list', arguments: { orgId: org.id } },
    });
    expect(otherKey.statusCode).toBe(200);
    expect(otherKey.json().result.items).toEqual([]);

    const owningKey = await app.inject({
      method: 'POST',
      url: '/api/v1/mcp/dispatch',
      headers: bearer(first.secret),
      payload: { operation: 'proposals.list', arguments: { orgId: org.id } },
    });
    expect(owningKey.statusCode).toBe(200);
    expect(owningKey.json().result.items.map((item: { id: string }) => item.id)).toContain(proposalId);
  });
});
