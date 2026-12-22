import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type BetterSqlite3 from 'better-sqlite3';

export const CURRENT_SCHEMA_VERSION = 7;

const MIGRATIONS = [
  { version: 1, file: '001_initial.sql' },
  { version: 2, file: '002_mcp_payload.sql' },
  { version: 3, file: '003_auth.sql' },
  { version: 4, file: '004_instance_proposals.sql' },
  { version: 5, file: '005_session_absolute_expiry.sql' },
  { version: 6, file: '006_proposal_client_name.sql' },
  { version: 7, file: '007_erasure_redaction.sql' },
] as const;

function migrationSql(file: string): string {
  // tsx runs from src/server/db, while esbuild bundles the server into
  // dist/server/index.js. Support both layouts and the Docker workdir.
  const candidates = [
    new URL(`./migrations/${file}`, import.meta.url),
    new URL(`./db/migrations/${file}`, import.meta.url),
    join(process.cwd(), 'src', 'server', 'db', 'migrations', file),
    join(process.cwd(), 'dist', 'server', 'db', 'migrations', file),
    join(process.cwd(), 'dist', 'server', 'migrations', file),
  ];
  for (const candidate of candidates) {
    const path = candidate instanceof URL ? candidate : candidate;
    if (existsSync(path)) return readFileSync(path, 'utf8');
  }
  throw new Error(`SQL migration not found: ${file}`);
}

export function migrate(db: BetterSqlite3.Database): number {
  let version = db.pragma('user_version', { simple: true }) as number;
  for (const migration of MIGRATIONS) {
    if (version >= migration.version) continue;
    const sql = migrationSql(migration.file);
    db.transaction(() => {
      db.exec(sql);
      db.pragma(`user_version = ${migration.version}`);
    })();
    version = migration.version;
  }
  return version;
}
