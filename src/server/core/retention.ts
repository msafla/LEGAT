import { createHash } from 'node:crypto';
import { withOrgMutation, type MutationDeps, type MutationTx } from '../db/database';
import { newId } from '../db/ids';
import { AppError } from '../http/errors';
import { retentionDeadline } from '../modules/gdpr/rules';
import { getOrganisation } from './organisations';

export type RetentionCandidate = {
  entityType: 'controller_record' | 'processor_record' | 'breach';
  entityId: string;
  closedAt: string;
  eraseAfter: string;
  /** Name or description, so a person knows what they are about to erase. */
  label?: string;
};

function closedInstant(value: string): string {
  return value.length === 10 ? `${value}T00:00:00.000Z` : value;
}

export function retentionCandidates(deps: MutationDeps, orgId: string): RetentionCandidate[] {
  const org = getOrganisation(deps, orgId);
  const years = org.retentionYears ?? 5;
  const now = Date.parse(deps.clock.nowUtc());
  const candidates: RetentionCandidate[] = [];
  const collect = (
    entityType: RetentionCandidate['entityType'],
    table: 'controller_records' | 'processor_records' | 'breaches',
  ) => {
    const rows = deps.db.db
      .prepare(`SELECT id, data_json FROM ${table} WHERE org_id = ? AND status = 'closed'`)
      .all(orgId) as Array<{ id: string; data_json: string }>;
    for (const row of rows) {
      const data = JSON.parse(row.data_json) as { closedAt?: string; name?: string; description?: string };
      if (!data.closedAt) continue;
      const closedAt = closedInstant(data.closedAt);
      const eraseAfter = retentionDeadline(closedAt, years);
      if (Date.parse(eraseAfter) <= now) {
        const label = (data.name ?? data.description ?? '').trim().slice(0, 160);
        candidates.push({ entityType, entityId: row.id, closedAt, eraseAfter, ...(label ? { label } : {}) });
      }
    }
  };
  collect('controller_record', 'controller_records');
  collect('processor_record', 'processor_records');
  collect('breach', 'breaches');
  return candidates.sort((a, b) => a.eraseAfter.localeCompare(b.eraseAfter) || a.entityId.localeCompare(b.entityId));
}

const TABLE_FOR = {
  controller_record: 'controller_records',
  processor_record: 'processor_records',
  breach: 'breaches',
} as const;

/** Identifiers of the item and of every row that disappears with it. */
function ownedIds(tx: MutationTx, candidate: RetentionCandidate): string[] {
  const read = (sql: string) =>
    (tx.db.prepare(sql).all(candidate.entityId, tx.orgId) as Array<{ id: string }>).map((row) => row.id);
  const ids = [candidate.entityId];
  if (candidate.entityType === 'breach') {
    ids.push(
      ...read('SELECT id FROM breach_events WHERE breach_id = ? AND org_id = ?'),
      ...read('SELECT id FROM cnil_notifications WHERE breach_id = ? AND org_id = ?'),
      ...read('SELECT id FROM processor_alerts WHERE breach_id = ? AND org_id = ?'),
    );
  } else if (candidate.entityType === 'controller_record') {
    ids.push(...read('SELECT id FROM dpia_screenings WHERE record_id = ? AND org_id = ?'));
  }
  return ids;
}

/**
 * SPEC §20: the trace keeps what, when and who, "without the erased content".
 * Rows stay in the append-only journals; only their content columns are emptied,
 * and each emptied row is registered against the erasure report.
 */
function redactErasedContent(tx: MutationTx, deps: MutationDeps, erasureId: string, ids: string[]): void {
  const list = JSON.stringify(ids);
  const proposals = (tx.db
    .prepare(
      `SELECT id FROM proposals WHERE org_id = ? AND EXISTS (
         SELECT 1 FROM json_each(?) j
         WHERE instr(arguments_json, j.value) > 0 OR instr(COALESCE(result_json, ''), j.value) > 0
       )`,
    )
    .all(tx.orgId, list) as Array<{ id: string }>).map((row) => row.id);
  const subjects = JSON.stringify([...ids, ...proposals]);
  const register = tx.db.prepare(
    `INSERT INTO content_redactions (id, org_id, erasure_id, source, source_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  const audits = tx.db
    .prepare(
      `SELECT id FROM audit_events WHERE org_id = ? AND entity_type <> 'erasure'
       AND (before_json IS NOT NULL OR after_json IS NOT NULL)
       AND entity_id IN (SELECT value FROM json_each(?))`,
    )
    .all(tx.orgId, subjects) as Array<{ id: string }>;
  const redactAudit = tx.db.prepare('UPDATE audit_events SET before_json = NULL, after_json = NULL WHERE id = ?');
  for (const row of audits) {
    register.run(newId(deps.clock), tx.orgId, erasureId, 'audit', row.id, tx.nowUtc, tx.nowUtc);
    redactAudit.run(row.id);
  }
  const events = tx.db
    .prepare(
      `SELECT id FROM events WHERE org_id = ? AND payload_json <> '{}'
       AND subject_id IN (SELECT value FROM json_each(?))`,
    )
    .all(tx.orgId, subjects) as Array<{ id: string }>;
  const redactEvent = tx.db.prepare("UPDATE events SET payload_json = '{}' WHERE id = ?");
  for (const row of events) {
    register.run(newId(deps.clock), tx.orgId, erasureId, 'event', row.id, tx.nowUtc, tx.nowUtc);
    redactEvent.run(row.id);
  }
  tx.db
    .prepare(
      `UPDATE proposals SET summary = operation, diff_json = '{}', warnings_json = '[]', arguments_json = '{}', result_json = NULL, updated_at = ?
       WHERE org_id = ? AND id IN (SELECT value FROM json_each(?))`,
    )
    .run(tx.nowUtc, tx.orgId, JSON.stringify(proposals));
  tx.db
    .prepare(
      `DELETE FROM idempotency_keys WHERE org_id = ? AND EXISTS (
         SELECT 1 FROM json_each(?) j WHERE instr(response_json, j.value) > 0
       )`,
    )
    .run(tx.orgId, list);
}

/** Called only by the guarded internal UI route, never by public API or MCP. */
export function purgeExpired(
  deps: MutationDeps,
  orgId: string,
  entityIds: string[],
  confirmation: string,
  actor: string,
): { erased: RetentionCandidate[]; pvSha256: string } {
  if (confirmation !== 'EFFACER') throw new AppError(422, 'confirmation_failed', 'Type EFFACER to confirm');
  const candidates = retentionCandidates(deps, orgId);
  const selected = candidates.filter((candidate) => entityIds.includes(candidate.entityId));
  if (selected.length !== new Set(entityIds).size) {
    throw new AppError(422, 'retention_locked', 'Every selected item must still be retention-eligible');
  }
  return withOrgMutation(deps, orgId, (tx) => {
    const erased: RetentionCandidate[] = [];
    for (const candidate of selected) {
      // Re-check inside the transaction so a concurrent clock/data change cannot purge early.
      const stillEligible = retentionCandidates(deps, orgId).some(
        (item) => item.entityId === candidate.entityId && item.entityType === candidate.entityType,
      );
      if (!stillEligible) throw new AppError(422, 'retention_locked', 'Retention eligibility changed');
      const ids = ownedIds(tx, candidate);
      const erasureId = newId(deps.clock);
      if (candidate.entityType === 'breach') {
        // Follow-up notifications reference their parent with ON DELETE RESTRICT.
        tx.db.prepare('UPDATE cnil_notifications SET parent_id = NULL WHERE breach_id = ? AND org_id = ?').run(candidate.entityId, orgId);
      }
      tx.db.prepare(`DELETE FROM ${TABLE_FOR[candidate.entityType]} WHERE id = ? AND org_id = ?`).run(candidate.entityId, orgId);
      const pvSha256 = createHash('sha256')
        .update(JSON.stringify({ entityType: candidate.entityType, entityId: candidate.entityId, at: tx.nowUtc }))
        .digest('hex');
      tx.db
        .prepare(
          `INSERT INTO erasures (id, org_id, entity_type, entity_id, at_utc, actor, pv_sha256, revision, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        )
        .run(erasureId, orgId, candidate.entityType, candidate.entityId, tx.nowUtc, actor, pvSha256, tx.nowUtc, tx.nowUtc);
      redactErasedContent(tx, deps, erasureId, ids);
      // Deliberately no before/after business content in the erasure audit entry.
      tx.audit({
        entityType: 'erasure',
        entityId: candidate.entityId,
        action: 'purge_expired',
        before: { entityType: candidate.entityType, entityId: candidate.entityId },
        after: { erasedAt: tx.nowUtc, pvSha256 },
      });
      // The report returned to the browser follows the same rule: no erased content.
      erased.push({ entityType: candidate.entityType, entityId: candidate.entityId, closedAt: candidate.closedAt, eraseAfter: candidate.eraseAfter });
    }
    tx.event('retention.purged', orgId, { count: erased.length });
    tx.markChanged();
    const pvSha256 = createHash('sha256').update(JSON.stringify(erased)).digest('hex');
    return { erased, pvSha256 };
  });
}

export type ErasureDto = {
  id: string;
  entityType: 'controller_record' | 'processor_record' | 'breach';
  entityId: string;
  at: string;
  actor: string;
  pvSha256: string;
};

export function listErasures(deps: MutationDeps, orgId: string): ErasureDto[] {
  return deps.db.db
    .prepare('SELECT id, entity_type AS entityType, entity_id AS entityId, at_utc AS at, actor, pv_sha256 AS pvSha256 FROM erasures WHERE org_id = ? ORDER BY at_utc DESC')
    .all(orgId) as ErasureDto[];
}

