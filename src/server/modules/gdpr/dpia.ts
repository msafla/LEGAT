import type {
  ControllerRecordData,
  DpiaCriterion,
  DpiaScreeningInput,
} from '../../../shared/gdpr';
import { CONTENT_VERSION } from '../../../shared/limits';
import type { Lang } from '../../../shared/core';
import { withOrgMutation, type MutationDeps } from '../../db/database';
import { newId } from '../../db/ids';
import { AppError } from '../../http/errors';
import { getRecord } from './records';
import { computeDpia } from './rules';

export type DpiaDto = DpiaScreeningInput & {
  id: string;
  orgId: string;
  recordId: string;
  revision: number;
  conclusion: 'required' | 'not_required' | 'to_assess' | 'not_required_a_priori';
  criteria: DpiaCriterion[];
  trace: string[];
  contentVersion: string;
  createdAt: string;
  updatedAt: string;
};

type DpiaRow = {
  id: string;
  org_id: string;
  record_id: string;
  input_json: string;
  conclusion: DpiaDto['conclusion'];
  trace_json: string;
  content_version: string;
  confirmed: number;
  revision: number;
  created_at: string;
  updated_at: string;
};

function toDto(row: DpiaRow): DpiaDto {
  const input = JSON.parse(row.input_json) as DpiaScreeningInput;
  return {
    ...input,
    id: row.id,
    orgId: row.org_id,
    recordId: row.record_id,
    revision: row.revision,
    conclusion: row.conclusion,
    criteria: input.criteria ?? [],
    // The column is authoritative: updating the record invalidates the confirmation.
    confirmed: Boolean(row.confirmed),
    trace: JSON.parse(row.trace_json) as string[],
    contentVersion: row.content_version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function getRow(deps: MutationDeps, orgId: string, recordId: string): DpiaRow | undefined {
  return deps.db.db
    .prepare('SELECT * FROM dpia_screenings WHERE org_id = ? AND record_id = ?')
    .get(orgId, recordId) as DpiaRow | undefined;
}

export function getDpia(
  deps: MutationDeps,
  orgId: string,
  recordId: string,
  lang: Lang = 'fr',
): DpiaDto {
  const record = getRecord(deps, 'controller', orgId, recordId, lang);
  const row = getRow(deps, orgId, recordId);
  if (row) return toDto(row);
  const result = computeDpia({}, record.data as ControllerRecordData);
  const now = deps.clock.nowUtc();
  return {
    id: 'preview',
    orgId,
    recordId,
    revision: 0,
    conclusion: result.conclusion,
    criteria: result.criteria,
    trace: result.trace,
    contentVersion: CONTENT_VERSION,
    confirmed: false,
    createdAt: now,
    updatedAt: now,
  };
}

export function saveDpia(
  deps: MutationDeps,
  orgId: string,
  recordId: string,
  input: DpiaScreeningInput,
  expectedRevision?: number,
  lang: Lang = 'fr',
): DpiaDto {
  const record = getRecord(deps, 'controller', orgId, recordId, lang);
  const result = computeDpia(input, record.data as ControllerRecordData);
  const existing = getRow(deps, orgId, recordId);
  if (existing && expectedRevision !== undefined && existing.revision !== expectedRevision) {
    throw new AppError(412, 'precondition_failed', 'DPIA revision does not match If-Match');
  }
  const id = existing?.id ?? newId(deps.clock);
  return withOrgMutation(deps, orgId, (tx) => {
    const before = existing ? toDto(existing) : null;
    const value = { ...input, criteria: result.criteria, confirmed: input.confirmed ?? false };
    if (existing) {
      tx.db
        .prepare(
          `UPDATE dpia_screenings SET input_json = ?, conclusion = ?, trace_json = ?, content_version = ?,
           confirmed = ?, revision = revision + 1, updated_at = ? WHERE id = ? AND org_id = ?`,
        )
        .run(
          JSON.stringify(value),
          result.conclusion,
          JSON.stringify(result.trace),
          CONTENT_VERSION,
          value.confirmed ? 1 : 0,
          tx.nowUtc,
          id,
          orgId,
        );
    } else {
      tx.db
        .prepare(
          `INSERT INTO dpia_screenings
            (id, org_id, record_id, input_json, conclusion, trace_json, content_version, confirmed, revision, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        )
        .run(
          id,
          orgId,
          recordId,
          JSON.stringify(value),
          result.conclusion,
          JSON.stringify(result.trace),
          CONTENT_VERSION,
          value.confirmed ? 1 : 0,
          tx.nowUtc,
          tx.nowUtc,
        );
    }
    const after = toDto(getRow(deps, orgId, recordId) as DpiaRow);
    tx.audit({ entityType: 'dpia_screening', entityId: id, action: existing ? 'update' : 'create', before, after });
    tx.event('dpia_screening.evaluated', id, { recordId, conclusion: result.conclusion });
    tx.markChanged();
    return after;
  });
}

export function dpiaForObligations(
  deps: MutationDeps,
  orgId: string,
): Array<{
  recordId: string;
  conclusion: string;
  residualHighRisk?: boolean;
  dpiaReference?: string;
  confirmed?: boolean;
  criteria?: DpiaCriterion[];
}> {
  const rows = deps.db.db
    .prepare('SELECT * FROM dpia_screenings WHERE org_id = ?')
    .all(orgId) as DpiaRow[];
  return rows.map((row) => {
    const input = JSON.parse(row.input_json) as DpiaScreeningInput;
    return {
      recordId: row.record_id,
      conclusion: row.conclusion,
      residualHighRisk: input.residualHighRisk,
      dpiaReference: input.dpiaReference,
      confirmed: Boolean(row.confirmed),
      criteria: input.criteria ?? [],
    };
  });
}

export function markDpiaStale(deps: MutationDeps, orgId: string, recordId: string, now: string): void {
  deps.db.db
    .prepare('UPDATE dpia_screenings SET confirmed = 0, updated_at = ? WHERE org_id = ? AND record_id = ?')
    .run(now, orgId, recordId);
}
