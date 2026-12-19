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

export function getObligations(deps: MutationDeps, orgId: string, lang: Lang = 'fr'): ObligationDto[] {
  const org = getOrganisation(deps, orgId);
  const controllerRows = deps.db.db
    .prepare('SELECT id, data_json FROM controller_records WHERE org_id = ?')
    .all(orgId) as Array<{ id: string; data_json: string }>;
  const processorRows = deps.db.db
    .prepare('SELECT data_json FROM processor_records WHERE org_id = ?')
    .all(orgId) as Array<{ data_json: string }>;
  const breachRows = deps.db.db
    .prepare('SELECT data_json FROM breaches WHERE org_id = ?')
    .all(orgId) as Array<{ data_json: string }>;
  const controllers = controllerRows.map((row) => ({
    id: row.id,
    ...normalizeControllerData(JSON.parse(row.data_json) as ControllerRecordData),
  }));
  const processors = processorRows.map((row) =>
    normalizeProcessorData(JSON.parse(row.data_json) as ProcessorRecordData),
  );
  const breaches = breachRows.map((row) => JSON.parse(row.data_json) as BreachData);
  const obligations = computeObligations(
    org,
    controllers,
    processors,
    breaches,
    dpiaForObligations(deps, orgId),
    lang,
  );

  const partyRows = deps.db.db.prepare('SELECT id, data_json FROM parties WHERE org_id = ?').all(orgId) as Array<{
    id: string;
    data_json: string;
  }>;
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
): ObligationDto {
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
    const result = getObligations(deps, orgId).find((item) => item.id === obligationId);
    if (!result) throw new AppError(404, 'not_found', 'Obligation not found');
    return result;
  });
}
