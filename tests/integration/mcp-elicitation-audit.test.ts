import { afterEach, describe, expect, it } from 'vitest';
import type { Runtime } from '../../src/server/runtime';
import { createOrganisation, createTestContext, HEADERS, type TestContext } from '../helpers';

let context: TestContext | undefined;
afterEach(async () => {
  await context?.close();
  context = undefined;
});

type AuditRow = {
  action: string;
  entity_type: string;
  entity_id: string;
  source: string;
  actor: string;
  api_key_id: string | null;
  mcp_client: string | null;
};

async function createAiKey(app: TestContext['app'], orgId: string) {
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/keys',
    headers: HEADERS,
    payload: {
      label: 'Fictive elicitation audit key',
      type: 'assistant_ai',
      scopes: ['organisations:read', 'controller_records:read', 'controller_records:write', 'proposals:read'],
      orgIds: [orgId],
      modes: [{ scope: 'controller_records:write', mode: 'approval', location: 'assistant_or_astree' }],
    },
  });
  expect(response.statusCode).toBe(201);
  return response.json() as { secret: string; key: { id: string } };
}

function bearer(secret: string) {
  return { host: '127.0.0.1:4318', 'content-type': 'application/json', authorization: `Bearer ${secret}` };
}

async function propose(
  app: TestContext['app'],
  secret: string,
  orgId: string,
  clientName: string,
  supportsElicitation: boolean,
  name: string,
) {
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/mcp/dispatch',
    headers: bearer(secret),
    payload: {
      operation: 'controllerRecords.create',
      arguments: { orgId, data: { name } },
      clientName,
      supportsElicitation,
    },
  });
  expect(response.statusCode).toBe(200);
  expect(response.json().kind).toBe('proposal');
  return response.json().proposal as { id: string; location: string; state: string };
}

function audits(runtime: Runtime, ids: string[]): AuditRow[] {
  const placeholders = ids.map(() => '?').join(', ');
  return runtime.db.db.prepare(
    `SELECT action, entity_type, entity_id, source, actor, api_key_id, mcp_client
     FROM audit_events WHERE entity_id IN (${placeholders}) ORDER BY rowid`,
  ).all(...ids) as AuditRow[];
}

describe('MCP elicitation audit trace', () => {
  it('preserves the declared client through an auto-accepted elicitation and its business mutation', async () => {
    context = await createTestContext();
    const { app, runtime } = context;
    const org = await createOrganisation(app, 'Fictive auto-accept audit');
    const { secret, key } = await createAiKey(app, org.id);
    const clientName = 'fictive-auto-accept-client';
    const proposal = await propose(app, secret, org.id, clientName, true, 'Fictive auto-accepted draft');
    expect(proposal.location).toBe('assistant');
    expect(proposal.state).toBe('pending');
    expect(proposal).not.toHaveProperty('clientName');

    const approved = await app.inject({
      method: 'POST',
      url: `/api/v1/mcp/elicitation/${proposal.id}`,
      headers: bearer(secret),
      payload: { decision: 'approve' },
    });
    expect(approved.statusCode).toBe(200);
    expect(approved.json().proposal.state).toBe('applied');
    const recordId = approved.json().result.id as string;
    const rows = audits(runtime, [proposal.id, recordId]);
    expect(rows.map((row) => ({
      action: row.action,
      entityType: row.entity_type,
      source: row.source,
      client: row.mcp_client,
    }))).toEqual([
      { action: 'create', entityType: 'proposal', source: 'mcp', client: clientName },
      { action: 'create', entityType: 'controller_record', source: 'mcp', client: clientName },
      { action: 'approve', entityType: 'proposal', source: 'mcp', client: clientName },
    ]);
    for (const row of rows) {
      expect(row.actor).toBe(`api-key:${key.id}`);
      expect(row.api_key_id).toBe(key.id);
    }
    const approvedEvent = runtime.db.db.prepare(
      "SELECT payload_json FROM events WHERE subject_id = ? AND type = 'proposal.approved'",
    ).get(proposal.id) as { payload_json: string };
    expect(JSON.parse(approvedEvent.payload_json).location).toBe('assistant');

    const replay = await app.inject({
      method: 'POST',
      url: `/api/v1/mcp/elicitation/${proposal.id}`,
      headers: bearer(secret),
      payload: { decision: 'approve' },
    });
    expect(replay.statusCode).toBe(409);
    expect(audits(runtime, [proposal.id, recordId])).toHaveLength(3);
  });

  it('keeps the original MCP client on the mutation but the human UI actor on proposal.approve', async () => {
    context = await createTestContext();
    const { app, runtime } = context;
    const org = await createOrganisation(app, 'Fictive human approval audit');
    const { secret, key } = await createAiKey(app, org.id);
    const clientName = 'fictive-assistant-client';
    const proposal = await propose(app, secret, org.id, clientName, false, 'Fictive human-approved draft');
    expect(proposal.location).toBe('astree');

    const approved = await app.inject({
      method: 'POST',
      url: `/api/v1/proposals/${proposal.id}/approve`,
      headers: HEADERS,
      payload: {},
    });
    expect(approved.statusCode).toBe(200);
    const recordId = approved.json().result.id as string;
    const rows = audits(runtime, [proposal.id, recordId]);
    expect(rows.map((row) => ({
      action: row.action,
      entityType: row.entity_type,
      source: row.source,
      actor: row.actor,
      client: row.mcp_client,
      keyId: row.api_key_id,
    }))).toEqual([
      {
        action: 'create', entityType: 'proposal', source: 'mcp', actor: `api-key:${key.id}`,
        client: clientName, keyId: key.id,
      },
      {
        action: 'create', entityType: 'controller_record', source: 'mcp', actor: `api-key:${key.id}`,
        client: clientName, keyId: key.id,
      },
      {
        action: 'approve', entityType: 'proposal', source: 'ui', actor: 'local',
        client: null, keyId: null,
      },
    ]);
    const approvedEvent = runtime.db.db.prepare(
      "SELECT payload_json FROM events WHERE subject_id = ? AND type = 'proposal.approved'",
    ).get(proposal.id) as { payload_json: string };
    expect(JSON.parse(approvedEvent.payload_json).location).toBe('astree');
  });

  it('preserves the declared client and MCP source when elicitation falls back to ASTRÉE MS', async () => {
    context = await createTestContext();
    const { app, runtime } = context;
    const org = await createOrganisation(app, 'Fictive fallback audit');
    const { secret, key } = await createAiKey(app, org.id);
    const clientName = 'fictive-fallback-client';
    const proposal = await propose(app, secret, org.id, clientName, true, 'Fictive fallback draft');
    expect(proposal.location).toBe('assistant');

    const fallback = await app.inject({
      method: 'POST',
      url: `/api/v1/mcp/elicitation/${proposal.id}/fallback`,
      headers: bearer(secret),
      payload: {},
    });
    expect(fallback.statusCode).toBe(200);
    expect(fallback.json().location).toBe('astree');
    expect(fallback.json().state).toBe('pending');
    const rows = audits(runtime, [proposal.id]);
    expect(rows.map((row) => ({
      action: row.action,
      source: row.source,
      actor: row.actor,
      client: row.mcp_client,
    }))).toEqual([
      { action: 'create', source: 'mcp', actor: `api-key:${key.id}`, client: clientName },
      { action: 'fallback', source: 'mcp', actor: `api-key:${key.id}`, client: clientName },
    ]);
    const fallbackEvent = runtime.db.db.prepare(
      "SELECT payload_json FROM events WHERE subject_id = ? AND type = 'proposal.fallback'",
    ).get(proposal.id) as { payload_json: string };
    expect(JSON.parse(fallbackEvent.payload_json)).toEqual({ from: 'assistant', to: 'astree' });
  });
});
