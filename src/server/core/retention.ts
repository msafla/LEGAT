import { createHash } from 'node:crypto';
import { withOrgMutation, type MutationDeps } from '../db/database';
import { newId } from '../db/ids';
import { AppError } from '../http/errors';
import { retentionDeadline } from '../modules/gdpr/rules';
import { getOrganisation } from './organisations';

export type RetentionCandidate = {
  entityType: 'controller_record' | 'processor_record' | 'breach';
  entityId: string;
  closedAt: string;
  eraseAfter: string;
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
      const data = JSON.parse(row.data_json) as { closedAt?: string };
      if (!data.closedAt) continue;
      const closedAt = closedInstant(data.closedAt);
      const eraseAfter = retentionDeadline(closedAt, years);
      if (Date.parse(eraseAfter) <= now) {
        candidates.push({ entityType, entityId: row.id, closedAt, eraseAfter });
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
      tx.db.prepare(`DELETE FROM ${TABLE_FOR[candidate.entityType]} WHERE id = ? AND org_id = ?`).run(candidate.entityId, orgId);
      const pvSha256 = createHash('sha256')
        .update(JSON.stringify({ entityType: candidate.entityType, entityId: candidate.entityId, at: tx.nowUtc }))
        .digest('hex');
      tx.db
        .prepare(
          `INSERT INTO erasures (id, org_id, entity_type, entity_id, at_utc, actor, pv_sha256, revision, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        )
        .run(newId(deps.clock), orgId, candidate.entityType, candidate.entityId, tx.nowUtc, actor, pvSha256, tx.nowUtc, tx.nowUtc);
      // Deliberately no before/after business content in the erasure audit entry.
      tx.audit({
        entityType: 'erasure',
        entityId: candidate.entityId,
        action: 'purge_expired',
        before: { entityType: candidate.entityType, entityId: candidate.entityId },
        after: { erasedAt: tx.nowUtc, pvSha256 },
      });
      erased.push(candidate);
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

