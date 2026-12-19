import { afterEach, describe, expect, it } from 'vitest';
import type { Runtime } from '../../src/server/runtime';
import { createOrganisation, createTestContext, HEADERS, type TestContext } from '../helpers';

let context: TestContext | undefined;
afterEach(async () => {
  await context?.close();
  context = undefined;
});

async function createAiKey(
  app: TestContext['app'],
  orgId: string,
  scopes: string[],
  modes: Array<Record<string, string>> = [],
): Promise<{ secret: string; keyId: string }> {
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/keys',
    headers: HEADERS,
    payload: { label: 'Fictive instance assistant', type: 'assistant_ai', scopes, orgIds: [orgId], modes },
  });
  expect(response.statusCode).toBe(201);
  return { secret: response.json().secret as string, keyId: response.json().key.id as string };
}

function bearer(secret: string): Record<string, string> {
  return { host: '127.0.0.1:4318', 'content-type': 'application/json', authorization: `Bearer ${secret}` };
}

async function dispatch(
  app: TestContext['app'],
  secret: string,
  operation: string,
  args: unknown,
  extra: Record<string, unknown> = {},
) {
  return app.inject({
    method: 'POST',
    url: '/api/v1/mcp/dispatch',
    headers: bearer(secret),
    payload: { operation, arguments: args, ...extra },
  });
}

async function instance(app: TestContext['app']): Promise<{ mode: string; language: string; onboarded: boolean; revision: number }> {
  const response = await app.inject({ method: 'GET', url: '/api/v1/instance', headers: HEADERS });
  expect(response.statusCode).toBe(200);
  return response.json();
}

function latestInstanceAudit(runtime: Runtime): {
  source: string;
  actor: string;
  mcp_client: string | null;
  api_key_id: string | null;
} {
  return runtime.db.db
    .prepare(
      `SELECT source, actor, mcp_client, api_key_id FROM audit_events
       WHERE entity_type = 'instance_settings' AND action = 'update'
       ORDER BY rowid DESC LIMIT 1`,
    )
    .get() as { source: string; actor: string; mcp_client: string | null; api_key_id: string | null };
}

describe('MCP instance operations', () => {
  it('uses organisation scopes and key mode for reads, direct writes and revisions', async () => {
    context = await createTestContext();
    const { app } = context;
    const org = await createOrganisation(app, 'Fictive initial org');
    const readWrite = await createAiKey(app, org.id, ['organisations:read', 'organisations:write'], [
      { scope: 'organisations:write', mode: 'direct' },
    ]);
    const readOnly = await createAiKey(app, org.id, ['organisations:read']);

    const catalog = await app.inject({ method: 'GET', url: '/api/v1/mcp/catalog', headers: bearer(readWrite.secret) });
    const ids = catalog.json().items.map((item: { id: string }) => item.id);
    expect(ids).toEqual(expect.arrayContaining(['instance.get', 'instance.update', 'organisations.create']));
    const readCatalog = await app.inject({ method: 'GET', url: '/api/v1/mcp/catalog', headers: bearer(readOnly.secret) });
    const readIds = readCatalog.json().items.map((item: { id: string }) => item.id);
    expect(readIds).toContain('instance.get');
    expect(readIds).not.toContain('instance.update');
    expect(readIds).not.toContain('organisations.create');

    const read = await dispatch(app, readOnly.secret, 'instance.get', {});
    expect(read.statusCode).toBe(200);
    expect(read.json().result.revision).toBeTypeOf('number');
    expect((await dispatch(app, readOnly.secret, 'instance.update', { data: { language: 'en' }, expectedRevision: 1 })).statusCode).toBe(403);
    expect((await dispatch(app, readOnly.secret, 'organisations.create', { data: { name: 'Forbidden org' } })).statusCode).toBe(403);

    const before = await instance(app);
    const missing = await dispatch(app, readWrite.secret, 'instance.update', { data: { language: 'en' } });
    expect(missing.statusCode).toBe(428);
    const updated = await dispatch(app, readWrite.secret, 'instance.update', {
      data: { language: 'en', mode: 'multiple' },
      expectedRevision: before.revision,
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().result).toMatchObject({ language: 'en', mode: 'multiple', revision: before.revision + 1 });
    const stale = await dispatch(app, readWrite.secret, 'instance.update', {
      data: { language: 'fr' },
      expectedRevision: before.revision,
    });
    expect(stale.statusCode).toBe(412);

    const created = await dispatch(app, readWrite.secret, 'organisations.create', {
      data: { name: 'Created directly by MCP (fictive)' },
    });
    expect(created.statusCode).toBe(200);
    expect(created.json().result.name).toBe('Created directly by MCP (fictive)');

    // The owner decision changes MCP only; existing HTTP instance-admin guards stay intact.
    const httpUpdate = await app.inject({
      method: 'PUT',
      url: '/api/v1/instance',
      headers: { ...bearer(readWrite.secret), 'if-match': '"99"' },
      payload: { language: 'fr' },
    });
    expect(httpUpdate.statusCode).toBe(403);
    expect(httpUpdate.json().code).toBe('insufficient_role');

    const current = await instance(app);
    const invalidMode = await dispatch(app, readWrite.secret, 'instance.update', {
      data: { mode: 'single' },
      expectedRevision: current.revision,
    });
    expect(invalidMode.statusCode).toBe(422);
    expect(invalidMode.json().code).toBe('multiple_organisations_remain');
  });

  it('requires human approval for instance.update with an orgId-null proposal and preserves the MCP audit trace', async () => {
    context = await createTestContext();
    const { app, runtime } = context;
    const org = await createOrganisation(app);
    const key = await createAiKey(app, org.id, ['organisations:read', 'organisations:write'], [
      { scope: 'organisations:write', mode: 'approval', location: 'astree_only' },
    ]);
    const before = await instance(app);
    const proposed = await dispatch(
      app,
      key.secret,
      'instance.update',
      { data: { mode: 'multiple', onboarded: true }, expectedRevision: before.revision },
      { clientName: 'fictive-instance-client', supportsElicitation: false },
    );
    expect(proposed.statusCode).toBe(200);
    expect(proposed.json().kind).toBe('proposal');
    const proposal = proposed.json().proposal;
    expect(proposal).toMatchObject({ orgId: null, state: 'pending', location: 'astree', baseRevision: before.revision });
    expect((await instance(app)).mode).toBe(before.mode);

    const approved = await app.inject({
      method: 'POST',
      url: `/api/v1/proposals/${proposal.id}/approve`,
      headers: HEADERS,
      payload: {},
    });
    expect(approved.statusCode).toBe(200);
    expect(approved.json().result).toMatchObject({ mode: 'multiple', onboarded: true });
    expect(approved.json().proposal).toMatchObject({ state: 'applied', orgId: null });
    expect(latestInstanceAudit(runtime)).toEqual({
      source: 'mcp',
      actor: `api-key:${key.keyId}`,
      mcp_client: 'fictive-instance-client',
      api_key_id: key.keyId,
    });
    const replay = await app.inject({
      method: 'POST',
      url: `/api/v1/proposals/${proposal.id}/approve`,
      headers: HEADERS,
      payload: {},
    });
    expect(replay.statusCode).toBe(409);
  });

  it('approves organisation creation once and rejects a proposal when the instance revision moves', async () => {
    context = await createTestContext();
    const { app } = context;
    const org = await createOrganisation(app);
    const key = await createAiKey(app, org.id, ['organisations:read', 'organisations:write'], [
      { scope: 'organisations:write', mode: 'approval', location: 'astree_only' },
    ]);

    const first = await dispatch(app, key.secret, 'organisations.create', {
      data: { name: 'Approved by human (fictive)' },
    });
    const firstProposal = first.json().proposal;
    expect(firstProposal.orgId).toBeNull();
    const approved = await app.inject({
      method: 'POST',
      url: `/api/v1/proposals/${firstProposal.id}/approve`,
      headers: HEADERS,
      payload: {},
    });
    expect(approved.statusCode).toBe(200);
    expect(approved.json().result.name).toBe('Approved by human (fictive)');

    const second = await dispatch(app, key.secret, 'organisations.create', {
      data: { name: 'Must stay pending (fictive)' },
    });
    const secondProposal = second.json().proposal;
    await createOrganisation(app, 'Competing local organisation (fictive)');
    const stale = await app.inject({
      method: 'POST',
      url: `/api/v1/proposals/${secondProposal.id}/approve`,
      headers: HEADERS,
      payload: {},
    });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().code).toBe('proposal_stale');
    const orgs = await app.inject({ method: 'GET', url: '/api/v1/orgs', headers: HEADERS });
    expect(orgs.json().items.some((item: { name: string }) => item.name === 'Must stay pending (fictive)')).toBe(false);
    const pending = await app.inject({ method: 'GET', url: `/api/v1/proposals/${secondProposal.id}`, headers: HEADERS });
    expect(pending.json().state).toBe('pending');
  });

  it('records the accepted auto-acceptance risk when it reaches an instance-wide write', async () => {
    context = await createTestContext();
    const { app, runtime } = context;
    const org = await createOrganisation(app);
    const key = await createAiKey(app, org.id, ['organisations:read', 'organisations:write'], [
      { scope: 'organisations:write', mode: 'approval', location: 'assistant_or_astree' },
    ]);
    const before = await instance(app);
    const proposed = await dispatch(
      app,
      key.secret,
      'instance.update',
      { data: { language: 'en' }, expectedRevision: before.revision },
      { clientName: 'fictive-auto-instance', supportsElicitation: true },
    );
    expect(proposed.json().proposal.location).toBe('assistant');

    const approved = await app.inject({
      method: 'POST',
      url: `/api/v1/mcp/elicitation/${proposed.json().proposal.id}`,
      headers: bearer(key.secret),
      payload: { decision: 'approve' },
    });
    expect(approved.statusCode).toBe(200);
    expect(approved.json().result.language).toBe('en');
    expect(approved.json().proposal.state).toBe('applied');
    expect(latestInstanceAudit(runtime)).toEqual({
      source: 'mcp',
      actor: `api-key:${key.keyId}`,
      mcp_client: 'fictive-auto-instance',
      api_key_id: key.keyId,
    });
  });
});
