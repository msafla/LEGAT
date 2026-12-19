import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { createOrganisation, createTestContext, HEADERS, VALID_CONTROLLER_DATA, type TestContext } from '../helpers';

let context: TestContext | undefined;
afterEach(async () => {
  await context?.close();
  context = undefined;
});

/**
 * Dependency smoke tests for the exact overrides in package.json. They cover
 * the two runtime surfaces reached through glob/archiver/uuid: static file
 * route discovery and real XLSX export/readback. Run with `npm run smoke`.
 */
describe('dependency smoke', () => {
  it('serves static routes discovered through the overridden glob', async () => {
    const root = mkdtempSync(join(tmpdir(), 'astree-static-smoke-'));
    const app = Fastify({ logger: false });
    try {
      mkdirSync(join(root, 'assets'));
      writeFileSync(join(root, 'index.html'), '<!doctype html><title>Fictive smoke</title>');
      writeFileSync(join(root, 'assets', 'app.js'), 'export const fictive = 42;\n');
      await app.register(fastifyStatic, { root, wildcard: true });

      const asset = await app.inject({ method: 'GET', url: '/assets/app.js' });
      expect(asset.statusCode).toBe(200);
      expect(asset.body).toContain('fictive = 42');
      const index = await app.inject({ method: 'GET', url: '/' });
      expect(index.statusCode).toBe(200);
      expect(index.body).toContain('Fictive smoke');
    } finally {
      await app.close();
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('writes and reads back a real XLSX export through the overridden archiver/uuid chain', async () => {
    context = await createTestContext();
    const { app } = context;
    const org = await createOrganisation(app, 'Fictive dependency smoke');
    const created = await app.inject({
      method: 'POST',
      url: `/api/v1/orgs/${org.id}/controller-records`,
      headers: HEADERS,
      payload: VALID_CONTROLLER_DATA,
    });
    expect(created.statusCode).toBe(201);
    const record = created.json();

    const exported = await app.inject({
      method: 'GET',
      url: `/api/v1/orgs/${org.id}/exports/controller-records?format=xlsx`,
      headers: HEADERS,
    });
    expect(exported.statusCode).toBe(200);
    expect(exported.rawPayload.subarray(0, 2).toString()).toBe('PK');

    const { Workbook } = await import('exceljs');
    const workbook = new Workbook();
    // ExcelJS declares `load` as taking an ArrayBuffer (its local `Buffer`
    // interface extends ArrayBuffer), not Node's generic Buffer type.
    const bytes = Uint8Array.from(exported.rawPayload);
    await workbook.xlsx.load(bytes.buffer);
    const sheet = workbook.getWorksheet('Registre RT');
    expect(sheet).toBeDefined();
    expect(sheet?.rowCount).toBe(2);
    expect(sheet?.getCell('A2').value).toBe(record.id);
    expect(sheet?.getCell('B2').value).toBe(VALID_CONTROLLER_DATA.name);
    expect(sheet?.getCell('C2').value).toBe(record.status);
  });
});
