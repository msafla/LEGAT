/**
 * Seeds the deterministic demo dataset (SPEC §28) into a data directory.
 *
 * Every row is created through the real HTTP API stack (`buildApp` +
 * `app.inject`): Host/Origin/anti-CSRF guards, strict zod validation, domain
 * rules, audit events and idempotency all apply exactly as for a browser or
 * API client. No row is ever written directly to SQLite.
 *
 * Safety (SPEC §30.5): the script refuses to run against a database that does
 * not carry a valid demo marker (`demo-seed.json`, see `demo-data.ts`), unless
 * `--force` is passed explicitly. A failed seed clean up only the files it
 * created itself.
 *
 * Usage:
 *   tsx scripts/seed-demo.ts [--data-dir <path>] [--force]
 * Env: ASTREE_DATA_DIR is honoured when --data-dir is absent.
 */
import { rmSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { buildApp } from '../src/server/app';
import { fixedClock } from '../src/server/clock';
import { defaultDataDir, loadConfig } from '../src/server/config';
import { createRuntime } from '../src/server/runtime';
import {
  DEMO_CLOCK,
  DEMO_DATASET,
  DEMO_DATASET_ID,
  DEMO_MARKER,
  databaseExists,
  databaseFiles,
  readDemoMarker,
  removeDemoMarker,
  writeDemoMarker,
  type DemoBreach,
  type DemoDataset,
  type DemoMarker,
  type DemoOrg,
} from './demo-data';

const ORIGIN = 'http://127.0.0.1:4318';
const BASE_HEADERS: Record<string, string> = {
  host: '127.0.0.1:4318',
  origin: ORIGIN,
  'x-astree-request': '1',
  'content-type': 'application/json',
  'accept-language': 'fr',
};

type Json = Record<string, unknown>;

export type SeedOptions = {
  dataDir: string;
  force?: boolean;
  log?: (message: string) => void;
};

export type SeedResult = {
  marker: DemoMarker;
  summary: string[];
};

class SeedError extends Error {}

function parseArgs(argv: string[]): { dataDir?: string; force: boolean; help: boolean } {
  let dataDir: string | undefined;
  let force = false;
  let help = false;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--data-dir') {
      const value = argv[index + 1];
      if (!value) throw new SeedError('--data-dir requires a path');
      dataDir = value;
      index += 1;
    } else if (arg === '--force') {
      force = true;
    } else if (arg === '--help' || arg === '-h') {
      help = true;
    } else {
      throw new SeedError(`unknown argument: ${arg}`);
    }
  }
  return { dataDir, force, help };
}

const USAGE = `Usage: tsx scripts/seed-demo.ts [--data-dir <path>] [--force]

Seeds the fictitious 2028 demo dataset (clock frozen at ${DEMO_CLOCK}) through
the real API. Refuses to touch a database without a demo marker unless --force.

Options:
  --data-dir <path>  Data directory (default: ASTREE_DATA_DIR or the OS default)
  --force            Replace an existing database (loud, explicit override)
  -h, --help         Show this help`;

export async function seedDemo(options: SeedOptions): Promise<SeedResult> {
  const log = options.log ?? ((message: string) => console.log(message));
  const { dataDir, force = false } = options;
  const summary: string[] = [];

  const existedBefore = databaseExists(dataDir);
  const existingMarker = readDemoMarker(dataDir);
  if (existedBefore) {
    if (!existingMarker && !force) {
      throw new SeedError(
        `refusing to seed over an existing database without a demo marker: ${dataDir}\n` +
          'This looks like a real (non-demo) database. Use a dedicated ASTREE_DATA_DIR for the demo,\n' +
          'or pass --force to replace it explicitly.',
      );
    }
    if (existingMarker && existingMarker.dataset === DEMO_DATASET_ID && !force) {
      throw new SeedError(
        `demo dataset "${DEMO_DATASET_ID}" is already seeded in ${dataDir}\n` +
          'Run `tsx scripts/reset-demo.ts` first, or pass --force to reseed.',
      );
    }
    if (!existingMarker && force) {
      log(`WARNING: --force replaces an existing NON-DEMO database in ${dataDir}`);
    }
    for (const file of databaseFiles(dataDir)) rmSync(file, { force: true });
    removeDemoMarker(dataDir);
    log(`Removed existing database files in ${dataDir}`);
  } else if (existingMarker) {
    // Stale marker without a database: drop it so the marker always proves a DB.
    removeDemoMarker(dataDir);
  }

  const config = loadConfig({ ASTREE_DATA_DIR: dataDir, ASTREE_DEMO: '1' });
  const runtime = createRuntime(config, fixedClock(DEMO_CLOCK));
  const app = await buildApp({ config, runtime });

  const call = async (
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    url: string,
    options: { body?: unknown; headers?: Record<string, string>; expected?: number[] } = {},
  ): Promise<{ status: number; json: Json }> => {
    const response = await app.inject({
      method,
      url,
      headers: { ...BASE_HEADERS, ...(options.headers ?? {}) },
      payload: options.body as object | undefined,
    });
    const expected = options.expected ?? (method === 'GET' ? [200] : method === 'POST' ? [200, 201] : [200]);
    let json: Json = {};
    try {
      json = JSON.parse(response.body) as Json;
    } catch {
      json = { raw: response.body };
    }
    if (!expected.includes(response.statusCode)) {
      throw new SeedError(
        `${method} ${url} -> ${response.statusCode} (expected ${expected.join('/')})\n${JSON.stringify(json, null, 2)}`,
      );
    }
    return { status: response.statusCode, json };
  };

  const idempotency = (key: string) => ({ 'idempotency-key': `demo-${DEMO_DATASET_ID}-${key}` });
  const ifMatch = (revision: number) => ({ 'if-match': `"${revision}"` });

  const orgIds = new Map<string, { id: string; name: string }>();
  const partyIds = new Map<string, string>();
  const recordIds = new Map<string, { id: string; revision: number }>();
  const breachIds: Array<{ key: string; orgKey: string; id: string }> = [];

  const partyId = (orgKey: string, ref: string): string => {
    const id = partyIds.get(`${orgKey}/${ref}`);
    if (!id) throw new SeedError(`unknown party ref "${ref}" in org "${orgKey}"`);
    return id;
  };
  const recordId = (orgKey: string, kind: 'controller' | 'processor', ref: string): string => {
    const found = recordIds.get(`${orgKey}/${kind}/${ref}`);
    if (!found) throw new SeedError(`unknown ${kind} record ref "${ref}" in org "${orgKey}"`);
    return found.id;
  };
  const resolvePartyRefs = (orgKey: string, ids: string[] | undefined): string[] | undefined =>
    ids?.map((id) => partyIds.get(`${orgKey}/${id}`) ?? id);

  let marker: DemoMarker;
  try {
    for (const org of DEMO_DATASET.organisations) {
      await seedOrg(org);
    }
    for (const breach of DEMO_DATASET.breaches) {
      await seedBreach(breach);
    }
    for (const key of DEMO_DATASET.keys) {
      await seedKey(key);
    }
    await seedInstance();
    const contentVersion = ((await call('GET', '/api/v1/content/version')).json.version as string) ?? 'unknown';
    marker = {
      marker: DEMO_MARKER,
      version: 1,
      dataset: DEMO_DATASET_ID,
      demoClock: DEMO_CLOCK,
      contentVersion,
      seededAt: new Date().toISOString(),
      organisations: [...orgIds.entries()].map(([key, value]) => ({ key, id: value.id, name: value.name })),
      breaches: breachIds,
    };
    writeDemoMarker(dataDir, marker);
  } catch (error) {
    if (!existedBefore) {
      // The database did not exist before this run: remove the partial seed so
      // the next attempt starts clean (fail closed, no half-seeded demo).
      for (const file of databaseFiles(dataDir)) rmSync(file, { force: true });
      removeDemoMarker(dataDir);
    }
    throw error;
  } finally {
    // Always release the app and the database handle, even on marker failure.
    await app.close();
    runtime.close();
  }

  log('');
  log(`Demo dataset "${DEMO_DATASET_ID}" seeded in ${dataDir}`);
  log(`Clock frozen at ${DEMO_CLOCK} (Europe/Paris) — start the server with ASTREE_DEMO=1.`);
  for (const line of summary) log(`  ${line}`);
  log(`Marker written: ${dataDir}/demo-seed.json (proof required by reset-demo.ts)`);
  return { marker, summary };

  /* ------------------------------------------------------------------ */

  async function seedOrg(org: DemoOrg): Promise<void> {
    const created = await call('POST', '/api/v1/orgs', {
      body: org.input,
      headers: idempotency(`org-${org.key}`),
      expected: [201],
    });
    const orgId = created.json.id as string;
    orgIds.set(org.key, { id: orgId, name: org.input.name });
    summary.push(`org ${org.input.name} (${org.key}) -> ${orgId}`);

    for (const member of org.members) {
      await call('POST', `/api/v1/orgs/${orgId}/members`, {
        body: member.input,
        headers: idempotency(`member-${org.key}-${member.key}`),
        expected: [201],
      });
    }
    if (org.members.length > 0) {
      summary.push(`  ${org.members.length} member(s): ${org.members.map((member) => member.input.displayName).join(', ')}`);
    }

    for (const party of org.parties) {
      const response = await call('POST', `/api/v1/orgs/${orgId}/parties`, {
        body: party.input,
        headers: idempotency(`party-${org.key}-${party.key}`),
        expected: [201],
      });
      partyIds.set(`${org.key}/${party.key}`, response.json.id as string);
    }
    if (org.parties.length > 0) summary.push(`  ${org.parties.length} party(ies): ${org.parties.map((p) => p.input.name).join(', ')}`);

    for (const record of org.controllerRecords) {
      const body = {
        ...record.input,
        jointControllerIds: resolvePartyRefs(org.key, record.input.jointControllerIds),
        recipientIds: resolvePartyRefs(org.key, record.input.recipientIds),
        processorIds: resolvePartyRefs(org.key, record.input.processorIds),
      };
      const response = await call('POST', `/api/v1/orgs/${orgId}/controller-records`, {
        body,
        headers: idempotency(`cr-${org.key}-${record.key}`),
        expected: [201],
      });
      const id = response.json.id as string;
      recordIds.set(`${org.key}/controller/${record.key}`, { id, revision: response.json.revision as number });
      if (record.dpia) {
        const dpia = await call('PUT', `/api/v1/orgs/${orgId}/controller-records/${id}/dpia`, {
          body: record.dpia,
          expected: [200],
        });
        summary.push(
          `  RT draft "${record.input.name}" -> ${id} · DPIA screening: ${dpia.json.conclusion as string} (confirmed: ${String(dpia.json.confirmed)})`,
        );
      } else {
        summary.push(`  RT draft "${record.input.name}" -> ${id}`);
      }
    }

    for (const record of org.processorRecords) {
      const body = {
        ...record.input,
        clientId: partyId(org.key, record.clientRef),
        subprocessorIds: resolvePartyRefs(org.key, record.input.subprocessorIds),
      };
      const response = await call('POST', `/api/v1/orgs/${orgId}/processor-records`, {
        body,
        headers: idempotency(`pr-${org.key}-${record.key}`),
        expected: [201],
      });
      recordIds.set(`${org.key}/processor/${record.key}`, {
        id: response.json.id as string,
        revision: response.json.revision as number,
      });
      summary.push(`  ST draft "${record.input.name}" -> ${response.json.id as string}`);
    }
  }

  async function seedBreach(breach: DemoBreach): Promise<void> {
    const org = orgIds.get(breach.orgRef);
    if (!org) throw new SeedError(`unknown org ref "${breach.orgRef}" for breach "${breach.key}"`);
    const { controllerRecordRefs, processorRecordRefs, clientCountRefs, ...input } = breach.input;
    const body = {
      ...input,
      controllerRecordIds: (controllerRecordRefs ?? []).map((ref) => recordId(breach.orgRef, 'controller', ref)),
      processorRecordIds: (processorRecordRefs ?? []).map((ref) => recordId(breach.orgRef, 'processor', ref)),
      clientCounts: (clientCountRefs ?? []).map((count) => ({
        clientId: partyId(breach.orgRef, count.clientRef),
        people: count.people,
        records: count.records,
      })),
    };
    const created = await call('POST', `/api/v1/orgs/${org.id}/breaches`, {
      body,
      headers: idempotency(`breach-${breach.key}`),
      expected: [201],
    });
    const breachId = created.json.id as string;
    let revision = created.json.revision as number;
    breachIds.push({ key: breach.key, orgKey: breach.orgRef, id: breachId });
    const evaluation = created.json.evaluation as { score: number; level: string } | null;
    summary.push(
      `breach "${breach.key}" (${org.name}) -> ${breachId} · ENISA ${evaluation ? `${evaluation.score} (${evaluation.level})` : 'not computed'} · CNIL deadline ${String(created.json.controllerDeadline)}`,
    );

    for (const event of breach.events ?? []) {
      const response = await call('POST', `/api/v1/orgs/${org.id}/breaches/${breachId}/events`, {
        body: event,
        headers: ifMatch(revision),
        expected: [201],
      });
      revision = response.json.revision as number;
    }
    if ((breach.events ?? []).length > 0) summary.push(`  ${(breach.events ?? []).length} timeline event(s)`);

    if (breach.notification) {
      const notification = await call('POST', `/api/v1/orgs/${org.id}/breaches/${breachId}/notifications`, {
        body: breach.notification,
        headers: idempotency(`notif-${breach.key}`),
        expected: [201],
      });
      summary.push(
        `  CNIL notification -> ${notification.json.id as string} · status ${String(notification.json.status)} · ready: ${String(notification.json.ready)} (prepared, never sent)`,
      );
    }

    if (breach.alert) {
      const alert = await call('POST', `/api/v1/orgs/${org.id}/breaches/${breachId}/alerts`, {
        body: { ...breach.alert.input, clientId: partyId(breach.orgRef, breach.alert.clientRef) },
        headers: idempotency(`alert-${breach.key}`),
        expected: [201],
      });
      const alertId = alert.json.id as string;
      const pkg = await call('GET', `/api/v1/orgs/${org.id}/alerts/${alertId}/package`, { expected: [200] });
      if (pkg.json.schema !== 'astree.processor-alert/v1') {
        throw new SeedError(`alert package schema mismatch: ${String(pkg.json.schema)}`);
      }
      summary.push(
        `  client alert package -> ${alertId} · status ${String(alert.json.status)} · v${String(alert.json.version)} · schema ${String(pkg.json.schema)} (prepared, never sent)`,
      );
    }
  }

  async function seedKey(key: DemoDataset['keys'][number]): Promise<void> {
    const orgIdList = key.orgRefs.map((ref) => {
      const org = orgIds.get(ref);
      if (!org) throw new SeedError(`unknown org ref "${ref}" for key "${key.key}"`);
      return org.id;
    });
    // Sensitive creation: no Idempotency-Key (a secret can never be replayed).
    const created = await call('POST', '/api/v1/keys', {
      body: {
        label: key.label,
        type: key.type,
        scopes: key.scopes,
        orgIds: orgIdList,
        expiresAt: key.expiresAt,
      },
      expected: [201],
    });
    const createdKey = created.json.key as { id: string; prefix: string; lastFour: string; expiresAt: string };
    // The secret is displayed once and deliberately discarded: never logged,
    // never written to the marker or any file.
    void (created.json.secret as string);
    summary.push(
      `api key "${key.label}" -> ${createdKey.id} · ${createdKey.prefix}…${createdKey.lastFour} · expires ${createdKey.expiresAt} (secret discarded)`,
    );
  }

  async function seedInstance(): Promise<void> {
    const current = await call('GET', '/api/v1/instance', { expected: [200] });
    const updated = await call('PUT', '/api/v1/instance', {
      body: DEMO_DATASET.instance,
      headers: ifMatch(current.json.revision as number),
      expected: [200],
    });
    summary.push(
      `instance: mode ${String(updated.json.mode)} · language ${String(updated.json.language)} · onboarded ${String(updated.json.onboarded)}`,
    );
  }
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(USAGE);
    return;
  }
  const dataDir = args.dataDir ?? process.env.ASTREE_DATA_DIR ?? defaultDataDir(process.env);
  await seedDemo({ dataDir, force: args.force });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
