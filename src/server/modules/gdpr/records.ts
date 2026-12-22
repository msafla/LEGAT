import { applyPatch, type Clearable } from '../../../shared/gdpr';
import type {
  ControllerRecordData,
  ProcessorRecordData,
  RecordStatus,
} from '../../../shared/gdpr';
import type { Guidance, Lang } from '../../../shared/core';
import type { IdentityContext } from '../../context';
import { currentRequestContext } from '../../context';
import { withOrgMutation, type MutationDeps } from '../../db/database';
import { newId } from '../../db/ids';
import { AppError } from '../../http/errors';
import { decodeCursor, pageSlice } from '../../core/pagination';
import {
  canValidateController,
  canValidateProcessor,
  controllerGuidance,
  normalizeControllerData,
  normalizeProcessorData,
  processorGuidance,
} from './rules';

export type RecordKind = 'controller' | 'processor';
export type RecordData = ControllerRecordData | ProcessorRecordData;
export type RecordDto = {
  id: string;
  orgId: string;
  revision: number;
  status: RecordStatus;
  version: number;
  data: RecordData;
  validatedData: RecordData | null;
  aiValidated: boolean;
  humanReviewed: boolean;
  reviewDate: string | null;
  createdAt: string;
  updatedAt: string;
  guidance: Guidance;
};

type RecordRow = {
  id: string;
  org_id: string;
  status: RecordStatus;
  version: number;
  current_validated_version: number | null;
  data_json: string;
  validated_data_json: string | null;
  ai_validated: number;
  human_reviewed: number;
  review_date: string | null;
  revision: number;
  created_at: string;
  updated_at: string;
};

const TABLES = {
  controller: { main: 'controller_records', versions: 'controller_record_versions', entity: 'controller_record' },
  processor: { main: 'processor_records', versions: 'processor_record_versions', entity: 'processor_record' },
} as const;

function table(kind: RecordKind) {
  return TABLES[kind];
}

function parseData<T>(value: string): T {
  return JSON.parse(value) as T;
}

function guidanceFor(kind: RecordKind, data: RecordData, lang: Lang): Guidance {
  return kind === 'controller'
    ? controllerGuidance(data as ControllerRecordData, lang)
    : processorGuidance(data as ProcessorRecordData, lang);
}

function normalize(kind: RecordKind, data: RecordData): RecordData {
  return kind === 'controller'
    ? normalizeControllerData(data as ControllerRecordData)
    : normalizeProcessorData(data as ProcessorRecordData);
}

function computedStatus(row: RecordRow, today: string): RecordStatus {
  if (row.status === 'validated' && row.review_date && row.review_date < today) return 'to_review';
  return row.status;
}

export function toRecordDto(
  kind: RecordKind,
  row: RecordRow,
  clock: MutationDeps['clock'],
  lang: Lang = 'fr',
): RecordDto {
  const data = normalize(kind, parseData<RecordData>(row.data_json));
  const validatedData = row.validated_data_json
    ? normalize(kind, parseData<RecordData>(row.validated_data_json))
    : null;
  return {
    id: row.id,
    orgId: row.org_id,
    revision: row.revision,
    status: computedStatus(row, clock.todayParis()),
    version: row.version,
    data,
    validatedData,
    aiValidated: Boolean(row.ai_validated && !row.human_reviewed),
    humanReviewed: Boolean(row.human_reviewed),
    reviewDate: row.review_date,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    guidance: guidanceFor(kind, data, lang),
  };
}

function getRow(deps: MutationDeps, kind: RecordKind, orgId: string, id: string): RecordRow {
  const row = deps.db.db
    .prepare(`SELECT * FROM ${table(kind).main} WHERE id = ? AND org_id = ?`)
    .get(id, orgId) as RecordRow | undefined;
  if (!row) throw new AppError(404, 'not_found', 'Record not found');
  return row;
}

function assertRevision(row: RecordRow, expected: number): void {
  if (row.revision !== expected) {
    throw new AppError(412, 'precondition_failed', 'Record revision does not match If-Match');
  }
}

function addPartyWarnings(deps: MutationDeps, kind: RecordKind, orgId: string, dto: RecordDto, lang: Lang): RecordDto {
  const t = (fr: string, en: string) => (lang === 'fr' ? fr : en);
  if (kind !== 'controller') return dto;
  const data = dto.data as ControllerRecordData;
  const warnings = [...dto.guidance.warnings];
  for (const partyId of data.processorIds ?? []) {
    const party = deps.db.db.prepare('SELECT data_json FROM parties WHERE id = ? AND org_id = ?').get(partyId, orgId) as
      | { data_json: string }
      | undefined;
    if (party) {
      const value = JSON.parse(party.data_json) as { contractReference?: string };
      if (!value.contractReference?.trim()) {
        warnings.push({
          code: 'processor_contract_missing',
          field: 'processorIds',
          message: t('Sous-traitant sans contrat référencé.', 'Processor without a referenced contract.'),
          rule: t('Le contrat de l’article 28.3 doit être documenté.', 'The Article 28.3 contract must be documented.'),
          article: '28.3',
          blocking: false,
        });
      }
    }
  }
  for (const partyId of data.jointControllerIds ?? []) {
    const party = deps.db.db.prepare('SELECT data_json FROM parties WHERE id = ? AND org_id = ?').get(partyId, orgId) as
      | { data_json: string }
      | undefined;
    if (party) {
      const value = JSON.parse(party.data_json) as { agreementReference?: string };
      if (!value.agreementReference?.trim()) {
        warnings.push({
          code: 'joint_controller_agreement_missing',
          field: 'jointControllerIds',
          message: t('Responsables conjoints sans accord référencé.', 'Joint controllers without a referenced agreement.'),
          rule: t('L’accord de l’article 26 doit être documenté.', 'The Article 26 agreement must be documented.'),
          article: '26',
          blocking: false,
        });
      }
    }
  }
  return { ...dto, guidance: { ...dto.guidance, warnings } };
}

/** Every record of a register, for surfaces that must never truncate. */
export function listAllRecords(deps: MutationDeps, kind: RecordKind, orgId: string, lang: Lang = 'fr'): RecordDto[] {
  const rows = deps.db.db
    .prepare(`SELECT * FROM ${table(kind).main} WHERE org_id = ? ORDER BY updated_at DESC, id DESC`)
    .all(orgId) as RecordRow[];
  return rows.map((row) => addPartyWarnings(deps, kind, orgId, toRecordDto(kind, row, deps.clock, lang), lang));
}

export function listRecords(
  deps: MutationDeps,
  kind: RecordKind,
  orgId: string,
  query: { cursor?: string; limit: number; search?: string },
  lang: Lang = 'fr',
): { items: RecordDto[]; nextCursor: string | null } {
  const offset = decodeCursor(query.cursor);
  const search = query.search?.trim() ?? '';
  const rows = deps.db.db
    .prepare(
      `SELECT * FROM ${table(kind).main}
       WHERE org_id = ? AND (? = '' OR json_has_text(data_json, ?))
       ORDER BY updated_at DESC, id DESC LIMIT ? OFFSET ?`,
    )
    .all(orgId, search, search, query.limit + 1, offset) as RecordRow[];
  const page = pageSlice(rows, query.limit, offset);
  return {
    items: page.items.map((row) => addPartyWarnings(deps, kind, orgId, toRecordDto(kind, row, deps.clock, lang), lang)),
    nextCursor: page.nextCursor,
  };
}

export function getRecord(
  deps: MutationDeps,
  kind: RecordKind,
  orgId: string,
  id: string,
  lang: Lang = 'fr',
): RecordDto {
  return addPartyWarnings(deps, kind, orgId, toRecordDto(kind, getRow(deps, kind, orgId, id), deps.clock, lang), lang);
}

export function createRecord(
  deps: MutationDeps,
  kind: RecordKind,
  orgId: string,
  input: RecordData,
  identity: IdentityContext,
  lang: Lang = 'fr',
): RecordDto {
  void identity;
  const data = normalize(kind, input);
  const id = newId(deps.clock);
  return withOrgMutation(deps, orgId, (tx) => {
    tx.db
      .prepare(
        `INSERT INTO ${table(kind).main}
          (id, org_id, status, version, data_json, revision, created_at, updated_at)
         VALUES (?, ?, 'draft', 1, ?, 1, ?, ?)`,
      )
      .run(id, orgId, JSON.stringify(data), tx.nowUtc, tx.nowUtc);
    const dto = toRecordDto(kind, getRow(deps, kind, orgId, id), deps.clock, lang);
    tx.audit({ entityType: table(kind).entity, entityId: id, action: 'create', after: dto });
    tx.event(`${table(kind).entity}.created`, id, { name: (data as { name?: string }).name ?? '' });
    tx.markChanged();
    return addPartyWarnings(deps, kind, orgId, dto, lang);
  });
}

export function updateRecord(
  deps: MutationDeps,
  kind: RecordKind,
  orgId: string,
  id: string,
  input: Clearable<ControllerRecordData> | Clearable<ProcessorRecordData>,
  expectedRevision: number,
  identity: IdentityContext,
  lang: Lang = 'fr',
): RecordDto {
  void identity;
  return withOrgMutation(deps, orgId, (tx) => {
    const row = getRow(deps, kind, orgId, id);
    assertRevision(row, expectedRevision);
    if (row.status === 'closed') throw new AppError(422, 'record_closed', 'A closed record is archived');
    const before = toRecordDto(kind, row, deps.clock, lang);
    const data = normalize(kind, applyPatch(parseData<RecordData>(row.data_json), input as Clearable<RecordData>));
    const nextStatus = row.status === 'validated' ? 'revision' : row.status;
    const nextVersion = row.status === 'validated' ? row.version + 1 : row.version;
    tx.db
      .prepare(
        `UPDATE ${table(kind).main}
         SET data_json = ?, status = ?, version = ?, revision = revision + 1, updated_at = ?
         WHERE id = ? AND org_id = ?`,
      )
      .run(JSON.stringify(data), nextStatus, nextVersion, tx.nowUtc, id, orgId);
    if (kind === 'controller') {
      tx.db
        .prepare('UPDATE dpia_screenings SET confirmed = 0, updated_at = ? WHERE org_id = ? AND record_id = ?')
        .run(tx.nowUtc, orgId, id);
    }
    const after = toRecordDto(kind, getRow(deps, kind, orgId, id), deps.clock, lang);
    tx.audit({ entityType: table(kind).entity, entityId: id, action: 'update', before, after });
    tx.event(`${table(kind).entity}.updated`, id, {});
    tx.markChanged();
    return addPartyWarnings(deps, kind, orgId, after, lang);
  });
}

function oneYearDate(iso: string): string {
  const date = new Date(iso);
  date.setUTCFullYear(date.getUTCFullYear() + 1);
  return date.toISOString().slice(0, 10);
}

export function validateRecord(
  deps: MutationDeps,
  kind: RecordKind,
  orgId: string,
  id: string,
  expectedRevision: number,
  identity: IdentityContext,
  lang: Lang = 'fr',
): RecordDto {
  return withOrgMutation(deps, orgId, (tx) => {
    const row = getRow(deps, kind, orgId, id);
    assertRevision(row, expectedRevision);
    if (row.status === 'closed') throw new AppError(422, 'record_closed', 'A closed record cannot be validated');
    const data = normalize(kind, parseData<RecordData>(row.data_json));
    const valid = kind === 'controller'
      ? canValidateController(data as ControllerRecordData)
      : canValidateProcessor(data as ProcessorRecordData);
    if (!valid) {
      const guidance = guidanceFor(kind, data, lang);
      throw new AppError(422, 'validation_failed', 'Required Article 30 fields are missing',
        Object.fromEntries(guidance.missing.map((item) => [item.field, ['required']])),
      );
    }
    const before = toRecordDto(kind, row, deps.clock, lang);
    const context = currentRequestContext();
    const aiDirect = identity.apiKeyType === 'assistant_ai' && !context?.proposalId;
    const reviewDate = (data as { reviewDate?: string }).reviewDate ?? oneYearDate(tx.nowUtc);
    const versionId = newId(deps.clock);
    tx.db
      .prepare(
        `INSERT INTO ${table(kind).versions}
          (id, org_id, record_id, version, data_json, validated_at, validated_by, ai_validated, revision, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      )
      .run(
        versionId,
        orgId,
        id,
        row.version,
        JSON.stringify(data),
        tx.nowUtc,
        context?.identity.actor ?? identity.actor,
        aiDirect ? 1 : 0,
        tx.nowUtc,
        tx.nowUtc,
      );
    tx.db
      .prepare(
        `UPDATE ${table(kind).main}
         SET status = 'validated', current_validated_version = ?, validated_data_json = ?, review_date = ?,
             ai_validated = ?, human_reviewed = ?, revision = revision + 1, updated_at = ?
         WHERE id = ? AND org_id = ?`,
      )
      .run(
        row.version,
        JSON.stringify(data),
        reviewDate,
        aiDirect ? 1 : 0,
        aiDirect ? 0 : 1,
        tx.nowUtc,
        id,
        orgId,
      );
    const after = toRecordDto(kind, getRow(deps, kind, orgId, id), deps.clock, lang);
    tx.audit({ entityType: table(kind).entity, entityId: id, action: 'validate', before, after });
    tx.event(`${table(kind).entity}.validated`, id, { version: row.version, aiDirect });
    tx.markChanged();
    return addPartyWarnings(deps, kind, orgId, after, lang);
  });
}

export function markRecordReviewed(
  deps: MutationDeps,
  kind: RecordKind,
  orgId: string,
  id: string,
  expectedRevision: number,
  lang: Lang = 'fr',
): RecordDto {
  return withOrgMutation(deps, orgId, (tx) => {
    const row = getRow(deps, kind, orgId, id);
    assertRevision(row, expectedRevision);
    const before = toRecordDto(kind, row, deps.clock, lang);
    tx.db
      .prepare(
        `UPDATE ${table(kind).main}
         SET human_reviewed = 1, revision = revision + 1, updated_at = ? WHERE id = ? AND org_id = ?`,
      )
      .run(tx.nowUtc, id, orgId);
    const after = toRecordDto(kind, getRow(deps, kind, orgId, id), deps.clock, lang);
    tx.audit({ entityType: table(kind).entity, entityId: id, action: 'mark_human_reviewed', before, after });
    tx.markChanged();
    return after;
  });
}

export function closeRecord(
  deps: MutationDeps,
  kind: RecordKind,
  orgId: string,
  id: string,
  expectedRevision: number,
  lang: Lang = 'fr',
): RecordDto {
  return withOrgMutation(deps, orgId, (tx) => {
    const row = getRow(deps, kind, orgId, id);
    assertRevision(row, expectedRevision);
    if (row.status === 'closed') throw new AppError(409, 'record_already_closed', 'The record is already closed');
    if (!row.current_validated_version) {
      throw new AppError(422, 'validation_required', 'Only a validated record can be closed');
    }
    const before = toRecordDto(kind, row, deps.clock, lang);
    const data = normalize(kind, parseData<RecordData>(row.data_json)) as RecordData & { closedAt?: string };
    data.closedAt = deps.clock.todayParis();
    tx.db
      .prepare(
        `UPDATE ${table(kind).main}
         SET status = 'closed', data_json = ?, revision = revision + 1, updated_at = ? WHERE id = ? AND org_id = ?`,
      )
      .run(JSON.stringify(data), tx.nowUtc, id, orgId);
    const after = toRecordDto(kind, getRow(deps, kind, orgId, id), deps.clock, lang);
    tx.audit({ entityType: table(kind).entity, entityId: id, action: 'close', before, after });
    tx.event(`${table(kind).entity}.closed`, id, {});
    tx.markChanged();
    return after;
  });
}

export function listRecordVersions(
  deps: MutationDeps,
  kind: RecordKind,
  orgId: string,
  id: string,
): Array<{ version: number; data: RecordData; validatedAt: string; validatedBy: string; aiValidated: boolean }> {
  getRow(deps, kind, orgId, id);
  const rows = deps.db.db
    .prepare(
      `SELECT version, data_json, validated_at, validated_by, ai_validated
       FROM ${table(kind).versions} WHERE record_id = ? AND org_id = ? ORDER BY version DESC`,
    )
    .all(id, orgId) as Array<{
    version: number;
    data_json: string;
    validated_at: string;
    validated_by: string;
    ai_validated: number;
  }>;
  return rows.map((row) => ({
    version: row.version,
    data: normalize(kind, parseData<RecordData>(row.data_json)),
    validatedAt: row.validated_at,
    validatedBy: row.validated_by,
    aiValidated: Boolean(row.ai_validated),
  }));
}

export function deleteDraftRecord(
  deps: MutationDeps,
  kind: RecordKind,
  orgId: string,
  id: string,
  expectedRevision: number,
): { deleted: true } {
  return withOrgMutation(deps, orgId, (tx) => {
    const row = getRow(deps, kind, orgId, id);
    assertRevision(row, expectedRevision);
    if (row.status !== 'draft' || row.current_validated_version !== null) {
      throw new AppError(422, 'retention_locked', 'Only a never-validated draft can be deleted');
    }
    const before = toRecordDto(kind, row, deps.clock);
    tx.db.prepare(`DELETE FROM ${table(kind).main} WHERE id = ? AND org_id = ?`).run(id, orgId);
    tx.audit({ entityType: table(kind).entity, entityId: id, action: 'delete_draft', before, after: null });
    tx.markChanged();
    return { deleted: true };
  });
}
