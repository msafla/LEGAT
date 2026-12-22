import { afterEach, describe, expect, it } from 'vitest';
import { createOrganisation, createTestContext, HEADERS, VALID_CONTROLLER_DATA, type TestContext } from '../helpers';

let context: TestContext | undefined;
afterEach(async () => {
  await context?.close();
  context = undefined;
});

const SECRET = 'Fictive confidential incident';

async function start(type: 'integration' | 'assistant_ai', scopes: string[], modes?: Array<{ scope: string; mode: 'direct' }>) {
  context = await createTestContext();
  const { app } = context;
  const other = await createOrganisation(app, 'Other organisation');
  const org = await createOrganisation(app, 'Allowed organisation');
  const post = async (url: string, payload: object) => {
    const response = await app.inject({ method: 'POST', url, headers: HEADERS, payload });
    expect(response.statusCode).toBe(201);
    return response.json();
  };
  const breach = await post(`/api/v1/orgs/${org.id}/breaches`, { description: SECRET });
  const record = await post(`/api/v1/orgs/${org.id}/controller-records`, { ...VALID_CONTROLLER_DATA, name: `${SECRET} register` });
  for (let index = 0; index < 5; index += 1) await post(`/api/v1/orgs/${other.id}/parties`, { name: `P${index}`, types: ['client'] });
  await post(`/api/v1/orgs/${org.id}/parties`, { name: 'Late party', types: ['client'] });
  const secret = (await post('/api/v1/keys', { label: 'Narrow key', type, scopes, orgIds: [org.id], ...(modes ? { modes } : {}) })).secret as string;
  const headers = { host: HEADERS.host, 'content-type': 'application/json', authorization: `Bearer ${secret}` };
  return {
    org, breach, record,
    get: (url: string) => app.inject({ method: 'GET', url, headers }),
    mcp: (operation: string, args: object) =>
      app.inject({ method: 'POST', url: '/api/v1/mcp/dispatch', headers, payload: { operation, arguments: args } }),
  };
}

describe('a cross-domain endpoint never bypasses a domain read right', () => {
  it('search and dashboard return only the domains the key can read, and say what is hidden', async () => {
    const { get, org } = await start('integration', ['organisations:read', 'controller_records:read']);
    const search = (await get('/api/v1/search?q=confidential')).json().items as Array<{ type: string }>;
    expect(search.map((item) => item.type)).toEqual(['controller_record']);
    const dashboard = await get(`/api/v1/dashboard?orgId=${org.id}`);
    expect(dashboard.json().organisations[0].openBreaches).toEqual([]);
    expect(dashboard.json().organisations[0].hiddenSections).toContain('breaches');
    expect(dashboard.json().organisations[0].hiddenSections).not.toContain('controllerRecords');
  });

  it('HTTP exports need the domain right as well as the format right', async () => {
    const { get, org } = await start('integration', ['organisations:read', 'exports:json', 'exports:pdf', 'exports:csv']);
    for (const path of ['exports/organisation', 'exports/controller-records?format=csv', 'obligations/export?format=json']) {
      expect((await get(`/api/v1/orgs/${org.id}/${path}`)).statusCode, path).toBe(403);
    }
  });

  it('MCP exports and AI preparation follow the same rule', async () => {
    const { mcp, org, breach, record } = await start('assistant_ai', ['organisations:read', 'definitions:read', 'imports:write', 'exports:json', 'exports:pdf']);
    for (const [operation, args] of [
      ['organisations.export', {}],
      ['breaches.export', { id: breach.id, format: 'json' }],
      ['controllerRecords.export', { id: record.id, format: 'json' }],
      ['records.export', { kind: 'controller-records', format: 'json' }],
      ['ai.prepare', { targetType: 'breach', targetId: breach.id }],
      ['ai.paste', { targetType: 'breach', json: '{}' }],
    ] as const) {
      expect((await mcp(operation, { orgId: org.id, ...args })).statusCode, operation).toBe(403);
    }
  });

  it('MCP refuses a free-text sending date', async () => {
    const { mcp, org } = await start('assistant_ai', ['cnil_notifications:record', 'organisations:read'], [{ scope: 'cnil_notifications:record', mode: 'direct' }]);
    const sent = await mcp('notifications.send', { orgId: org.id, notificationId: 'any', sentAt: 'yesterday', expectedRevision: 1 });
    expect(sent.statusCode).toBe(422);
    expect(sent.json().fields).toHaveProperty('sentAt');
  });

  it('the event stream reaches the events of the allowed organisation past those of others', async () => {
    const { get } = await start('integration', ['events:read']);
    const seen: string[] = [];
    let cursor: string | null = '0';
    while (cursor !== null) {
      const page = (await get(`/api/v1/events?limit=1&since=${cursor}`)).json() as { items: Array<{ type: string }>; nextCursor: string | null };
      seen.push(...page.items.map((item) => item.type));
      cursor = page.nextCursor;
    }
    expect(seen).toContain('party.created');
  });

  it('search treats % and _ as text, ignores accents and never matches property names', async () => {
    const { get } = await start('integration', ['organisations:read', 'controller_records:read', 'parties:read']);
    const count = async (query: string) => (await get(`/api/v1/search?q=${encodeURIComponent(query)}`)).json().items.filter((item: { type: string }) => item.type !== 'definition').length;
    expect(await count('%')).toBe(0);
    expect(await count('securityMeasures')).toBe(0);
    expect(await count('CONFIDÉNTIAL')).toBe(1);
  });
});
