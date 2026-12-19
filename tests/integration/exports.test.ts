import { afterEach, describe, expect, it } from 'vitest';
import { createOrganisation, createTestContext, HEADERS, VALID_CONTROLLER_DATA, type TestContext } from '../helpers';

let context: TestContext | undefined;
afterEach(async () => {
  await context?.close();
  context = undefined;
});

describe('exports', () => {
  it('exports CSV, XLSX, organisation JSON and a real PDF', async () => {
    context = await createTestContext();
    const { app } = context;
    const org = await createOrganisation(app);
    const created = await app.inject({
      method: 'POST',
      url: `/api/v1/orgs/${org.id}/controller-records`,
      headers: HEADERS,
      payload: VALID_CONTROLLER_DATA,
    });
    expect(created.statusCode).toBe(201);
    const csv = await app.inject({ method: 'GET', url: `/api/v1/orgs/${org.id}/exports/controller-records?format=csv`, headers: HEADERS });
    expect(csv.statusCode).toBe(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.body).toContain('Recruitment application management');
    const xlsx = await app.inject({ method: 'GET', url: `/api/v1/orgs/${org.id}/exports/controller-records?format=xlsx`, headers: HEADERS });
    expect(xlsx.statusCode).toBe(200);
    expect(xlsx.rawPayload.subarray(0, 2).toString()).toBe('PK');
    const json = await app.inject({ method: 'GET', url: `/api/v1/orgs/${org.id}/exports/organisation`, headers: HEADERS });
    expect(json.statusCode).toBe(200);
    expect(json.json().schema).toBe('astree.organisation/v1');
    expect(json.json().sha256).toHaveLength(64);
    const pdf = await app.inject({ method: 'GET', url: `/api/v1/orgs/${org.id}/exports/controller-records?format=pdf`, headers: HEADERS });
    expect(pdf.statusCode).toBe(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');
    expect(pdf.rawPayload.subarray(0, 4).toString()).toBe('%PDF');
    expect(pdf.rawPayload.length).toBeGreaterThan(1000);
  });
});
