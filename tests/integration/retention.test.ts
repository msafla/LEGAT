import { afterEach, describe, expect, it } from 'vitest';
import { createOrganisation, createTestContext, HEADERS, VALID_CONTROLLER_DATA, type TestContext } from '../helpers';

let context: TestContext | undefined;
afterEach(async () => {
  await context?.close();
  context = undefined;
});

describe('retention and UI-only purge', () => {
  it('lists only expired closed records and purges with confirmations and a content-free audit', async () => {
    context = await createTestContext();
    const { app, runtime } = context;
    const org = await createOrganisation(app);
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/orgs/${org.id}`,
      headers: { ...HEADERS, 'if-match': '"1"' },
      payload: { retentionYears: 1 },
    });
    const created = await app.inject({
      method: 'POST',
      url: `/api/v1/orgs/${org.id}/controller-records`,
      headers: HEADERS,
      payload: VALID_CONTROLLER_DATA,
    });
    const record = created.json();
    await app.inject({
      method: 'POST',
      url: `/api/v1/orgs/${org.id}/controller-records/${record.id}/validate`,
      headers: { ...HEADERS, 'if-match': '"1"' },
      payload: {},
    });
    await app.inject({
      method: 'POST',
      url: `/api/v1/orgs/${org.id}/controller-records/${record.id}/close`,
      headers: { ...HEADERS, 'if-match': '"2"' },
      payload: {},
    });
    const future = await app.inject({ method: 'GET', url: `/api/v1/orgs/${org.id}/retention/candidates`, headers: HEADERS });
    expect(future.json().items).toEqual([]);
    const row = runtime.db.db.prepare('SELECT data_json FROM controller_records WHERE id = ?').get(record.id) as { data_json: string };
    const data = JSON.parse(row.data_json) as { closedAt?: string };
    data.closedAt = '2027-01-01';
    runtime.db.db.prepare('UPDATE controller_records SET data_json = ? WHERE id = ?').run(JSON.stringify(data), record.id);
    const candidates = await app.inject({ method: 'GET', url: `/api/v1/orgs/${org.id}/retention/candidates`, headers: HEADERS });
    expect(candidates.json().items).toHaveLength(1);
    expect(candidates.json().items[0].entityId).toBe(record.id);

    const key = await app.inject({
      method: 'POST',
      url: '/api/v1/keys',
      headers: HEADERS,
      payload: { label: 'No purge key', type: 'integration', scopes: ['retention:read'], orgIds: [org.id] },
    });
    const secret = key.json().secret as string;
    const apiAttempt = await app.inject({
      method: 'POST',
      url: `/internal/ui/orgs/${org.id}/retention/purge`,
      headers: { host: '127.0.0.1:4318', authorization: `Bearer ${secret}`, 'content-type': 'application/json' },
      payload: { entityIds: [record.id], confirmation: 'EFFACER', adminConfirmation: 'CONFIRMED' },
    });
    expect(apiAttempt.statusCode).toBe(403);

    const purged = await app.inject({
      method: 'POST',
      url: `/internal/ui/orgs/${org.id}/retention/purge`,
      headers: HEADERS,
      payload: { entityIds: [record.id], confirmation: 'EFFACER', adminConfirmation: 'CONFIRMED' },
    });
    expect(purged.statusCode).toBe(200);
    expect(purged.json().erased).toHaveLength(1);
    expect(purged.json().pvSha256).toHaveLength(64);
    expect(runtime.db.db.prepare('SELECT 1 FROM controller_records WHERE id = ?').get(record.id)).toBeUndefined();
    const audit = runtime.db.db.prepare("SELECT before_json, after_json FROM audit_events WHERE action = 'purge_expired'").get() as { before_json: string; after_json: string };
    expect(audit.before_json).not.toContain('Recruitment application management');
    expect(audit.after_json).not.toContain('Recruitment application management');
    expect(runtime.db.db.prepare('SELECT 1 FROM erasures WHERE entity_id = ?').get(record.id)).toBeDefined();
  });
});
