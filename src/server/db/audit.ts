import type BetterSqlite3 from 'better-sqlite3';
import { MAX_AUDIT_SNAPSHOT_BYTES } from '../../shared/limits';
import { currentRequestContext, currentSource, type AuditSource } from '../context';
import { AppError } from '../http/errors';
import { newId } from './ids';

export type AuditInput = {
  orgId?: string | null;
  entityType: string;
  entityId: string;
  action: string;
  before?: unknown;
  after?: unknown;
};

function snapshot(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  const serialized = JSON.stringify(value);
  if (Buffer.byteLength(serialized, 'utf8') > MAX_AUDIT_SNAPSHOT_BYTES) {
    throw new AppError(422, 'audit_snapshot_too_large', 'Audit snapshot exceeds 64 KiB');
  }
  return serialized;
}

export function insertAudit(
  db: BetterSqlite3.Database,
  input: AuditInput,
  nowUtc: string,
  id: string = newId(),
): void {
  const context = currentRequestContext();
  const source: AuditSource = context?.source ?? currentSource();
  const actor = context?.identity.actor ?? (source === 'system' ? 'system' : 'local');
  db.prepare(
    `INSERT INTO audit_events
      (id, org_id, entity_type, entity_id, action, at_utc, source, actor, api_key_id, mcp_client, before_json, after_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.orgId ?? null,
    input.entityType,
    input.entityId,
    input.action,
    nowUtc,
    source,
    actor,
    context?.identity.apiKeyId ?? null,
    context?.identity.mcpClient ?? null,
    snapshot(input.before),
    snapshot(input.after),
    nowUtc,
    nowUtc,
  );
}

export function insertEvent(
  db: BetterSqlite3.Database,
  input: { orgId?: string | null; type: string; subjectId?: string | null; payload?: unknown },
  nowUtc: string,
  id: string = newId(),
): void {
  db.prepare(
    `INSERT INTO events (id, org_id, type, at_utc, subject_id, payload_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.orgId ?? null,
    input.type,
    nowUtc,
    input.subjectId ?? null,
    JSON.stringify(input.payload ?? {}),
    nowUtc,
  );
}
