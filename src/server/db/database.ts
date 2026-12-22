import Database from 'better-sqlite3';
import type { Clock } from '../clock';
import { currentRequestContext } from '../context';
import { AppError } from '../http/errors';
import { insertAudit, insertEvent, type AuditInput } from './audit';
import { CURRENT_SCHEMA_VERSION, migrate } from './migrate';
import { registerSearchFunctions } from './search';

export type DatabaseHandle = {
  db: Database.Database;
  path: string;
  schemaVersion: number;
  close(): void;
};

export function openDatabase(path: string): DatabaseHandle {
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  registerSearchFunctions(db);
  const schemaVersion = migrate(db);
  return { db, path, schemaVersion, close: () => db.close() };
}

export function assertSchemaCurrent(handle: DatabaseHandle): void {
  if (handle.schemaVersion !== CURRENT_SCHEMA_VERSION) {
    throw new AppError(500, 'schema_version_mismatch', 'Unexpected schema version');
  }
}

export type MutationTx = {
  db: Database.Database;
  orgId: string;
  nowUtc: string;
  revision: number;
  changed: boolean;
  markChanged(): void;
  audit(event: AuditInput): void;
  event(type: string, subjectId?: string | null, payload?: unknown): void;
};

export type MutationDeps = { db: DatabaseHandle; clock: Clock };

export function getOrgRevision(db: Database.Database, orgId: string): number {
  const row = db.prepare('SELECT revision FROM organisations WHERE id = ?').get(orgId) as
    | { revision: number }
    | undefined;
  if (!row) throw new AppError(404, 'organisation_not_found', 'Organisation not found');
  return row.revision;
}

export function getInstanceRevision(db: Database.Database): number {
  const row = db.prepare('SELECT revision FROM instance_settings WHERE id = 1').get() as
    | { revision: number }
    | undefined;
  if (!row) throw new AppError(500, 'instance_missing', 'Instance settings are missing');
  return row.revision;
}

/**
 * Serializes one organisation mutation. The organisation revision, business
 * rows, audit rows, events and any consumed proposal commit or roll back together.
 */
export function withOrgMutation<T>(
  deps: MutationDeps,
  orgId: string,
  fn: (tx: MutationTx) => T,
): T {
  const { db: handle, clock } = deps;
  const nowUtc = clock.nowUtc();
  const context = currentRequestContext();
  const run = handle.db.transaction((): T => {
    const org = handle.db
      .prepare('SELECT revision FROM organisations WHERE id = ?')
      .get(orgId) as { revision: number } | undefined;
    if (!org) throw new AppError(404, 'organisation_not_found', 'Organisation not found');

    if (context?.proposalId) {
      const proposal = handle.db
        .prepare('SELECT state, base_revision, org_id FROM proposals WHERE id = ?')
        .get(context.proposalId) as
        | { state: string; base_revision: number; org_id: string | null }
        | undefined;
      if (!proposal) throw new AppError(409, 'proposal_not_pending', 'Proposal is not pending');
      if (proposal.state !== 'pending' || proposal.org_id !== orgId) {
        throw new AppError(409, 'proposal_not_pending', 'Proposal is not pending');
      }
      if (proposal.base_revision !== org.revision) {
        throw new AppError(409, 'proposal_stale', 'Organisation data changed since proposal');
      }
    }

    const tx: MutationTx = {
      db: handle.db,
      orgId,
      nowUtc,
      revision: org.revision,
      changed: false,
      markChanged() {
        tx.changed = true;
      },
      audit(event) {
        insertAudit(handle.db, { ...event, orgId: event.orgId ?? orgId }, nowUtc);
      },
      event(type, subjectId = null, payload = {}) {
        insertEvent(handle.db, { orgId, type, subjectId, payload }, nowUtc);
      },
    };
    const result = fn(tx);
    if (tx.changed) {
      handle.db
        .prepare('UPDATE organisations SET revision = revision + 1, updated_at = ? WHERE id = ?')
        .run(nowUtc, orgId);
    }
    if (context?.proposalId) {
      handle.db
        .prepare("UPDATE proposals SET state = 'applied', result_json = ?, updated_at = ? WHERE id = ?")
        .run(JSON.stringify(result ?? null), nowUtc, context.proposalId);
    }
    return result;
  });
  return run();
}

export function assertOrgScope(db: Database.Database, orgId: string, allowedOrgIds?: string[]): void {
  if (allowedOrgIds && !allowedOrgIds.includes(orgId)) {
    throw new AppError(403, 'organisation_forbidden', 'This key cannot access this organisation');
  }
  getOrgRevision(db, orgId);
}

export type InstanceTx = {
  db: Database.Database;
  nowUtc: string;
  changed: boolean;
  markChanged(): void;
  audit(event: AuditInput): void;
  event(type: string, subjectId?: string | null, payload?: unknown, orgId?: string | null): void;
};

/** Instance-level mutations use the same atomic audit/event boundary. */
export function withInstanceMutation<T>(deps: MutationDeps, fn: (tx: InstanceTx) => T): T {
  const { db: handle, clock } = deps;
  const nowUtc = clock.nowUtc();
  const context = currentRequestContext();
  const run = handle.db.transaction((): T => {
    const instance = handle.db
      .prepare('SELECT revision FROM instance_settings WHERE id = 1')
      .get() as { revision: number } | undefined;
    if (!instance) throw new AppError(500, 'instance_missing', 'Instance settings are missing');
    if (context?.proposalId) {
      const proposal = handle.db
        .prepare('SELECT state, base_revision, org_id FROM proposals WHERE id = ?')
        .get(context.proposalId) as
        | { state: string; base_revision: number; org_id: string | null }
        | undefined;
      if (proposal?.state !== 'pending' || proposal.org_id !== null) {
        throw new AppError(409, 'proposal_not_pending', 'Proposal is not pending');
      }
      if (proposal.base_revision !== instance.revision) {
        throw new AppError(409, 'proposal_stale', 'Instance data changed since proposal');
      }
    }
    const tx: InstanceTx = {
      db: handle.db,
      nowUtc,
      changed: false,
      markChanged() {
        tx.changed = true;
      },
      audit(event) {
        insertAudit(handle.db, event, nowUtc);
      },
      event(type, subjectId = null, payload = {}, orgId = null) {
        insertEvent(handle.db, { orgId, type, subjectId, payload }, nowUtc);
      },
    };
    const result = fn(tx);
    if (tx.changed) {
      handle.db
        .prepare('UPDATE instance_settings SET revision = revision + 1, updated_at = ? WHERE id = 1')
        .run(nowUtc);
    }
    return result;
  });
  return run();
}
