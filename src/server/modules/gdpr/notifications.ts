import { applyPatch, type Clearable } from '../../../shared/gdpr';
import type {
  CnilNotificationInput,
  ControllerRecordData,
} from '../../../shared/gdpr';
import type { Guidance, Lang } from '../../../shared/core';
import { breachLabel, breachLabels } from '../../../shared/breach-labels';
import { withOrgMutation, type MutationDeps } from '../../db/database';
import { newId } from '../../db/ids';
import { AppError } from '../../http/errors';
import { getOrganisation } from '../../core/organisations';
import { addChronology, getBreach } from './breaches';
import { emptyGuidance } from './rules';

export type CnilNotificationDto = {
  id: string;
  orgId: string;
  breachId: string;
  parentId: string | null;
  revision: number;
  type: 'initial' | 'complementary' | 'complete';
  status: 'draft' | 'ready' | 'sent';
  data: CnilNotificationInput;
  guidance: Guidance;
  ready: boolean;
  sentAt: string | null;
  cnilNumber: string | null;
  createdAt: string;
  updatedAt: string;
};

type NotificationRow = {
  id: string;
  org_id: string;
  breach_id: string;
  parent_id: string | null;
  type: 'initial' | 'complementary' | 'complete';
  status: 'draft' | 'ready' | 'sent';
  data_json: string;
  sent_at: string | null;
  cnil_number: string | null;
  revision: number;
  created_at: string;
  updated_at: string;
};

function rowToDto(row: NotificationRow): CnilNotificationDto {
  const data = JSON.parse(row.data_json) as CnilNotificationInput;
  const guidance = notificationGuidance(data);
  return {
    id: row.id,
    orgId: row.org_id,
    breachId: row.breach_id,
    parentId: row.parent_id,
    revision: row.revision,
    type: row.type,
    status: row.status,
    data,
    guidance,
    ready: guidance.missing.length === 0 && !guidance.warnings.some((warning) => warning.blocking),
    sentAt: row.sent_at,
    cnilNumber: row.cnil_number,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function getRow(deps: MutationDeps, orgId: string, id: string): NotificationRow {
  const row = deps.db.db
    .prepare('SELECT * FROM cnil_notifications WHERE id = ? AND org_id = ?')
    .get(id, orgId) as NotificationRow | undefined;
  if (!row) throw new AppError(404, 'not_found', 'Notification not found');
  return row;
}

export function notificationGuidance(data: CnilNotificationInput): Guidance {
  const guidance = emptyGuidance();
  const required: Array<[keyof CnilNotificationInput, string, string]> = [
    ['nature', 'Nature, catégories et nombres de personnes/enregistrements', '33.3.a'],
    ['peopleCategories', 'Catégories de personnes concernées', '33.3.a'],
    ['recordCategories', 'Catégories d’enregistrements concernés', '33.3.a'],
    ['contactName', 'Nom du DPO ou du point de contact', '33.3.b'],
    ['contactDetails', 'Coordonnées du DPO ou du point de contact', '33.3.b'],
    ['likelyConsequences', 'Conséquences probables', '33.3.c'],
    ['measures', 'Mesures prises ou envisagées', '33.3.d'],
  ];
  for (const [field, label, article] of required) {
    const value = data[field];
    if (value === undefined || value === null || String(value).trim() === '') {
      guidance.missing.push({ field, label, article });
    }
  }
  if (data.peopleCount === undefined) guidance.missing.push({ field: 'peopleCount', label: 'Nombre approximatif de personnes', article: '33.3.a' });
  if (data.recordCount === undefined) guidance.missing.push({ field: 'recordCount', label: 'Nombre approximatif d’enregistrements', article: '33.3.a' });
  if (data.lateReason === undefined && data.sentAt && data.awarenessAt) {
    const late = Date.parse(data.sentAt) - Date.parse(data.awarenessAt) > 72 * 3_600_000;
    if (late) {
      guidance.warnings.push({
        code: 'late_notification_reason_missing',
        field: 'lateReason',
        message: 'Le motif du retard au-delà de 72 heures est obligatoire.',
        rule: 'Article 33.1 : documenter le retard.',
        article: '33.1',
        blocking: true,
      });
    }
  }
  guidance.next = guidance.missing[0]
    ? { field: guidance.missing[0].field, question: guidance.missing[0].label, help: 'Ce bloc est repris dans le téléservice CNIL.' }
    : null;
  guidance.terms = ['notification', 'violation_donnees', 'dpo'];
  return guidance;
}

export function prefillNotification(
  deps: MutationDeps,
  orgId: string,
  breachId: string,
  lang: Lang = 'fr',
): CnilNotificationInput {
  void lang; // The CNIL dossier is always French, independently of the UI language.
  const breach = getBreach(deps, orgId, breachId, 'fr');
  const org = getOrganisation(deps, orgId);
  const data = breach.data;
  const recordRows = deps.db.db
    .prepare('SELECT data_json FROM controller_records WHERE org_id = ? AND id IN (SELECT value FROM json_each(?))')
    .all(orgId, JSON.stringify(data.controllerRecordIds ?? [])) as Array<{ data_json: string }>;
  const records = recordRows.map((row) => JSON.parse(row.data_json) as ControllerRecordData);
  const peopleCategories = [...new Set(records.flatMap((record) => record.dataSubjectCategories ?? []))].join('\n');
  const recordCategories = [...new Set(records.flatMap((record) => (record.dataCategories ?? []).map((category) => category.name)))].join('\n');
  const dpo = org.dpo;
  return {
    type: 'initial',
    organizationIdentity: org.name,
    sector: org.sector,
    nature: breachLabels('nature', data.nature, 'fr'),
    peopleCategories,
    peopleCount: data.affectedPeopleCount,
    recordCategories,
    recordCount: data.affectedRecordCount,
    contactName: dpo?.name || org.breachContact,
    contactDetails: dpo?.contact || org.breachContact,
    likelyConsequences: data.consequences,
    measures: [data.measuresTaken, data.measuresPlanned].filter(Boolean).join('\n'),
    startedAt: data.startedAt,
    endedAt: data.endedAt,
    awarenessAt: data.awarenessAt,
    circumstances: breachLabels('circumstance', data.circumstances, 'fr'),
    origin: [
      data.origin ? breachLabel('origin', data.origin, 'fr') : '',
      data.originIntent ? breachLabel('originIntent', data.originIntent, 'fr') : '',
    ].filter(Boolean).join(', '),
    otherMemberStatesExplanation: (data.otherMemberStates ?? []).length
      ? `Personnes situées dans : ${(data.otherMemberStates ?? []).join(', ')}. Examiner le guichet unique et l’autorité chef de file (article 56).`
      : undefined,
    communicationStatus: data.communicateToPeople === false ? 'not_done' : data.communicateToPeople === true ? 'planned' : undefined,
    communicationJustification: data.communicationJustification,
    lateReason: data.lateNotificationReason,
  };
}

export function createNotification(
  deps: MutationDeps,
  orgId: string,
  breachId: string,
  input: CnilNotificationInput,
): CnilNotificationDto {
  const defaults = prefillNotification(deps, orgId, breachId);
  const data = { ...defaults, ...input };
  const type = data.type ?? (data.parentId ? 'complementary' : 'initial');
  const id = newId(deps.clock);
  return withOrgMutation(deps, orgId, (tx) => {
    const guidance = notificationGuidance(data);
    const status = guidance.missing.length === 0 && !guidance.warnings.some((warning) => warning.blocking) ? 'ready' : 'draft';
    tx.db
      .prepare(
        `INSERT INTO cnil_notifications
          (id, org_id, breach_id, parent_id, type, status, data_json, revision, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      )
      .run(id, orgId, breachId, data.parentId ?? null, type, status, JSON.stringify(data), tx.nowUtc, tx.nowUtc);
    const dto = rowToDto(getRow(deps, orgId, id));
    tx.audit({ entityType: 'cnil_notification', entityId: id, action: 'create', after: dto });
    addChronology(tx, breachId, 'automatic', 'cnil_notification.prepared');
    tx.event('cnil_notification.prepared', id, { breachId, type });
    tx.markChanged();
    return dto;
  });
}

export function updateNotification(
  deps: MutationDeps,
  orgId: string,
  id: string,
  input: Clearable<CnilNotificationInput>,
  expectedRevision: number,
): CnilNotificationDto {
  return withOrgMutation(deps, orgId, (tx) => {
    const row = getRow(deps, orgId, id);
    if (row.revision !== expectedRevision) throw new AppError(412, 'precondition_failed', 'Notification revision does not match If-Match');
    const before = rowToDto(row);
    const data = applyPatch(JSON.parse(row.data_json) as CnilNotificationInput, input);
    const guidance = notificationGuidance(data);
    const status = row.status === 'sent' ? 'sent' : guidance.missing.length === 0 && !guidance.warnings.some((warning) => warning.blocking) ? 'ready' : 'draft';
    tx.db
      .prepare(
        `UPDATE cnil_notifications SET data_json = ?, type = ?, status = ?, revision = revision + 1, updated_at = ?
         WHERE id = ? AND org_id = ?`,
      )
      .run(JSON.stringify(data), data.type ?? row.type, status, tx.nowUtc, id, orgId);
    const after = rowToDto(getRow(deps, orgId, id));
    tx.audit({ entityType: 'cnil_notification', entityId: id, action: 'update', before, after });
    addChronology(tx, row.breach_id, 'automatic', 'cnil_notification.updated');
    tx.markChanged();
    return after;
  });
}

export function getNotification(deps: MutationDeps, orgId: string, id: string): CnilNotificationDto {
  return rowToDto(getRow(deps, orgId, id));
}

export function listNotifications(deps: MutationDeps, orgId: string, breachId: string): CnilNotificationDto[] {
  getBreach(deps, orgId, breachId);
  const rows = deps.db.db
    .prepare('SELECT * FROM cnil_notifications WHERE org_id = ? AND breach_id = ? ORDER BY created_at, id')
    .all(orgId, breachId) as NotificationRow[];
  return rows.map(rowToDto);
}

export function recordNotificationSent(
  deps: MutationDeps,
  orgId: string,
  id: string,
  input: { sentAt: string; cnilNumber?: string; type?: 'initial' | 'complementary' | 'complete' },
  expectedRevision: number,
): CnilNotificationDto {
  return withOrgMutation(deps, orgId, (tx) => {
    const row = getRow(deps, orgId, id);
    if (row.revision !== expectedRevision) throw new AppError(412, 'precondition_failed', 'Notification revision does not match If-Match');
    const before = rowToDto(row);
    const data = { ...JSON.parse(row.data_json), ...input, sentAt: input.sentAt } as CnilNotificationInput;
    const guidance = notificationGuidance(data);
    if (guidance.missing.length > 0 || guidance.warnings.some((warning) => warning.blocking)) {
      throw new AppError(422, 'notification_not_ready', 'The CNIL dossier is not ready to record as sent',
        Object.fromEntries(guidance.missing.map((item) => [item.field, ['required']])),
      );
    }
    tx.db
      .prepare(
        `UPDATE cnil_notifications SET status = 'sent', data_json = ?, sent_at = ?, cnil_number = ?, type = ?,
         revision = revision + 1, updated_at = ? WHERE id = ? AND org_id = ?`,
      )
      .run(JSON.stringify(data), input.sentAt, input.cnilNumber ?? null, input.type ?? row.type, tx.nowUtc, id, orgId);
    const after = rowToDto(getRow(deps, orgId, id));
    tx.audit({ entityType: 'cnil_notification', entityId: id, action: 'record_sent', before, after });
    addChronology(tx, row.breach_id, 'automatic', 'cnil_notification.sent', input.cnilNumber ?? '');
    tx.event('cnil_notification.sent', id, { breachId: row.breach_id, sentAt: input.sentAt });
    tx.markChanged();
    return after;
  });
}
