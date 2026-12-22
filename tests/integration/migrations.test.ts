import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { CURRENT_SCHEMA_VERSION, migrate } from '../../src/server/db/migrate';

let directory: string | undefined;
let database: Database.Database | undefined;

afterEach(() => {
  database?.close();
  database = undefined;
  if (directory) rmSync(directory, { recursive: true, force: true });
  directory = undefined;
});

describe('schema migrations', () => {
  it('upgrades v3 proposals and backfills the MCP client trace without losing rows', () => {
    directory = mkdtempSync(join(tmpdir(), 'astree-migration-'));
    database = new Database(join(directory, 'v3.sqlite'));
    database.pragma('foreign_keys = ON');
    for (const file of ['001_initial.sql', '002_mcp_payload.sql', '003_auth.sql']) {
      database.exec(readFileSync(join(process.cwd(), 'src/server/db/migrations', file), 'utf8'));
    }
    database.pragma('user_version = 3');
    const now = '2028-04-15T10:00:00.000Z';
    database.prepare('INSERT INTO instance_settings (id, mode, language, created_at, updated_at) VALUES (1, ?, ?, ?, ?)').run('multiple', 'fr', now, now);
    database.prepare('INSERT INTO organisations (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)').run('org_v3', 'Fictive v3 organisation', now, now);
    database.prepare(
      `INSERT INTO api_keys
        (id, org_id, label, type, key_hash, prefix, last_four, scopes_json, org_ids_json, expires_at, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run('key_v3', 'org_v3', 'Fictive v3 key', 'assistant_ai', 'hash_v3', 'prefix', 'last', '["backups:create"]', '["org_v3"]', '2029-04-15T10:00:00.000Z', 'fictive', now, now);
    database.prepare(
      `INSERT INTO proposals
        (id, org_id, key_id, scope, operation, summary, diff_json, warnings_json, base_revision,
         location, state, expires_at, arguments_hash, arguments_json, revision, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      'proposal_v3', 'org_v3', 'key_v3', 'controller_records:write', 'controllerRecords.create', 'Fictive v3 proposal',
      '{}', '[]', 1, 'astree', 'pending', '2028-04-22T10:00:00.000Z', 'hash', '{}', 1, now, now,
    );
    database.prepare(
      `INSERT INTO audit_events
        (id, org_id, entity_type, entity_id, action, at_utc, source, actor, api_key_id, mcp_client, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      'audit_v3', 'org_v3', 'proposal', 'proposal_v3', 'create', now, 'mcp',
      'api-key:key_v3', 'key_v3', 'legacy-mcp-client', now, now,
    );

    expect(migrate(database)).toBe(CURRENT_SCHEMA_VERSION);
    expect(CURRENT_SCHEMA_VERSION).toBe(7);
    const columns = database.pragma('table_info(proposals)') as Array<{ name: string; notnull: number }>;
    expect(columns.find((column) => column.name === 'org_id')?.notnull).toBe(0);
    expect(columns.find((column) => column.name === 'client_name')?.notnull).toBe(0);
    expect(database.prepare('SELECT id, org_id, client_name FROM proposals WHERE id = ?').get('proposal_v3')).toEqual({
      id: 'proposal_v3',
      org_id: 'org_v3',
      client_name: 'legacy-mcp-client',
    });
    expect(database.pragma('foreign_key_check')).toEqual([]);
  });
});
