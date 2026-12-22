import type {
  BreachData,
  ControllerRecordData,
  ObligationDto,
  ProcessorRecordData,
} from '../../../shared/gdpr';
import type { Lang } from '../../../shared/core';
import { withOrgMutation, type MutationDeps } from '../../db/database';
import { newId } from '../../db/ids';
import { AppError } from '../../http/errors';
import { formatDateTime } from '../../../shared/datetime';
import { getOrganisation } from '../../core/organisations';
import { computeObligations, normalizeControllerData, normalizeProcessorData } from './rules';
import { dpiaForObligations } from './dpia';

type OverrideRow = {
  id: string;
  org_id: string;
  obligation: string;
  justification: string;
  author: string;
  revision: number;
  created_at: string;
  updated_at: string;
};

type LiveRecordRow = { id: string; status: string; review_date: string | null; data_json: string };

export function getObligations(deps: MutationDeps, orgId: string, lang: Lang = 'fr'): ObligationDto[] {
  const org = getOrganisation(deps, orgId);
  // Closed records are archives: they no longer describe a live processing operation.
  const controllerRows = deps.db.db
    .prepare("SELECT id, status, review_date, data_json FROM controller_records WHERE org_id = ? AND status <> 'closed'")
    .all(orgId) as LiveRecordRow[];
  const processorRows = deps.db.db
    .prepare("SELECT id, status, review_date, data_json FROM processor_records WHERE org_id = ? AND status <> 'closed'")
    .all(orgId) as LiveRecordRow[];
  const breachRows = deps.db.db
    .prepare(
      `SELECT b.data_json, (SELECT MIN(n.sent_at) FROM cnil_notifications n WHERE n.breach_id = b.id AND n.status = 'sent') AS notified_at
       FROM breaches b WHERE b.org_id = ? AND b.status = 'open' ORDER BY b.created_at`,
    )
    .all(orgId) as Array<{ data_json: string; notified_at: string | null }>;
  const partyRows = deps.db.db.prepare('SELECT id, name, data_json FROM parties WHERE org_id = ?').all(orgId) as Array<{
    id: string;
    name: string;
    data_json: string;
  }>;
  const controllers = controllerRows.map((row) => ({
    id: row.id,
    ...normalizeControllerData(JSON.parse(row.data_json) as ControllerRecordData),
  }));
  const processors = processorRows.map((row) =>
    normalizeProcessorData(JSON.parse(row.data_json) as ProcessorRecordData),
  );
  const usedProcessorIds = new Set(controllers.flatMap((record) => record.processorIds ?? []));
  const today = deps.clock.todayParis();
  const obligations = computeObligations(
    org,
    controllers,
    processors,
    breachRows.map((row) => ({ ...(JSON.parse(row.data_json) as BreachData), cnilNotifiedAt: row.notified_at })),
    dpiaForObligations(deps, orgId),
    lang,
    {
      processors: partyRows
        .filter((row) => usedProcessorIds.has(row.id))
        .map((row) => ({
          name: row.name,
          contractReference: (JSON.parse(row.data_json) as { contractReference?: string }).contractReference,
        })),
      recordsToReview: [...controllerRows, ...processorRows].filter(
        (row) => row.status === 'to_review' || (row.status === 'validated' && row.review_date !== null && row.review_date < today),
      ).length,
      now: deps.clock.nowUtc(),
      formatDateTime: (value) => formatDateTime(value, lang, org.timezone),
    },
  );

  const agreements = new Map(
    partyRows.map((row) => [row.id, (JSON.parse(row.data_json) as { agreementReference?: string }).agreementReference]),
  );
  const joint = obligations.find((item) => item.id === 'joint_controllers');
  if (joint && joint.status !== 'not_applicable') {
    const missing = controllers.some((record) =>
      (record.jointControllerIds ?? []).some((partyId) => !agreements.get(partyId)?.trim()),
    );
    if (missing) {
      joint.status = 'applicable';
      joint.alerts = [lang === 'fr' ? 'Accord de responsables conjoints absent' : 'Joint controller agreement missing'];
    }
  }

  const overrides = deps.db.db
    .prepare('SELECT * FROM obligation_overrides WHERE org_id = ?')
    .all(orgId) as OverrideRow[];
  for (const override of overrides) {
    const obligation = obligations.find((item) => item.id === override.obligation);
    if (!obligation) continue;
    obligation.status = 'not_applicable';
    obligation.overridden = true;
    obligation.override = {
      justification: override.justification,
      author: override.author,
      at: override.updated_at,
      revision: override.revision,
    };
    obligation.reasoning += ` ${lang === 'fr' ? 'Forçage humain' : 'Human override'}: ${override.justification} (${override.author})`;
  }
  return obligations;
}

export function overrideObligation(
  deps: MutationDeps,
  orgId: string,
  obligationId: string,
  justification: string,
  author: string,
  expectedRevision?: number,
  lang: Lang = 'fr',
): ObligationDto {
  if (!getObligations(deps, orgId, lang).some((item) => item.id === obligationId)) {
    throw new AppError(404, 'not_found', 'Obligation not found');
  }
  const existing = deps.db.db
    .prepare('SELECT * FROM obligation_overrides WHERE org_id = ? AND obligation = ?')
    .get(orgId, obligationId) as OverrideRow | undefined;
  if (existing && expectedRevision === undefined) {
    throw new AppError(428, 'precondition_required', 'If-Match is required when updating an override');
  }
  if (existing && expectedRevision !== undefined && existing.revision !== expectedRevision) {
    throw new AppError(412, 'precondition_failed', 'Override revision does not match If-Match');
  }
  const id = existing?.id ?? newId(deps.clock);
  return withOrgMutation(deps, orgId, (tx) => {
    const before = existing ?? null;
    if (existing) {
      tx.db
        .prepare(
          `UPDATE obligation_overrides SET justification = ?, author = ?, revision = revision + 1, updated_at = ?
           WHERE id = ? AND org_id = ?`,
        )
        .run(justification, author, tx.nowUtc, id, orgId);
    } else {
      tx.db
        .prepare(
          `INSERT INTO obligation_overrides
            (id, org_id, obligation, justification, author, revision, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
        )
        .run(id, orgId, obligationId, justification, author, tx.nowUtc, tx.nowUtc);
    }
    const after = deps.db.db
      .prepare('SELECT * FROM obligation_overrides WHERE id = ?')
      .get(id) as OverrideRow;
    tx.audit({ entityType: 'obligation_override', entityId: id, action: existing ? 'update' : 'create', before, after });
    tx.event('obligation.overridden', id, { obligation: obligationId });
    tx.markChanged();
    const result = getObligations(deps, orgId, lang).find((item) => item.id === obligationId);
    if (!result) throw new AppError(404, 'not_found', 'Obligation not found');
    return result;
  });
}

/** Withdraws a human override: the calculated status applies again. */
export function clearObligationOverride(
  deps: MutationDeps,
  orgId: string,
  obligationId: string,
  expectedRevision: number,
  lang: Lang = 'fr',
): ObligationDto {
  return withOrgMutation(deps, orgId, (tx) => {
    const existing = tx.db
      .prepare('SELECT * FROM obligation_overrides WHERE org_id = ? AND obligation = ?')
      .get(orgId, obligationId) as OverrideRow | undefined;
    if (!existing) throw new AppError(404, 'not_found', 'Obligation override not found');
    if (existing.revision !== expectedRevision) {
      throw new AppError(412, 'precondition_failed', 'Override revision does not match If-Match');
    }
    tx.db.prepare('DELETE FROM obligation_overrides WHERE id = ? AND org_id = ?').run(existing.id, orgId);
    tx.audit({ entityType: 'obligation_override', entityId: existing.id, action: 'delete', before: existing, after: null });
    tx.event('obligation.override_cleared', existing.id, { obligation: obligationId });
    tx.markChanged();
    const result = getObligations(deps, orgId, lang).find((item) => item.id === obligationId);
    if (!result) throw new AppError(404, 'not_found', 'Obligation not found');
    return result;
  });
}
