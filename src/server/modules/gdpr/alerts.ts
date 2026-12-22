import type {
  ProcessorAlertInput,
  ProcessorAlertPackage,
  ProcessorRecordData,
} from '../../../shared/gdpr';
import { BreachCircumstanceSchema, BreachNatureSchema, ProcessorAlertPackageSchema } from '../../../shared/gdpr';
import type { Lang } from '../../../shared/core';
import { breachCodes, breachLabels } from '../../../shared/breach-labels';
import { withOrgMutation, type MutationDeps, type MutationTx } from '../../db/database';
import { newId } from '../../db/ids';
import { AppError } from '../../http/errors';
import { getOrganisation } from '../../core/organisations';
import { addChronology, createBreach, getBreach } from './breaches';

export type ProcessorAlertDto = {
  id: string;
  orgId: string;
  breachId: string;
  clientId: string;
  language: Lang;
  version: number;
  status: 'draft' | 'ready' | 'sent';
  content: ProcessorAlertInput;
  sentAt: string | null;
  sendMethod: string | null;
  acknowledgementAt: string | null;
  revision: number;
  createdAt: string;
  updatedAt: string;
};

type AlertRow = {
  id: string;
  org_id: string;
  breach_id: string;
  client_id: string;
  language: Lang;
  version: number;
  status: 'draft' | 'ready' | 'sent';
  content_json: string;
  sent_at: string | null;
  send_method: string | null;
  acknowledgement_at: string | null;
  revision: number;
  created_at: string;
  updated_at: string;
};

/** Client name for the chronology: an identifier means nothing to the person reading it. */
function clientName(tx: MutationTx, clientId: string): string {
  const row = tx.db.prepare('SELECT name FROM parties WHERE id = ? AND org_id = ?').get(clientId, tx.orgId) as { name: string } | undefined;
  return row?.name ?? clientId;
}

function toDto(row: AlertRow): ProcessorAlertDto {
  return {
    id: row.id,
    orgId: row.org_id,
    breachId: row.breach_id,
    clientId: row.client_id,
    language: row.language,
    version: row.version,
    status: row.status,
    content: JSON.parse(row.content_json) as ProcessorAlertInput,
    sentAt: row.sent_at,
    sendMethod: row.send_method,
    acknowledgementAt: row.acknowledgement_at,
    revision: row.revision,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function getRow(deps: MutationDeps, orgId: string, id: string): AlertRow {
  const row = deps.db.db.prepare('SELECT * FROM processor_alerts WHERE id = ? AND org_id = ?').get(id, orgId) as
    | AlertRow
    | undefined;
  if (!row) throw new AppError(404, 'not_found', 'Processor alert not found');
  return row;
}

function linkedProcessorRecords(deps: MutationDeps, orgId: string, breachId: string, clientId?: string) {
  const breach = getBreach(deps, orgId, breachId);
  const records = (breach.data.processorRecordIds ?? []).map((id) => {
    const row = deps.db.db
      .prepare('SELECT data_json FROM processor_records WHERE id = ? AND org_id = ?')
      .get(id, orgId) as { data_json: string } | undefined;
    return row ? (JSON.parse(row.data_json) as ProcessorRecordData) : null;
  }).filter((record): record is ProcessorRecordData => Boolean(record));
  return { breach, records: clientId ? records.filter((record) => record.clientId === clientId) : records };
}

export function createProcessorAlert(
  deps: MutationDeps,
  orgId: string,
  breachId: string,
  input: ProcessorAlertInput,
): ProcessorAlertDto {
  const { breach, records } = linkedProcessorRecords(deps, orgId, breachId, input.clientId);
  if (records.length === 0) {
    throw new AppError(422, 'client_not_linked', 'The client is not linked to a processor record in this breach');
  }
  const org = getOrganisation(deps, orgId);
  const partyRow = deps.db.db
    .prepare('SELECT data_json FROM parties WHERE id = ? AND org_id = ?')
    .get(input.clientId, orgId) as { data_json: string } | undefined;
  if (!partyRow) throw new AppError(404, 'not_found', 'Client party not found');
  const party = JSON.parse(partyRow.data_json) as { language?: Lang; name?: string; alertHours?: number | null };
  const allLinked = linkedProcessorRecords(deps, orgId, breachId).records;
  const distinctClients = new Set(allLinked.map((record) => record.clientId).filter(Boolean));
  const clientCount = (breach.data.clientCounts ?? []).find((item) => item.clientId === input.clientId);
  const safeGlobalCount: Partial<typeof breach.data> = distinctClients.size === 1 ? breach.data : {};
  const categories = records.flatMap((record) => record.processingCategories ?? []);
  const contracts = records.map((record) => record.contractReference).filter(Boolean);
  const subprocessorIds = [...new Set(records.flatMap((record) => record.subprocessorIds ?? []))];
  const subprocessors = subprocessorIds.map((id) => {
    const row = deps.db.db.prepare('SELECT name FROM parties WHERE id = ? AND org_id = ?').get(id, orgId) as
      | { name: string }
      | undefined;
    return row?.name;
  }).filter(Boolean);
  const alertLanguage = input.language ?? party.language ?? org.exportLanguage ?? 'fr';
  const defaults: ProcessorAlertInput = {
    clientId: input.clientId,
    language: alertLanguage,
    processorIdentity: org.name,
    followUpContact: org.dpo?.contact || org.breachContact,
    processingAndContract: [...categories, ...contracts].join('\n'),
    awarenessAt: breach.data.awarenessAt,
    description: breach.data.description,
    nature: breachLabels('nature', breach.data.nature, alertLanguage),
    circumstances: breachLabels('circumstance', breach.data.circumstances, alertLanguage),
    dataCategories: categories.join('\n'),
    peopleCategories: '',
    peopleCount: clientCount?.people ?? safeGlobalCount.affectedPeopleCount,
    recordCount: clientCount?.records ?? safeGlobalCount.affectedRecordCount,
    likelyConsequences: breach.data.consequences,
    measuresTaken: breach.data.measuresTaken,
    subprocessors: subprocessors.join('\n'),
    unknownElements: '',
  };
  const content = { ...defaults, ...input, clientId: input.clientId };
  const language = content.language ?? 'fr';
  const id = newId(deps.clock);
  return withOrgMutation(deps, orgId, (tx) => {
    const versionRow = tx.db
      .prepare('SELECT COALESCE(MAX(version), 0) + 1 AS version FROM processor_alerts WHERE org_id = ? AND breach_id = ? AND client_id = ?')
      .get(orgId, breachId, input.clientId) as { version: number };
    const requiredMissing = !content.processorIdentity || !content.awarenessAt || !content.description || !content.measuresTaken;
    tx.db
      .prepare(
        `INSERT INTO processor_alerts
          (id, org_id, breach_id, client_id, language, version, status, content_json, revision, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      )
      .run(
        id,
        orgId,
        breachId,
        input.clientId,
        language,
        versionRow.version,
        requiredMissing ? 'draft' : 'ready',
        JSON.stringify(content),
        tx.nowUtc,
        tx.nowUtc,
      );
    const dto = toDto(getRow(deps, orgId, id));
    tx.audit({ entityType: 'processor_alert', entityId: id, action: 'create', after: dto });
    addChronology(tx, breachId, 'automatic', 'processor_alert.prepared', `${clientName(tx, input.clientId)} · v${versionRow.version}`);
    tx.event('processor_alert.prepared', id, { breachId, clientId: input.clientId, version: versionRow.version });
    tx.markChanged();
    return dto;
  });
}

export function getProcessorAlert(deps: MutationDeps, orgId: string, id: string): ProcessorAlertDto {
  return toDto(getRow(deps, orgId, id));
}

export function listProcessorAlerts(deps: MutationDeps, orgId: string, breachId: string): ProcessorAlertDto[] {
  getBreach(deps, orgId, breachId);
  const rows = deps.db.db
    .prepare('SELECT * FROM processor_alerts WHERE org_id = ? AND breach_id = ? ORDER BY client_id, version')
    .all(orgId, breachId) as AlertRow[];
  return rows.map(toDto);
}

export function processorAlertPackage(deps: MutationDeps, orgId: string, id: string): ProcessorAlertPackage {
  const alert = getProcessorAlert(deps, orgId, id);
  return {
    schema: 'astree.processor-alert/v1',
    id: alert.id,
    orgId: alert.orgId,
    clientId: alert.clientId,
    createdAt: alert.createdAt,
    content: alert.content,
  };
}

export function recordProcessorAlertSent(
  deps: MutationDeps,
  orgId: string,
  id: string,
  input: { sentAt: string; sendMethod?: string; acknowledgementAt?: string },
  expectedRevision: number,
): ProcessorAlertDto {
  return withOrgMutation(deps, orgId, (tx) => {
    const row = getRow(deps, orgId, id);
    if (row.revision !== expectedRevision) throw new AppError(412, 'precondition_failed', 'Alert revision does not match If-Match');
    const before = toDto(row);
    tx.db
      .prepare(
        `UPDATE processor_alerts SET status = 'sent', sent_at = ?, send_method = ?, acknowledgement_at = ?,
         revision = revision + 1, updated_at = ? WHERE id = ? AND org_id = ?`,
      )
      .run(input.sentAt, input.sendMethod ?? null, input.acknowledgementAt ?? null, tx.nowUtc, id, orgId);
    const after = toDto(getRow(deps, orgId, id));
    tx.audit({ entityType: 'processor_alert', entityId: id, action: 'record_sent', before, after });
    addChronology(tx, row.breach_id, 'automatic', 'processor_alert.sent', clientName(tx, row.client_id));
    tx.event('processor_alert.sent', id, { clientId: row.client_id, sentAt: input.sentAt });
    tx.markChanged();
    return after;
  });
}

export function importProcessorAlert(
  deps: MutationDeps,
  targetOrgId: string,
  value: unknown,
  receivedAt?: string,
): { breach: ReturnType<typeof createBreach>; explanation: string } {
  const parsed = ProcessorAlertPackageSchema.safeParse(value);
  if (!parsed.success) throw new AppError(422, 'validation_error', 'Invalid astree.processor-alert/v1 package');
  const pkg = parsed.data;
  const awarenessAt = receivedAt ?? deps.clock.nowUtc();
  const content = pkg.content;
  const breach = createBreach(deps, targetOrgId, {
    awarenessAt,
    importedFromAlert: true,
    sourceAlertId: pkg.id,
    detectionMode: 'processor_alert',
    description: content.description,
    nature: breachCodes('nature', content.nature, BreachNatureSchema.options),
    circumstances: breachCodes('circumstance', content.circumstances, BreachCircumstanceSchema.options),
    affectedPeopleCount: content.peopleCount,
    affectedRecordCount: content.recordCount,
    consequences: content.likelyConsequences,
    measuresTaken: content.measuresTaken,
    controllerRecordIds: [],
    processorRecordIds: [],
    status: 'open',
  });
  return {
    breach,
    explanation:
      'Le responsable est réputé avoir connaissance de la violation lorsque son sous-traitant l’informe. Les 72 h démarrent donc à la réception de cette alerte (date modifiable). / The controller is deemed aware when the processor informs it; the 72-hour period starts at receipt by default.',
  };
}
