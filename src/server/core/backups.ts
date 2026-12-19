import { createHash, randomUUID } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { ensurePrivateDir } from '../storage/paths';
import { CURRENT_SCHEMA_VERSION } from '../db/migrate';
import { openDatabase, withInstanceMutation } from '../db/database';
import { AppError } from '../http/errors';
import type { Runtime } from '../runtime';

export type BackupDto = {
  id: string;
  reason: string;
  createdAt: string;
  sha256: string;
  sizeBytes: number;
  schemaVersion: number;
};

type Manifest = BackupDto & { file: string };

const ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HASH_PATTERN = /^[0-9a-f]{64}$/i;

function directory(runtime: Runtime): string {
  const path = join(runtime.dataDir, 'backups');
  ensurePrivateDir(path);
  return path;
}

function restoresDirectory(runtime: Runtime): string {
  const path = join(runtime.dataDir, 'restores');
  ensurePrivateDir(path);
  return path;
}

function manifestPath(runtime: Runtime, id: string): string {
  if (!ID_PATTERN.test(id)) throw new AppError(422, 'invalid_backup_id', 'Invalid backup identifier');
  return join(directory(runtime), `${id}.json`);
}

function backupPath(runtime: Runtime, id: string): string {
  if (!ID_PATTERN.test(id)) throw new AppError(422, 'invalid_backup_id', 'Invalid backup identifier');
  return join(directory(runtime), `${id}.sqlite`);
}

function hashFile(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

function writeManifest(runtime: Runtime, manifest: Manifest): void {
  writeFileSync(manifestPath(runtime, manifest.id), JSON.stringify(manifest), { mode: 0o600 });
}

function readManifest(runtime: Runtime, id: string): Manifest | null {
  let path: string;
  try {
    path = manifestPath(runtime, id);
  } catch {
    return null;
  }
  if (!existsSync(path)) return null;
  try {
    const value = JSON.parse(readFileSync(path, 'utf8')) as Partial<Manifest>;
    if (
      value.id !== id ||
      value.file !== `${id}.sqlite` ||
      typeof value.reason !== 'string' ||
      typeof value.createdAt !== 'string' ||
      typeof value.sha256 !== 'string' ||
      !HASH_PATTERN.test(value.sha256) ||
      typeof value.sizeBytes !== 'number' ||
      !Number.isInteger(value.schemaVersion)
    ) {
      return null;
    }
    return value as Manifest;
  } catch {
    return null;
  }
}

function removeSidecars(path: string): void {
  for (const suffix of ['-wal', '-shm']) {
    rmSync(`${path}${suffix}`, { force: true });
  }
}

function verifySqliteFile(path: string): number {
  const check = new Database(path, { readonly: true, fileMustExist: true });
  try {
    const integrity = check.pragma('integrity_check', { simple: true }) as string;
    if (integrity !== 'ok') throw new AppError(422, 'backup_integrity', 'Backup integrity check failed');
    const version = check.pragma('user_version', { simple: true }) as number;
    if (version > CURRENT_SCHEMA_VERSION) {
      throw new AppError(422, 'backup_schema_newer', 'Backup schema is newer than this application');
    }
    return version;
  } finally {
    check.close();
  }
}

function dto(manifest: Manifest): BackupDto {
  return {
    id: manifest.id,
    reason: manifest.reason,
    createdAt: manifest.createdAt,
    sha256: manifest.sha256,
    sizeBytes: manifest.sizeBytes,
    schemaVersion: manifest.schemaVersion,
  };
}

/**
 * Create a transactionally coherent SQLite backup, never a raw copy of an open
 * WAL database. serialize() uses SQLite's serialization API and is synchronous,
 * so the same operation can also run inside an approved-proposal transaction.
 */
export function createBackup(runtime: Runtime, reason = 'manual'): BackupDto {
  const id = randomUUID();
  const path = backupPath(runtime, id);
  const temporary = `${path}.${randomUUID()}.tmp`;
  let manifest: Manifest | undefined;
  try {
    writeFileSync(temporary, runtime.db.db.serialize(), { mode: 0o600 });
    const schemaVersion = verifySqliteFile(temporary);
    removeSidecars(temporary);
    renameSync(temporary, path);
    removeSidecars(path);
    const completedManifest: Manifest = {
      id,
      reason,
      createdAt: runtime.clock.nowUtc(),
      sha256: hashFile(path),
      sizeBytes: statSync(path).size,
      schemaVersion,
      file: `${id}.sqlite`,
    };
    manifest = completedManifest;
    writeManifest(runtime, completedManifest);
    withInstanceMutation(runtime, (tx) => {
      tx.audit({ entityType: 'backup', entityId: id, action: 'create', after: dto(completedManifest) });
      tx.event('backup.created', id, { reason });
      // A backup appends audit/event records but does not change instance
      // settings or business data; do not invalidate every client's ETag.
    });
    return dto(completedManifest);
  } catch (error) {
    rmSync(temporary, { force: true });
    removeSidecars(temporary);
    if (manifest) {
      rmSync(manifestPath(runtime, id), { force: true });
      rmSync(path, { force: true });
      removeSidecars(path);
    }
    throw error;
  }
}

export function listBackups(runtime: Runtime): BackupDto[] {
  return readdirSync(directory(runtime))
    .filter((file) => file.endsWith('.json'))
    .map((file) => readManifest(runtime, file.slice(0, -5)))
    .filter((manifest): manifest is Manifest => manifest !== null)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
    .map(dto);
}

export function getBackup(runtime: Runtime, id: string): BackupDto {
  const manifest = readManifest(runtime, id);
  if (!manifest) throw new AppError(404, 'not_found', 'Backup not found');
  return dto(manifest);
}

function tableExists(db: Database.Database, name: string): boolean {
  return Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name));
}

function preserveCurrentKeys(candidate: Database.Database, rows: Array<Record<string, unknown>>): void {
  // Proposals and sessions are transient credentials/workflows. They must not
  // resurrect a revoked key or retain a foreign key to a replaced key row.
  for (const table of ['proposals', 'sessions', 'auth_sessions', 'auth_oidc_transactions', 'restore_previews', 'idempotency_keys']) {
    if (tableExists(candidate, table)) candidate.prepare(`DELETE FROM ${table}`).run();
  }
  const columns = candidate.prepare('PRAGMA table_info(api_keys)').all() as Array<{ name: string }>;
  const names = columns.map((column) => column.name);
  candidate.prepare('DELETE FROM api_keys').run();
  if (rows.length === 0) return;
  const insert = candidate.prepare(
    `INSERT INTO api_keys (${names.map((name) => `"${name}"`).join(', ')}) VALUES (${names.map(() => '?').join(', ')})`,
  );
  for (const row of rows) insert.run(...names.map((name) => (row[name] === undefined ? null : row[name])));
}

/**
 * Restore a verified backup while keeping the current API-key table. The
 * pre-restore backup, candidate verification, maintenance window and audit
 * event make the operation recoverable and visible. No network is involved.
 */
export async function restoreBackup(runtime: Runtime, id: string): Promise<BackupDto> {
  const manifest = readManifest(runtime, id);
  if (!manifest) throw new AppError(404, 'not_found', 'Backup not found');
  const source = backupPath(runtime, id);
  if (!existsSync(source) || hashFile(source) !== manifest.sha256 || statSync(source).size !== manifest.sizeBytes) {
    throw new AppError(422, 'backup_integrity', 'Backup hash does not match its manifest');
  }
  const version = verifySqliteFile(source);

  // This backup is deliberately completed before the maintenance window. If
  // anything below fails, the pre-restore state remains available on disk.
  await createBackup(runtime, 'pre_restore');
  const preservedKeys = runtime.db.db.prepare('SELECT * FROM api_keys').all() as Array<Record<string, unknown>>;
  const activePath = runtime.db.path;
  const candidatePath = join(restoresDirectory(runtime), `${randomUUID()}.candidate.sqlite`);
  const previousPath = join(restoresDirectory(runtime), `${randomUUID()}.previous.sqlite`);
  let candidateReady = false;
  let oldClosed = false;
  let installed = false;

  try {
    copyFileSync(source, candidatePath);
    removeSidecars(candidatePath);
    const candidate = openDatabase(candidatePath);
    try {
      candidate.db.transaction(() => preserveCurrentKeys(candidate.db, preservedKeys))();
      const foreignKeyErrors = candidate.db.pragma('foreign_key_check') as Array<unknown>;
      if (foreignKeyErrors.length > 0) throw new AppError(422, 'backup_integrity', 'Backup foreign key check failed');
      candidate.db.pragma('wal_checkpoint(TRUNCATE)');
    } finally {
      candidate.close();
    }
    removeSidecars(candidatePath);
    verifySqliteFile(candidatePath);
    candidateReady = true;

    runtime.maintenance = true;
    const active = runtime.db;
    active.db.pragma('wal_checkpoint(TRUNCATE)');
    active.close();
    oldClosed = true;
    removeSidecars(activePath);
    renameSync(activePath, previousPath);
    renameSync(candidatePath, activePath);
    installed = true;
    const reopened = openDatabase(activePath);
    runtime.replaceDatabase(reopened);
    oldClosed = false;

    withInstanceMutation(runtime, (tx) => {
      tx.audit({
        entityType: 'backup',
        entityId: id,
        action: 'restore_completed',
        after: { id, schemaVersion: version, preservedApiKeys: preservedKeys.length },
      });
      tx.event('backup.restored', id, { schemaVersion: version });
      tx.markChanged();
    });
    rmSync(previousPath, { force: true });
    removeSidecars(previousPath);
    return dto(manifest);
  } catch (error) {
    // Roll back the file swap if opening or auditing the candidate failed.
    // The original handle may already be closed, so recovery always opens a
    // fresh handle instead of testing the old object for truthiness.
    try {
      if (oldClosed || installed) {
        try {
          runtime.db.close();
        } catch {
          // The old handle was already closed before the swap.
        }
        removeSidecars(activePath);
        if (installed) rmSync(activePath, { force: true });
        if (existsSync(previousPath)) renameSync(previousPath, activePath);
        const recovered = openDatabase(activePath);
        runtime.replaceDatabase(recovered);
        oldClosed = false;
        installed = false;
      }
    } catch (recoveryError) {
      throw new AppError(500, 'restore_recovery_failed', `Restore failed and recovery failed: ${String(recoveryError)}`);
    }
    throw error;
  } finally {
    runtime.maintenance = false;
    if (!candidateReady || existsSync(candidatePath)) rmSync(candidatePath, { force: true });
    removeSidecars(candidatePath);
  }
}

/** Keep a bounded number of automatic backups; manual and pre-restore copies are never pruned here. */
export function pruneAutomaticBackups(runtime: Runtime, keep = 12): void {
  const automatic = listBackups(runtime).filter((backup) => backup.reason === 'automatic');
  for (const backup of automatic.slice(Math.max(0, keep))) {
    rmSync(manifestPath(runtime, backup.id), { force: true });
    rmSync(backupPath(runtime, backup.id), { force: true });
  }
}
