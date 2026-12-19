/**
 * Resets a demo data directory (SPEC §28 demo lifecycle).
 *
 * Safety rule (SPEC §30.5): a database is only removed when a valid demo
 * marker (`demo-seed.json`, written by `seed-demo.ts`) sits next to it. An
 * existing database WITHOUT a marker is treated as a real, non-demo database
 * and is never removed implicitly — `--force` is required, and the script
 * says so loudly. A held instance lock (`<dataDir>.lock`) also blocks the
 * reset unless `--force` is passed.
 *
 * Usage:
 *   tsx scripts/reset-demo.ts [--data-dir <path>] [--force] [--seed]
 * Env: ASTREE_DATA_DIR is honoured when --data-dir is absent.
 */
import { existsSync, rmSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { defaultDataDir } from '../src/server/config';
import {
  databaseExists,
  databaseFiles,
  readDemoMarker,
  removeDemoMarker,
} from './demo-data';
import { seedDemo } from './seed-demo';

export type ResetOptions = {
  dataDir: string;
  force?: boolean;
  seed?: boolean;
  log?: (message: string) => void;
};

export type ResetResult = {
  removed: string[];
  reseeded: boolean;
};

class ResetError extends Error {}

function parseArgs(argv: string[]): { dataDir?: string; force: boolean; seed: boolean; help: boolean } {
  let dataDir: string | undefined;
  let force = false;
  let seed = false;
  let help = false;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--data-dir') {
      const value = argv[index + 1];
      if (!value) throw new ResetError('--data-dir requires a path');
      dataDir = value;
      index += 1;
    } else if (arg === '--force') {
      force = true;
    } else if (arg === '--seed') {
      seed = true;
    } else if (arg === '--help' || arg === '-h') {
      help = true;
    } else {
      throw new ResetError(`unknown argument: ${arg}`);
    }
  }
  return { dataDir, force, seed, help };
}

const USAGE = `Usage: tsx scripts/reset-demo.ts [--data-dir <path>] [--force] [--seed]

Removes the demo database (astree.sqlite + WAL sidecars) and its demo marker.
Only removes a database carrying a valid demo marker; a non-demo database
requires the explicit --force flag. Refuses while an instance lock is held.

Options:
  --data-dir <path>  Data directory (default: ASTREE_DATA_DIR or the OS default)
  --force            Override the non-demo database and instance-lock guards
  --seed             Reseed the demo dataset immediately after the reset
  -h, --help         Show this help`;

export async function resetDemo(options: ResetOptions): Promise<ResetResult> {
  const log = options.log ?? ((message: string) => console.log(message));
  const { dataDir, force = false, seed = false } = options;
  const removed: string[] = [];

  const marker = readDemoMarker(dataDir);
  const hasDatabase = databaseExists(dataDir);
  const lockPath = `${dataDir}.lock`;
  const lockHeld = existsSync(lockPath);

  if (!hasDatabase && !marker) {
    if (!seed) {
      log(`Nothing to reset in ${dataDir} (no database, no demo marker).`);
      return { removed, reseeded: false };
    }
    log(`Nothing to reset in ${dataDir} (no database, no demo marker) — seeding as requested.`);
  }

  if (lockHeld && !force) {
    throw new ResetError(
      `instance lock present at ${lockPath}: an ASTRÉE MS server may be running on this data directory.\n` +
        'Stop the server first, or pass --force to override.',
    );
  }

  if (hasDatabase && !marker && !force) {
    throw new ResetError(
      `refusing to reset ${dataDir}: the database has no demo marker, so it is treated as a NON-DEMO database.\n` +
        'Nothing was removed. If you really mean to delete it, pass --force explicitly.',
    );
  }
  if (hasDatabase && !marker && force) {
    log(`WARNING: --force removes a NON-DEMO database in ${dataDir}`);
  }

  for (const file of databaseFiles(dataDir)) {
    rmSync(file, { force: true });
    removed.push(file);
  }
  if (marker || existsSync(`${dataDir}/demo-seed.json`)) {
    removeDemoMarker(dataDir);
    removed.push(`${dataDir}/demo-seed.json`);
  }

  if (removed.length > 0) {
    log(`Reset complete in ${dataDir}:`);
    for (const file of removed) log(`  removed ${file}`);
  } else if (!seed) {
    log(`No database file found in ${dataDir}; stale marker removed.`);
  }

  let reseeded = false;
  if (seed) {
    log('');
    log('Reseeding the demo dataset…');
    await seedDemo({ dataDir, force: true, log });
    reseeded = true;
  } else {
    log('Run `tsx scripts/seed-demo.ts` (or reset with --seed) to recreate the demo dataset.');
  }
  return { removed, reseeded };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(USAGE);
    return;
  }
  const dataDir = args.dataDir ?? process.env.ASTREE_DATA_DIR ?? defaultDataDir(process.env);
  await resetDemo({ dataDir, force: args.force, seed: args.seed });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
