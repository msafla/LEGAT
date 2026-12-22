import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createOrganisation, createTestContext, HEADERS, VALID_CONTROLLER_DATA, type TestContext } from '../helpers';
import { containsText, extractPdfPageTexts } from '../helpers/pdf-raster';

let context: TestContext | undefined;
afterEach(async () => {
  await context?.close();
  context = undefined;
});

async function createKey(app: TestContext['app'], orgId: string, scopes: string[], modes: Array<Record<string, string>> = []) {
  const response = await app.inject({
    method: 'POST', url: '/api/v1/keys', headers: HEADERS,
    payload: { label: 'Fictive export assistant', type: 'assistant_ai', scopes, orgIds: [orgId], modes },
  });
  expect(response.statusCode).toBe(201);
  return response.json().secret as string;
}

function bearer(secret: string) {
  return { host: '127.0.0.1:4318', 'content-type': 'application/json', authorization: `Bearer ${secret}` };
}

describe('MCP export and backup operations', () => {
  it('returns versioned JSON, CSV and real PDF bytes with format scopes', async () => {
    context = await createTestContext();
    const { app } = context;
    const org = await createOrganisation(app, 'MCP export org');
    const created = await app.inject({
      method: 'POST', url: `/api/v1/orgs/${org.id}/controller-records`, headers: HEADERS, payload: VALID_CONTROLLER_DATA,
    });
    expect(created.statusCode).toBe(201);
    const record = created.json();
    const secret = await createKey(app, org.id, [
      'organisations:read', 'parties:read', 'controller_records:read', 'processor_records:read', 'breaches:read', 'obligations:read',
      'exports:json', 'exports:csv', 'exports:pdf',
    ]);

    const organisation = await app.inject({
      method: 'POST', url: '/api/v1/mcp/dispatch', headers: bearer(secret),
      payload: { operation: 'organisations.export', arguments: { orgId: org.id } },
    });
    expect(organisation.statusCode).toBe(200);
    expect(organisation.json().result.schema).toBe('astree.organisation/v1');

    const csv = await app.inject({
      method: 'POST', url: '/api/v1/mcp/dispatch', headers: bearer(secret),
      payload: { operation: 'records.export', arguments: { orgId: org.id, kind: 'controller-records', format: 'csv' } },
    });
    expect(csv.statusCode).toBe(200);
    expect(csv.json().result.content).toContain('Recruitment application management');

    const pdf = await app.inject({
      method: 'POST', url: '/api/v1/mcp/dispatch', headers: bearer(secret),
      payload: { operation: 'controllerRecords.export', arguments: { orgId: org.id, id: record.id, format: 'pdf' } },
    });
    expect(pdf.statusCode).toBe(200);
    const bytes = Buffer.from(pdf.json().result.contentBase64, 'base64');
    expect(bytes.subarray(0, 4).toString()).toBe('%PDF');

    const catalog = await app.inject({ method: 'GET', url: '/api/v1/mcp/catalog', headers: bearer(secret) });
    expect(catalog.json().items.some((item: { id: string }) => item.id === 'records.export')).toBe(true);
    expect(catalog.json().items.some((item: { id: string }) => item.id === 'backups.restore')).toBe(false);
  });

  it('renders MCP PDFs byte-identically to HTTP with the organisation name and injected clock', async () => {
    context = await createTestContext();
    const { app } = context;
    const org = await createOrganisation(app, 'MCP parity organisation');
    const created = await app.inject({
      method: 'POST', url: `/api/v1/orgs/${org.id}/controller-records`, headers: HEADERS, payload: VALID_CONTROLLER_DATA,
    });
    expect(created.statusCode).toBe(201);
    const record = created.json();
    const secret = await createKey(app, org.id, ['controller_records:read', 'exports:pdf']);

    const mcpFiche = await app.inject({
      method: 'POST', url: '/api/v1/mcp/dispatch', headers: bearer(secret),
      payload: { operation: 'controllerRecords.export', arguments: { orgId: org.id, id: record.id, format: 'pdf' } },
    });
    const httpFiche = await app.inject({
      method: 'GET', url: `/api/v1/orgs/${org.id}/controller-records/${record.id}/export?format=pdf`, headers: HEADERS,
    });
    expect(mcpFiche.statusCode).toBe(200);
    expect(httpFiche.statusCode).toBe(200);
    const ficheBytes = Buffer.from(mcpFiche.json().result.contentBase64, 'base64');
    expect(mcpFiche.json().result.filename).toBe(`controller-records-${record.id}.pdf`);
    expect(ficheBytes.equals(httpFiche.rawPayload)).toBe(true);

    const texts = await extractPdfPageTexts(new Uint8Array(ficheBytes));
    const cover = texts[0] ?? '';
    expect(containsText(cover, 'MCP parity organisation')).toBe(true);
    expect(containsText(cover, org.id)).toBe(false);
    expect(containsText(cover, '15/04/2028 à 10:00 UTC')).toBe(true);
    expect(containsText(texts.join('\n'), 'Fiche du registre responsable')).toBe(true);

    const mcpRegister = await app.inject({
      method: 'POST', url: '/api/v1/mcp/dispatch', headers: bearer(secret),
      payload: { operation: 'records.export', arguments: { orgId: org.id, kind: 'controller-records', format: 'pdf' } },
    });
    const httpRegister = await app.inject({
      method: 'GET', url: `/api/v1/orgs/${org.id}/exports/controller-records?format=pdf`, headers: HEADERS,
    });
    expect(mcpRegister.statusCode).toBe(200);
    expect(httpRegister.statusCode).toBe(200);
    expect(Buffer.from(mcpRegister.json().result.contentBase64, 'base64').equals(httpRegister.rawPayload)).toBe(true);
  }, 120_000);

  it('creates a direct instance backup but never exposes restore through MCP', async () => {
    context = await createTestContext();
    const { app } = context;
    const org = await createOrganisation(app);
    const secret = await createKey(app, org.id, ['backups:create'], [{ scope: 'backups:create', mode: 'direct' }]);
    const created = await app.inject({
      method: 'POST', url: '/api/v1/mcp/dispatch', headers: bearer(secret),
      payload: { operation: 'backups.create', arguments: {} },
    });
    expect(created.statusCode).toBe(200);
    expect(created.json().result.id).toBeTruthy();
    const restore = await app.inject({
      method: 'POST', url: '/api/v1/mcp/dispatch', headers: bearer(secret),
      payload: { operation: 'backups.restore', arguments: { backupId: created.json().result.id } },
    });
    expect(restore.statusCode).toBe(404);
  });

  it('requires human approval for an instance backup without anchoring it to an organisation', async () => {
    context = await createTestContext();
    const { app, runtime } = context;
    const org = await createOrganisation(app);
    const secret = await createKey(app, org.id, ['backups:create'], [
      { scope: 'backups:create', mode: 'approval', location: 'astree_only' },
    ]);
    const before = await app.inject({ method: 'GET', url: '/api/v1/backups', headers: HEADERS });
    expect(before.json().items).toEqual([]);

    const dispatched = await app.inject({
      method: 'POST',
      url: '/api/v1/mcp/dispatch',
      headers: bearer(secret),
      payload: { operation: 'backups.create', arguments: {}, supportsElicitation: false },
    });
    expect(dispatched.statusCode).toBe(200);
    expect(dispatched.json().kind).toBe('proposal');
    const proposal = dispatched.json().proposal;
    expect(proposal.orgId).toBeNull();
    expect(proposal.state).toBe('pending');
    expect(proposal.location).toBe('astree');
    const pending = await app.inject({ method: 'GET', url: '/api/v1/backups', headers: HEADERS });
    expect(pending.json().items).toEqual([]);

    const approved = await app.inject({
      method: 'POST',
      url: `/api/v1/proposals/${proposal.id}/approve`,
      headers: HEADERS,
      payload: {},
    });
    expect(approved.statusCode).toBe(200);
    expect(approved.json().result.id).toBeTruthy();
    expect(approved.json().result.schemaVersion).toBe(7);
    expect(approved.json().proposal.state).toBe('applied');
    expect(approved.json().proposal.orgId).toBeNull();

    const backups = await app.inject({ method: 'GET', url: '/api/v1/backups', headers: HEADERS });
    expect(backups.json().items).toHaveLength(1);
    expect(backups.json().items[0].id).toBe(approved.json().result.id);
    const files = readdirSync(join(runtime.dataDir, 'backups'));
    expect(files.some((file) => file.includes('.tmp'))).toBe(false);

    const replay = await app.inject({
      method: 'POST',
      url: `/api/v1/proposals/${proposal.id}/approve`,
      headers: HEADERS,
      payload: {},
    });
    expect(replay.statusCode).toBe(409);
  });
});
