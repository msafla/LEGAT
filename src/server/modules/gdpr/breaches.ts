import type {
  BreachData,
  BreachDto,
  BreachEvaluation,
} from '../../../shared/gdpr';
import { applyPatch, type Clearable } from '../../../shared/gdpr';
import type { Lang } from '../../../shared/core';
import { withOrgMutation, type MutationDeps, type MutationTx } from '../../db/database';
import { newId } from '../../db/ids';
import { AppError } from '../../http/errors';
import { decodeCursor, pageSlice } from '../../core/pagination';
import { addRealHours, computeEnisa, emptyGuidance, suggestedDecisions } from './rules';

// Guidance is imported as a type from the shared core through the GDPR barrel.
import type { Guidance as GuidanceShape } from '../../../shared/core';

type BreachRow = {
  id: string;
  org_id: string;
  status: 'open' | 'closed';
  data_json: string;
  evaluation_json: string | null;
  revision: number;
  created_at: string;
  updated_at: string;
};

function parseData(row: BreachRow): BreachData {
  return JSON.parse(row.data_json) as BreachData;
}

function getRow(deps: MutationDeps, orgId: string, id: string): BreachRow {
  const row = deps.db.db.prepare('SELECT * FROM breaches WHERE id = ? AND org_id = ?').get(id, orgId) as
    | BreachRow
    | undefined;
  if (!row) throw new AppError(404, 'not_found', 'Breach not found');
  return row;
}

function processorDeadlines(deps: MutationDeps, orgId: string, breachId: string, data: BreachData) {
  const awareness = data.awarenessAt;
  if (!awareness) return [];
  // One entry per client: several records of one client share its shortest delay.
  const byClient = new Map<string, BreachDto['processorDeadlines'][number]>();
  const alerted = new Map(
    (deps.db.db
      .prepare(
        `SELECT client_id AS clientId, MIN(sent_at) AS sentAt FROM processor_alerts
         WHERE org_id = ? AND breach_id = ? AND status = 'sent' GROUP BY client_id`,
      )
      .all(orgId, breachId) as Array<{ clientId: string; sentAt: string | null }>).map((row) => [row.clientId, row.sentAt]),
  );
  for (const recordId of data.processorRecordIds ?? []) {
    const row = deps.db.db
      .prepare('SELECT data_json FROM processor_records WHERE id = ? AND org_id = ?')
      .get(recordId, orgId) as { data_json: string } | undefined;
    if (!row) continue;
    const record = JSON.parse(row.data_json) as { clientId?: string; alertHours?: number | null };
    if (!record.clientId) continue;
    const party = deps.db.db
      .prepare('SELECT name, data_json FROM parties WHERE id = ? AND org_id = ?')
      .get(record.clientId, orgId) as { name: string; data_json: string } | undefined;
    const partyData = party ? (JSON.parse(party.data_json) as { alertHours?: number | null }) : {};
    const hours = record.alertHours ?? partyData.alertHours ?? null;
    const known = byClient.get(record.clientId);
    if (known && (hours === null || (known.hours !== null && known.hours <= hours))) continue;
    byClient.set(record.clientId, {
      clientId: record.clientId,
      hours,
      deadline: hours === null ? null : addRealHours(awareness, hours),
      ...(party ? { clientName: party.name } : {}),
      alertedAt: alerted.get(record.clientId) ?? null,
    });
  }
  return [...byClient.values()];
}

export function breachGuidance(
  data: BreachData,
  evaluation: BreachEvaluation | null,
  now: string,
  lang: Lang = 'fr',
  cnilNotifiedAt: string | null = null,
): GuidanceShape {
  const guidance = emptyGuidance();
  const t = (fr: string, en: string) => (lang === 'fr' ? fr : en);
  const missing = (field: string, label: string, article: string) => {
    guidance.missing.push({ field, label, article });
    if (!guidance.next) guidance.next = { field, question: label, help: t('Complétez cette information.', 'Fill this information.') };
  };
  const warning = (code: string, field: string, message: string, article: string, blocking = false) => {
    guidance.warnings.push({ code, field, message, rule: message, article, blocking });
  };
  if (!data.awarenessAt) missing('awarenessAt', t('Date et heure de prise de connaissance', 'Awareness date and time'), '33.1, 33.2');
  if (!(data.nature ?? []).length) missing('nature', t('Nature de la violation', 'Breach nature'), '33.3');
  if (data.affectedPeopleCount === undefined) missing('affectedPeopleCount', t('Nombre approximatif de personnes', 'Approximate number of people'), '33.3');
  if (data.affectedRecordCount === undefined) missing('affectedRecordCount', t('Nombre approximatif d’enregistrements', 'Approximate number of records'), '33.3');
  if (!(data.dpcCategories?.length || data.dpcCategory)) missing('dpcCategory', t('Contexte de traitement des données (DPC)', 'Data processing context (DPC)'), 'ENISA');
  if (!(data.eiLevels?.length || data.eiLevel)) missing('eiLevel', t('Facilité d’identification (EI)', 'Ease of identification (EI)'), 'ENISA');
  if (data.severityOverride && !data.severityJustification?.trim()) {
    warning('severity_justification_missing', 'severityJustification', t('Justifiez la correction du niveau de gravité.', 'Justify the severity level correction.'), 'ENISA 3.2', true);
  }
  if (data.dpcScore !== undefined) {
    const categories = data.dpcCategories?.length ? data.dpcCategories : data.dpcCategory ? [data.dpcCategory] : [];
    const base = Math.max(0, ...categories.map((category) => ({ simple: 1, behavioral: 2, financial: 3, sensitive: 4 })[category]));
    if (categories.length > 0 && data.dpcScore !== base && !data.dpcAdjustmentJustification?.trim()) {
      warning('dpc_justification_missing', 'dpcAdjustmentJustification', t('Justifiez tout ajustement du score DPC.', 'Justify every DPC score adjustment.'), 'ENISA Annexe 1', true);
    }
  }
  const suggestions = suggestedDecisions(evaluation);
  if (data.notifyCnil === false && !data.notificationJustification?.trim()) {
    warning('notification_justification_missing', 'notificationJustification', t('Expliquez pourquoi le risque est peu susceptible d’être engendré.', 'Explain why the breach is unlikely to result in a risk.'), '33.1', true);
  }
  if (data.notifyCnil === true && data.awarenessAt) {
    const deadline = addRealHours(data.awarenessAt, 72);
    // A notification recorded within 72 h is not late, however old the breach is.
    if (Date.parse(cnilNotifiedAt ?? now) > Date.parse(deadline) && !data.lateNotificationReason?.trim()) {
      warning('late_notification_reason_missing', 'lateNotificationReason', t('Le motif du retard au-delà de 72 h est obligatoire.', 'A reason is required for notification after 72 hours.'), '33.1', true);
    }
  }
  if (suggestions.communicateToPeople && data.communicateToPeople === false && !data.communicationJustification?.trim()) {
    warning('communication_justification_missing', 'communicationJustification', t('Justifiez la non-communication aux personnes.', 'Justify not communicating to data subjects.'), '34.1, 34.3', true);
  }
  if (data.importedFromAlert) {
    guidance.terms.push('responsable_traitement', 'sous_traitant');
  }
  guidance.terms.push('violation_donnees', 'notification', 'communication');
  return guidance;
}

export function toBreachDto(deps: MutationDeps, row: BreachRow, lang: Lang = 'fr'): BreachDto {
  const data = parseData(row);
  const evaluation = computeEnisa(data);
  const cnilNotifiedAt = (deps.db.db
    .prepare("SELECT MIN(sent_at) AS sentAt FROM cnil_notifications WHERE org_id = ? AND breach_id = ? AND status = 'sent'")
    .get(row.org_id, row.id) as { sentAt: string | null }).sentAt;
  const controllerActive = Boolean(data.importedFromAlert || (data.controllerRecordIds ?? []).length > 0);
  return {
    id: row.id,
    orgId: row.org_id,
    revision: row.revision,
    data,
    evaluation,
    controllerDeadline:
      controllerActive && data.awarenessAt ? addRealHours(data.awarenessAt, 72) : null,
    processorDeadlines: processorDeadlines(deps, row.org_id, row.id, data),
    cnilNotifiedAt,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    guidance: breachGuidance(data, evaluation, deps.clock.nowUtc(), lang, cnilNotifiedAt),
  };
}

export function getBreach(deps: MutationDeps, orgId: string, id: string, lang: Lang = 'fr'): BreachDto {
  return toBreachDto(deps, getRow(deps, orgId, id), lang);
}

/** Every breach of an organisation, for surfaces that must never truncate. */
export function listAllBreaches(deps: MutationDeps, orgId: string, lang: Lang = 'fr'): BreachDto[] {
  const rows = deps.db.db
    .prepare('SELECT * FROM breaches WHERE org_id = ? ORDER BY updated_at DESC, id DESC')
    .all(orgId) as BreachRow[];
  return rows.map((row) => toBreachDto(deps, row, lang));
}

export function listBreaches(
  deps: MutationDeps,
  orgId: string,
  query: { cursor?: string; limit: number; search?: string },
  lang: Lang = 'fr',
): { items: BreachDto[]; nextCursor: string | null } {
  const offset = decodeCursor(query.cursor);
  const search = query.search?.trim() ?? '';
  const rows = deps.db.db
    .prepare(
      `SELECT * FROM breaches WHERE org_id = ? AND (? = '' OR json_has_text(data_json, ?))
       ORDER BY updated_at DESC, id DESC LIMIT ? OFFSET ?`,
    )
    .all(orgId, search, search, query.limit + 1, offset) as BreachRow[];
  const page = pageSlice(rows, query.limit, offset);
  return { items: page.items.map((row) => toBreachDto(deps, row, lang)), nextCursor: page.nextCursor };
}

function normalizeBreach(data: BreachData): BreachData {
  return {
    ...data,
    controllerRecordIds: data.controllerRecordIds ?? [],
    processorRecordIds: data.processorRecordIds ?? [],
    nature: data.nature ?? [],
    circumstances: data.circumstances ?? [],
    clientCounts: data.clientCounts ?? [],
    otherMemberStates: data.otherMemberStates ?? [],
    communicationExceptions: data.communicationExceptions ?? [],
    status: data.status ?? 'open',
  };
}

export function addChronology(
  tx: MutationTx,
  breachId: string,
  kind: string,
  label: string,
  details = '',
  at?: string,
): void {
  const id = newId();
  const atUtc = at ?? tx.nowUtc;
  tx.db
    .prepare(
      `INSERT INTO breach_events
        (id, org_id, breach_id, at_utc, kind, label, details, revision, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    )
    .run(id, tx.orgId, breachId, atUtc, kind, label, details, tx.nowUtc, tx.nowUtc);
}

export function createBreach(deps: MutationDeps, orgId: string, input: BreachData, lang: Lang = 'fr'): BreachDto {
  const data = normalizeBreach({ ...input, status: 'open', closedAt: undefined, closureReason: undefined });
  const id = newId(deps.clock);
  return withOrgMutation(deps, orgId, (tx) => {
    const evaluation = computeEnisa(data);
    tx.db
      .prepare(
        `INSERT INTO breaches (id, org_id, status, data_json, evaluation_json, revision, created_at, updated_at)
         VALUES (?, ?, 'open', ?, ?, 1, ?, ?)`,
      )
      .run(id, orgId, JSON.stringify(data), evaluation ? JSON.stringify(evaluation) : null, tx.nowUtc, tx.nowUtc);
    addChronology(tx, id, 'automatic', 'breach.opened');
    const dto = toBreachDto(deps, getRow(deps, orgId, id), lang);
    tx.audit({ entityType: 'breach', entityId: id, action: 'create', after: dto });
    tx.event('breach.opened', id, { awarenessAt: data.awarenessAt ?? null });
    tx.markChanged();
    return dto;
  });
}

export function updateBreach(
  deps: MutationDeps,
  orgId: string,
  id: string,
  input: Clearable<BreachData>,
  expectedRevision: number,
  lang: Lang = 'fr',
): BreachDto {
  return withOrgMutation(deps, orgId, (tx) => {
    const row = getRow(deps, orgId, id);
    if (row.revision !== expectedRevision) throw new AppError(412, 'precondition_failed', 'Breach revision does not match If-Match');
    const before = toBreachDto(deps, row, lang);
    const stored = parseData(row);
    // Closure facts start the retention clock (SPEC §20): only close/reopen set them.
    const data = normalizeBreach({
      ...applyPatch(stored, input),
      status: row.status,
      closedAt: stored.closedAt,
      closureReason: stored.closureReason,
    });
    const evaluation = computeEnisa(data);
    tx.db
      .prepare(
        `UPDATE breaches SET data_json = ?, evaluation_json = ?, status = ?, revision = revision + 1, updated_at = ?
         WHERE id = ? AND org_id = ?`,
      )
      .run(JSON.stringify(data), evaluation ? JSON.stringify(evaluation) : null, data.status ?? row.status, tx.nowUtc, id, orgId);
    addChronology(tx, id, 'automatic', 'breach.updated');
    const after = toBreachDto(deps, getRow(deps, orgId, id), lang);
    tx.audit({ entityType: 'breach', entityId: id, action: 'update', before, after });
    tx.event('breach.updated', id, {});
    tx.markChanged();
    return after;
  });
}

export function closeBreach(
  deps: MutationDeps,
  orgId: string,
  id: string,
  reason: string,
  expectedRevision: number,
  lang: Lang = 'fr',
): BreachDto {
  return withOrgMutation(deps, orgId, (tx) => {
    const row = getRow(deps, orgId, id);
    if (row.revision !== expectedRevision) throw new AppError(412, 'precondition_failed', 'Breach revision does not match If-Match');
    if (row.status === 'closed') throw new AppError(409, 'breach_already_closed', 'The breach is already closed');
    const before = toBreachDto(deps, row, lang);
    const data = { ...parseData(row), status: 'closed' as const, closedAt: tx.nowUtc, closureReason: reason };
    tx.db
      .prepare('UPDATE breaches SET status = \'closed\', data_json = ?, revision = revision + 1, updated_at = ? WHERE id = ? AND org_id = ?')
      .run(JSON.stringify(data), tx.nowUtc, id, orgId);
    addChronology(tx, id, 'automatic', 'breach.closed', reason);
    const after = toBreachDto(deps, getRow(deps, orgId, id), lang);
    tx.audit({ entityType: 'breach', entityId: id, action: 'close', before, after });
    tx.event('breach.closed', id, { reason });
    tx.markChanged();
    return after;
  });
}

export function reopenBreach(
  deps: MutationDeps,
  orgId: string,
  id: string,
  reason: string,
  expectedRevision: number,
  lang: Lang = 'fr',
): BreachDto {
  return withOrgMutation(deps, orgId, (tx) => {
    const row = getRow(deps, orgId, id);
    if (row.revision !== expectedRevision) throw new AppError(412, 'precondition_failed', 'Breach revision does not match If-Match');
    if (row.status === 'open') throw new AppError(409, 'breach_already_open', 'The breach is already open');
    const before = toBreachDto(deps, row, lang);
    const data = { ...parseData(row), status: 'open' as const, closedAt: undefined, closureReason: undefined };
    tx.db
      .prepare('UPDATE breaches SET status = \'open\', data_json = ?, revision = revision + 1, updated_at = ? WHERE id = ? AND org_id = ?')
      .run(JSON.stringify(data), tx.nowUtc, id, orgId);
    addChronology(tx, id, 'automatic', 'breach.reopened', reason);
    const after = toBreachDto(deps, getRow(deps, orgId, id), lang);
    tx.audit({ entityType: 'breach', entityId: id, action: 'reopen', before, after });
    tx.event('breach.reopened', id, { reason });
    tx.markChanged();
    return after;
  });
}

export function addBreachEvent(
  deps: MutationDeps,
  orgId: string,
  id: string,
  input: { at?: string; label: string; details?: string },
  expectedRevision: number,
  lang: Lang = 'fr',
): BreachDto {
  return withOrgMutation(deps, orgId, (tx) => {
    const row = getRow(deps, orgId, id);
    if (row.revision !== expectedRevision) throw new AppError(412, 'precondition_failed', 'Breach revision does not match If-Match');
    addChronology(tx, id, 'manual', input.label, input.details ?? '', input.at);
    tx.db.prepare('UPDATE breaches SET revision = revision + 1, updated_at = ? WHERE id = ? AND org_id = ?').run(tx.nowUtc, id, orgId);
    const after = toBreachDto(deps, getRow(deps, orgId, id), lang);
    tx.audit({ entityType: 'breach_event', entityId: id, action: 'add_event', after: input });
    tx.markChanged();
    return after;
  });
}

export function listBreachEvents(deps: MutationDeps, orgId: string, id: string) {
  getRow(deps, orgId, id);
  return (deps.db.db
    .prepare('SELECT id, at_utc AS at, kind, label, details FROM breach_events WHERE org_id = ? AND breach_id = ? ORDER BY at_utc, id')
    .all(orgId, id) as Array<{ id: string; at: string; kind: string; label: string; details: string }>);
}
