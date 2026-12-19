import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/server/app';
import { fixedClock } from '../src/server/clock';
import { loadConfig } from '../src/server/config';
import { createRuntime, type Runtime } from '../src/server/runtime';

export const TEST_NOW = '2028-04-15T10:00:00.000Z';
export const HEADERS = {
  host: '127.0.0.1:4318',
  origin: 'http://127.0.0.1:4318',
  'x-astree-request': '1',
  'content-type': 'application/json',
};

export type TestContext = {
  app: FastifyInstance;
  runtime: Runtime;
  dir: string;
  close(): Promise<void>;
};

export async function createTestContext(): Promise<TestContext> {
  const dir = mkdtempSync(join(tmpdir(), 'astree-test-'));
  const config = loadConfig({ ASTREE_DATA_DIR: dir });
  const runtime = createRuntime(config, fixedClock(TEST_NOW));
  const app = await buildApp({ config, runtime });
  return {
    app,
    runtime,
    dir,
    async close() {
      await app.close();
      runtime.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

export async function createOrganisation(app: FastifyInstance, name = 'Fictive Organisation'): Promise<{ id: string; revision: number }> {
  const response = await app.inject({ method: 'POST', url: '/api/v1/orgs', headers: HEADERS, payload: { name } });
  if (response.statusCode !== 201) throw new Error(`organisation creation failed: ${response.statusCode} ${response.body}`);
  return response.json() as { id: string; revision: number };
}

export const VALID_CONTROLLER_DATA = {
  name: 'Recruitment application management',
  purposes: [
    {
      text: 'Evaluate applications for open positions',
      legalBasis: 'legitimate_interest',
      legitimateInterest: 'Fill open positions with qualified candidates',
    },
  ],
  dataSubjectCategories: ['Job candidates'],
  dataCategories: [{ name: 'Identity and contact details' }],
  recipientNames: ['Human resources team'],
  retentions: [{ category: 'Identity and contact details', activeDuration: '2 years', startPoint: 'Last candidate contact' }],
  securityMeasures: ['Role-based access control', 'Encryption at rest'],
};
