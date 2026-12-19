import { afterEach, describe, expect, it } from 'vitest';
import { createBackup, listBackups, restoreBackup } from '../../src/server/core/backups';
import { createOrganisation, createTestContext, HEADERS, type TestContext } from '../helpers';

let context: TestContext | undefined;
afterEach(async () => {
  await context?.close();
  context = undefined;
});

describe('SQLite backups and restore', () => {
  it('creates verified manifests and restores business data without resurrecting revoked keys', async () => {
    context = await createTestContext();
    const { app, runtime } = context;
    const organisation = await createOrganisation(app, 'Backup org');
    const keyResponse = await app.inject({
      method: 'POST',
      url: '/api/v1/keys',
      headers: HEADERS,
      payload: {
        label: 'Backup test key',
        type: 'integration',
        scopes: ['organisations:read'],
        orgIds: [organisation.id],
      },
    });
    expect(keyResponse.statusCode).toBe(201);
    const key = keyResponse.json().key as { id: string };

    const backup = await createBackup(runtime, 'manual');
    expect(backup.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(listBackups(runtime).map((item) => item.id)).toContain(backup.id);

    const revoke = await app.inject({
      method: 'POST',
      url: `/api/v1/keys/${key.id}/revoke`,
      headers: { ...HEADERS, 'if-match': '"1"' },
      payload: {},
    });
    expect(revoke.statusCode).toBe(200);
    const laterOrg = await createOrganisation(app, 'Later org');

    await restoreBackup(runtime, backup.id);
    const organisations = await app.inject({ method: 'GET', url: '/api/v1/orgs', headers: HEADERS });
    expect(organisations.statusCode).toBe(200);
    expect(organisations.json().items.map((item: { id: string }) => item.id)).toEqual([organisation.id]);
    expect(organisations.json().items.map((item: { id: string }) => item.id)).not.toContain(laterOrg.id);

    const keys = runtime.db.db.prepare('SELECT id, revoked_at FROM api_keys').all() as Array<{ id: string; revoked_at: string | null }>;
    expect(keys).toHaveLength(1);
    expect(keys[0]?.id).toBe(key.id);
    expect(keys[0]?.revoked_at).not.toBeNull();
    expect(runtime.maintenance).toBe(false);
  });

  it('exposes manual backup and rejects restore without If-Match', async () => {
    context = await createTestContext();
    const { app } = context;
    const created = await app.inject({ method: 'POST', url: '/api/v1/backups', headers: HEADERS, payload: {} });
    expect(created.statusCode).toBe(201);
    const id = created.json().id as string;
    const listed = await app.inject({ method: 'GET', url: '/api/v1/backups', headers: HEADERS });
    expect(listed.statusCode).toBe(200);
    expect(listed.json().items.some((item: { id: string }) => item.id === id)).toBe(true);
    const restored = await app.inject({
      method: 'POST',
      url: `/api/v1/backups/${id}/restore`,
      headers: HEADERS,
      payload: {},
    });
    expect(restored.statusCode).toBe(428);
    expect(restored.headers['content-type']).toContain('application/problem+json');
  });
});
