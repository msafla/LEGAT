import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { CONTENT_VERSION, DEMO_CLOCK } from '../shared/limits';
import { fixedClock, systemClock, type Clock } from './clock';
import type { Config } from './config';
import { openDatabase, type DatabaseHandle } from './db/database';
import { newId } from './db/ids';
import { ensurePrivateDir } from './storage/paths';

export type Runtime = {
  config: Config;
  clock: Clock;
  db: DatabaseHandle;
  dataDir: string;
  maintenance: boolean;
  replaceDatabase(next: DatabaseHandle): void;
  close(): void;
};

export function createRuntime(config: Config, clock?: Clock): Runtime {
  const dataDir = config.dataDir;
  ensurePrivateDir(dataDir);
  mkdirSync(join(dataDir, 'backups'), { recursive: true });
  mkdirSync(join(dataDir, 'imports'), { recursive: true });
  mkdirSync(join(dataDir, 'exports'), { recursive: true });
  mkdirSync(join(dataDir, 'restores'), { recursive: true });
  const selectedClock = clock ?? (config.demo ? fixedClock(DEMO_CLOCK) : systemClock());
  let db = openDatabase(join(dataDir, 'astree.sqlite'));
  const now = selectedClock.nowUtc();
  db.db
    .prepare(
      `INSERT OR IGNORE INTO instance_settings (id, mode, language, onboarded, revision, created_at, updated_at)
       VALUES (1, 'single', 'fr', 0, 1, ?, ?)`,
    )
    .run(now, now);
  db.db
    .prepare('INSERT OR IGNORE INTO content_versions (id, version, published_at, source_count, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(newId(selectedClock), CONTENT_VERSION, now, 0, now);
  return {
    config,
    clock: selectedClock,
    get db() {
      return db;
    },
    set db(next: DatabaseHandle) {
      db = next;
    },
    dataDir,
    maintenance: false,
    replaceDatabase(next: DatabaseHandle) {
      db = next;
    },
    close: () => db.close(),
  };
}
