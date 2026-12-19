import { afterEach, describe, expect, it } from 'vitest';
import { createOrganisation, createTestContext, HEADERS, VALID_CONTROLLER_DATA, type TestContext } from '../helpers';

let context: TestContext | undefined;
afterEach(async () => {
  await context?.close();
  context = undefined;
});

describe('core API and record lifecycle', () => {
  it('serves health and OpenAPI, validates versions and preserves the validated reference', async () => {
    context = await createTestContext();
    const { app, runtime } = context;
    const health = await app.inject({ method: 'GET', url: '/health', headers: HEADERS });
    expect(health.statusCode).toBe(200);
    expect(health.json().status).toBe('ok');
    expect(health.headers['x-astree-server-time']).toBe(runtime.clock.nowUtc());
    expect(health.headers['x-astree-clock-frozen']).toBe('1');
    const openapi = await app.inject({ method: 'GET', url: '/api/v1/openapi.json', headers: HEADERS });
    expect(openapi.statusCode).toBe(200);
    expect(openapi.json().openapi).toBe('3.1.0');
    expect(openapi.json().paths['/api/v1/orgs/{orgId}/controller-records']).toBeDefined();

    const org = await createOrganisation(app);
    const created = await app.inject({
      method: 'POST',
      url: `/api/v1/orgs/${org.id}/controller-records`,
      headers: HEADERS,
      payload: VALID_CONTROLLER_DATA,
    });
    expect(created.statusCode).toBe(201);
    const record = created.json();
    expect(record.guidance.missing).toEqual([]);

    const validated = await app.inject({
      method: 'POST',
      url: `/api/v1/orgs/${org.id}/controller-records/${record.id}/validate`,
      headers: { ...HEADERS, 'if-match': '"1"' },
      payload: {},
    });
    expect(validated.statusCode).toBe(200);
    expect(validated.json().status).toBe('validated');
    expect(validated.json().reviewDate).toBe('2029-04-15');

    const revised = await app.inject({
      method: 'PATCH',
      url: `/api/v1/orgs/${org.id}/controller-records/${record.id}`,
      headers: { ...HEADERS, 'if-match': '"2"' },
      payload: { name: 'Updated recruitment processing' },
    });
    expect(revised.statusCode).toBe(200);
    expect(revised.json().status).toBe('revision');
    expect(revised.json().version).toBe(2);
    expect(revised.json().validatedData.name).toBe(VALID_CONTROLLER_DATA.name);
    expect(revised.json().data.purposes).toEqual(VALID_CONTROLLER_DATA.purposes);

    const revalidated = await app.inject({
      method: 'POST',
      url: `/api/v1/orgs/${org.id}/controller-records/${record.id}/validate`,
      headers: { ...HEADERS, 'if-match': '"3"' },
      payload: {},
    });
    expect(revalidated.statusCode).toBe(200);
    expect(revalidated.json().version).toBe(2);
    expect(revalidated.headers.etag).toBe('"4"');
    const versions = await app.inject({
      method: 'GET',
      url: `/api/v1/orgs/${org.id}/controller-records/${record.id}/versions`,
      headers: HEADERS,
    });
    expect(versions.json().items).toHaveLength(2);
    expect(versions.json().items[0].data.name).toBe('Updated recruitment processing');
    expect(versions.json().items[1].data.name).toBe(VALID_CONTROLLER_DATA.name);
  });

  it('rejects unknown fields, replays idempotent creates and keeps audit append-only', async () => {
    context = await createTestContext();
    const { app, runtime } = context;
    const org = await createOrganisation(app);
    const invalid = await app.inject({
      method: 'POST',
      url: `/api/v1/orgs/${org.id}/controller-records`,
      headers: HEADERS,
      payload: { name: 'Strict draft', actor: 'spoofed' },
    });
    expect(invalid.statusCode).toBe(422);
    expect(invalid.headers['content-type']).toContain('application/problem+json');
    expect(invalid.json().code).toBe('validation_error');

    const partyPayload = { name: 'Fictive Processor', types: ['processor'], alertHours: 24 };
    const first = await app.inject({
      method: 'POST',
      url: `/api/v1/orgs/${org.id}/parties`,
      headers: { ...HEADERS, 'idempotency-key': 'party-key-0001' },
      payload: partyPayload,
    });
    expect(first.statusCode).toBe(201);
    const replay = await app.inject({
      method: 'POST',
      url: `/api/v1/orgs/${org.id}/parties`,
      headers: { ...HEADERS, 'idempotency-key': 'party-key-0001' },
      payload: partyPayload,
    });
    expect(replay.statusCode).toBe(200);
    expect(replay.headers['idempotency-replayed']).toBe('true');
    expect(replay.json().id).toBe(first.json().id);
    const parties = await app.inject({ method: 'GET', url: `/api/v1/orgs/${org.id}/parties`, headers: HEADERS });
    expect(parties.json().items).toHaveLength(1);

    expect(() => runtime.db.db.prepare("UPDATE audit_events SET action = 'tampered'").run()).toThrow(/audit_append_only/);
    expect(() => runtime.db.db.prepare('DELETE FROM audit_events').run()).toThrow(/audit_append_only/);
  });

  it('enforces If-Match and localized problem responses', async () => {
    context = await createTestContext();
    const { app } = context;
    const org = await createOrganisation(app);
    const created = await app.inject({
      method: 'POST',
      url: `/api/v1/orgs/${org.id}/controller-records`,
      headers: HEADERS,
      payload: { name: 'Draft' },
    });
    const id = created.json().id as string;
    const missing = await app.inject({
      method: 'PATCH',
      url: `/api/v1/orgs/${org.id}/controller-records/${id}`,
      headers: HEADERS,
      payload: { name: 'Changed' },
    });
    expect(missing.statusCode).toBe(428);
    const conflict = await app.inject({
      method: 'PATCH',
      url: `/api/v1/orgs/${org.id}/controller-records/${id}`,
      headers: { ...HEADERS, 'if-match': '"99"', 'accept-language': 'en' },
      payload: { name: 'Changed' },
    });
    expect(conflict.statusCode).toBe(412);
    expect(conflict.json().code).toBe('precondition_failed');
    expect(conflict.json().title).toBe('The revision does not match');
    const invalid = await app.inject({
      method: 'POST',
      url: `/api/v1/orgs/${org.id}/controller-records/${id}/validate`,
      headers: { ...HEADERS, 'if-match': '"1"' },
      payload: {},
    });
    expect(invalid.statusCode).toBe(422);
    expect(invalid.json().fields.purposes).toEqual(['required']);
  });
});
