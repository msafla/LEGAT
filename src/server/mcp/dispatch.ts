import { z } from 'zod';
import {
  BreachDataSchema,
  BreachPatchSchema,
  BreachEventInputSchema,
  CnilNotificationInputSchema,
  CnilNotificationPatchSchema,
  ControllerRecordDataSchema,
  ControllerRecordPatchSchema,
  DpiaScreeningInputSchema,
  ObligationOverrideInputSchema,
  OrganisationCreateSchema,
  OrganisationUpdateSchema,
  PartyCreateSchema,
  PartyUpdateSchema,
  ProcessorAlertInputSchema,
  ProcessorAlertPackageSchema,
  ProcessorRecordDataSchema,
  ProcessorRecordPatchSchema,
  type ProposalDto,
} from '../../shared/gdpr';
import { IdSchema, IsoDateTimeSchema, PageQuerySchema } from '../../shared/core';
import { InstanceSettingsInputSchema } from '../../shared/schemas';
import type { IdentityContext } from '../context';
import type { Runtime } from '../runtime';
import { runWithRequestContext } from '../context';
import { getInstanceRevision, getOrgRevision } from '../db/database';
import { AppError, parseInput } from '../http/errors';
import { hasScope, MCP_FORBIDDEN_SCOPES } from '../core/authz';
import { getApiKeyRow, keyApprovalDetails } from '../core/api-keys';
import { createProposal, getProposal, isInstanceLevelOperation, listProposals } from '../core/proposals';
import { additionalScopes, OPERATIONS, operationScope, type OperationDefinition } from '../openapi/catalog';
import { createParty, getParty, listParties, updateParty } from '../modules/gdpr/parties';
import {
  closeRecord,
  createRecord,
  deleteDraftRecord,
  getRecord,
  listRecords,
  listRecordVersions,
  markRecordReviewed,
  updateRecord,
  validateRecord,
} from '../modules/gdpr/records';
import { getDpia, saveDpia } from '../modules/gdpr/dpia';
import { clearObligationOverride, getObligations, overrideObligation } from '../modules/gdpr/obligations';
import {
  addBreachEvent,
  closeBreach,
  createBreach,
  getBreach,
  listBreachEvents,
  listBreaches,
  reopenBreach,
  updateBreach,
} from '../modules/gdpr/breaches';
import {
  createNotification,
  getNotification,
  listNotifications,
  recordNotificationSent,
  updateNotification,
} from '../modules/gdpr/notifications';
import {
  createProcessorAlert,
  getProcessorAlert,
  importProcessorAlert,
  listProcessorAlerts,
  processorAlertPackage,
  recordProcessorAlertSent,
} from '../modules/gdpr/alerts';
import {
  createOrganisation,
  getInstanceSettings,
  getOrganisation,
  listOrganisations,
  updateInstanceSettings,
  updateOrganisation,
} from '../core/organisations';
import { listMembers } from '../core/members';
import { getDashboard } from '../core/dashboard';
import { contentVersion, listDefinitions } from '../core/content';
import { listEvents, listAuditEvents, searchAll } from '../core/activity';
import { listErasures, retentionCandidates } from '../core/retention';
import { applyCnilPreview, previewCnilCsv } from '../imports/cnil';
import { applyOrganisationImport, parseOrganisationTransfer, previewOrganisationImport } from '../imports/organisation';
import { pasteAiResponse, prepareAiPrompt } from '../imports/ai';
import { allRecords, buildTemplatePdf, organisationExport, recordsCsv, recordsXlsx, reportContext } from '../reports/exporters';
import {
  breachFicheTemplate,
  cnilNotificationTemplate,
  controllerRecordFicheTemplate,
  controllerRegisterTemplate,
  erasurePvTemplate,
  obligationsReportTemplate,
  processorAlertPacketTemplate,
  processorRecordFicheTemplate,
  processorRegisterTemplate,
  type ReportTemplate,
} from '../reports/templates';
import { createBackup, getBackup, listBackups } from '../core/backups';

const OrgArgs = z.object({ orgId: IdSchema }).strict();
const PageArgs = PageQuerySchema.extend({ orgId: IdSchema }).strict();
const IdArgs = z.object({ orgId: IdSchema, id: IdSchema }).strict();
const RevisionArgs = IdArgs.extend({ expectedRevision: z.number().int().min(0) }).strict();
const DataArgs = z.object({
  orgId: IdSchema,
  id: IdSchema.optional(),
  data: z.unknown(),
  expectedRevision: z.number().int().min(0).optional(),
}).strict();

function operation(id: string): OperationDefinition {
  const value = OPERATIONS.find((item) => item.id === id);
  if (!value) throw new AppError(404, 'operation_not_found', 'MCP operation not found');
  if (!value.mcp || !value.api) throw new AppError(404, 'operation_not_found', 'MCP operation not found');
  return value;
}

function orgId(args: unknown): string {
  return parseInput(OrgArgs, args).orgId;
}

function assertOperationScope(identity: IdentityContext, definition: OperationDefinition, args: unknown): string | undefined {
  const scope = operationScope(definition, args);
  if (MCP_FORBIDDEN_SCOPES.has(definition.scope) || MCP_FORBIDDEN_SCOPES.has(scope)) {
    throw new AppError(403, 'mcp_operation_forbidden', 'This operation is forbidden for MCP');
  }
  const org = (args as { orgId?: string } | null)?.orgId;
  if (org && !hasScope(identity, scope, org)) {
    throw new AppError(403, 'insufficient_scope', `Scope ${scope} is required`);
  }
  if (!org && !hasScope(identity, scope)) {
    throw new AppError(403, 'insufficient_scope', `Scope ${scope} is required`);
  }
  for (const extra of additionalScopes(definition.id, args)) {
    if (!hasScope(identity, extra, org)) throw new AppError(403, 'insufficient_scope', `Scope ${extra} is required`);
  }
  return org;
}

function parseData<T>(schema: z.ZodType<T>, args: unknown): { orgId: string; id?: string; data: T; expectedRevision?: number } {
  const value = parseInput(DataArgs, args);
  return { ...value, data: parseInput(schema, value.data) };
}

/** Synchronous domain execution shared by direct MCP and approved proposals. */
export function executeOperation(
  deps: Runtime,
  identity: IdentityContext,
  operationId: string,
  args: unknown,
  language: 'fr' | 'en' = 'fr',
): unknown {
  const definition = operation(operationId);
  assertOperationScope(identity, definition, args);
  switch (operationId) {
    case 'instance.get':
      parseInput(z.object({}).strict(), args ?? {});
      return getInstanceSettings(deps);
    case 'instance.update': {
      const value = parseInput(
        z
          .object({
            data: InstanceSettingsInputSchema,
            expectedRevision: z.number().int().min(0).optional(),
          })
          .strict(),
        args,
      );
      if (value.expectedRevision === undefined) {
        throw new AppError(428, 'precondition_required', 'expectedRevision is required');
      }
      return updateInstanceSettings(deps, value.data, value.expectedRevision);
    }
    case 'organisations.create': {
      const value = parseInput(z.object({ data: OrganisationCreateSchema }).strict(), args);
      return createOrganisation(deps, value.data);
    }
    case 'organisations.list':
      return { items: listOrganisations(deps, identity) };
    case 'organisations.get':
      return getOrganisation(deps, orgId(args), identity);
    case 'organisations.update': {
      const value = parseData(OrganisationUpdateSchema, args);
      if (value.expectedRevision === undefined) {
        throw new AppError(428, 'precondition_required', 'expectedRevision is required');
      }
      return updateOrganisation(deps, value.orgId, value.data, value.expectedRevision);
    }
    case 'members.list':
      return { items: listMembers(deps, orgId(args), identity) };
    case 'parties.list':
      return listParties(deps, orgId(args), parseInput(PageArgs, args));
    case 'parties.create': {
      const value = parseData(PartyCreateSchema, args);
      return createParty(deps, value.orgId, value.data);
    }
    case 'parties.get': {
      const value = parseInput(IdArgs, args);
      return getParty(deps, value.orgId, value.id);
    }
    case 'parties.update': {
      const value = parseData(PartyUpdateSchema, args);
      if (!value.id || value.expectedRevision === undefined) throw new AppError(428, 'precondition_required', 'id and expectedRevision are required');
      return updateParty(deps, value.orgId, value.id, value.data, value.expectedRevision);
    }
    case 'controllerRecords.list':
      return listRecords(deps, 'controller', orgId(args), parseInput(PageArgs, args), language);
    case 'processorRecords.list':
      return listRecords(deps, 'processor', orgId(args), parseInput(PageArgs, args), language);
    case 'controllerRecords.create': {
      const value = parseData(ControllerRecordDataSchema, args);
      return createRecord(deps, 'controller', value.orgId, value.data, identity, language);
    }
    case 'processorRecords.create': {
      const value = parseData(ProcessorRecordDataSchema, args);
      return createRecord(deps, 'processor', value.orgId, value.data, identity, language);
    }
    case 'controllerRecords.get':
    case 'processorRecords.get': {
      const value = parseInput(IdArgs, args);
      return getRecord(deps, operationId.startsWith('controller') ? 'controller' : 'processor', value.orgId, value.id, language);
    }
    case 'controllerRecords.update':
    case 'processorRecords.update': {
      const kind = operationId.startsWith('controller') ? 'controller' : 'processor';
      const value = kind === 'controller' ? parseData(ControllerRecordPatchSchema, args) : parseData(ProcessorRecordPatchSchema, args);
      if (!value.id || value.expectedRevision === undefined) throw new AppError(428, 'precondition_required', 'id and expectedRevision are required');
      return updateRecord(deps, kind, value.orgId, value.id, value.data, value.expectedRevision, identity, language);
    }
    case 'controllerRecords.deleteDraft':
    case 'processorRecords.deleteDraft': {
      const value = parseInput(RevisionArgs, args);
      return deleteDraftRecord(deps, operationId.startsWith('controller') ? 'controller' : 'processor', value.orgId, value.id, value.expectedRevision);
    }
    case 'controllerRecords.validate':
    case 'processorRecords.validate': {
      const value = parseInput(RevisionArgs, args);
      return validateRecord(deps, operationId.startsWith('controller') ? 'controller' : 'processor', value.orgId, value.id, value.expectedRevision, identity, language);
    }
    case 'controllerRecords.close':
    case 'processorRecords.close': {
      const value = parseInput(RevisionArgs, args);
      return closeRecord(deps, operationId.startsWith('controller') ? 'controller' : 'processor', value.orgId, value.id, value.expectedRevision, language);
    }
    case 'controllerRecords.review':
    case 'processorRecords.review': {
      const value = parseInput(RevisionArgs, args);
      return markRecordReviewed(deps, operationId.startsWith('controller') ? 'controller' : 'processor', value.orgId, value.id, value.expectedRevision, language);
    }
    case 'controllerRecords.guidance':
    case 'processorRecords.guidance': {
      const value = parseInput(IdArgs, args);
      return getRecord(deps, operationId.startsWith('controller') ? 'controller' : 'processor', value.orgId, value.id, language).guidance;
    }
    case 'controllerRecords.versions':
    case 'processorRecords.versions': {
      const value = parseInput(IdArgs, args);
      return { items: listRecordVersions(deps, operationId.startsWith('controller') ? 'controller' : 'processor', value.orgId, value.id) };
    }
    case 'dpia.get': {
      const value = parseInput(IdArgs, args);
      return getDpia(deps, value.orgId, value.id, language);
    }
    case 'dpia.put': {
      const value = parseData(DpiaScreeningInputSchema, args);
      if (!value.id) throw new AppError(422, 'validation_error', 'id is required');
      return saveDpia(deps, value.orgId, value.id, value.data, value.expectedRevision, language);
    }
    case 'obligations.list':
      return { items: getObligations(deps, orgId(args), language) };
    case 'obligations.override': {
      const value = parseInput(IdArgs.extend({ justification: z.string().min(1).max(4000), expectedRevision: z.number().int().optional() }).strict(), args);
      const input = parseInput(ObligationOverrideInputSchema, { obligation: value.id, justification: value.justification });
      return overrideObligation(deps, value.orgId, value.id, input.justification, identity.actor, value.expectedRevision, language);
    }
    case 'obligations.clearOverride': {
      const value = parseInput(RevisionArgs, args);
      return clearObligationOverride(deps, value.orgId, value.id, value.expectedRevision, language);
    }
    case 'breaches.list':
      return listBreaches(deps, orgId(args), parseInput(PageArgs, args), language);
    case 'breaches.create': {
      const value = parseData(BreachDataSchema, args);
      return createBreach(deps, value.orgId, value.data, language);
    }
    case 'breaches.get': {
      const value = parseInput(IdArgs, args);
      return getBreach(deps, value.orgId, value.id, language);
    }
    case 'breaches.update': {
      const value = parseData(BreachPatchSchema, args);
      if (!value.id || value.expectedRevision === undefined) throw new AppError(428, 'precondition_required', 'id and expectedRevision are required');
      return updateBreach(deps, value.orgId, value.id, value.data, value.expectedRevision, language);
    }
    case 'breaches.guidance': {
      const value = parseInput(IdArgs, args);
      return getBreach(deps, value.orgId, value.id, language).guidance;
    }
    case 'breaches.events': {
      const value = parseInput(IdArgs, args);
      return { items: listBreachEvents(deps, value.orgId, value.id) };
    }
    case 'breaches.addEvent': {
      const value = parseData(BreachEventInputSchema, args);
      if (!value.id || value.expectedRevision === undefined) throw new AppError(428, 'precondition_required', 'id and expectedRevision are required');
      return addBreachEvent(deps, value.orgId, value.id, value.data, value.expectedRevision, language);
    }
    case 'breaches.close':
    case 'breaches.reopen': {
      const value = parseInput(RevisionArgs.extend({ reason: z.string().min(1).max(4000) }).strict(), args);
      return operationId === 'breaches.close'
        ? closeBreach(deps, value.orgId, value.id, value.reason, value.expectedRevision, language)
        : reopenBreach(deps, value.orgId, value.id, value.reason, value.expectedRevision, language);
    }
    case 'notifications.list': {
      const value = parseInput(IdArgs, args);
      return { items: listNotifications(deps, value.orgId, value.id) };
    }
    case 'notifications.create': {
      const value = parseData(CnilNotificationInputSchema, args);
      if (!value.id) throw new AppError(422, 'validation_error', 'breach id is required');
      return createNotification(deps, value.orgId, value.id, value.data);
    }
    case 'notifications.get': {
      const value = parseInput(z.object({ orgId: IdSchema, notificationId: IdSchema }).strict(), args);
      return getNotification(deps, value.orgId, value.notificationId);
    }
    case 'notifications.update': {
      const value = parseInput(z.object({ orgId: IdSchema, notificationId: IdSchema, data: CnilNotificationPatchSchema, expectedRevision: z.number().int() }).strict(), args);
      return updateNotification(deps, value.orgId, value.notificationId, value.data, value.expectedRevision);
    }
    case 'notifications.send': {
      const value = parseInput(z.object({ orgId: IdSchema, notificationId: IdSchema, sentAt: IsoDateTimeSchema, cnilNumber: z.string().trim().max(80).optional(), type: z.enum(['initial', 'complementary', 'complete']).optional(), expectedRevision: z.number().int() }).strict(), args);
      return recordNotificationSent(deps, value.orgId, value.notificationId, value, value.expectedRevision);
    }
    case 'alerts.list': {
      const value = parseInput(IdArgs, args);
      return { items: listProcessorAlerts(deps, value.orgId, value.id) };
    }
    case 'alerts.create': {
      const value = parseData(ProcessorAlertInputSchema, args);
      if (!value.id) throw new AppError(422, 'validation_error', 'breach id is required');
      return createProcessorAlert(deps, value.orgId, value.id, value.data);
    }
    case 'alerts.get': {
      const value = parseInput(z.object({ orgId: IdSchema, alertId: IdSchema }).strict(), args);
      return getProcessorAlert(deps, value.orgId, value.alertId);
    }
    case 'alerts.package': {
      const value = parseInput(z.object({ orgId: IdSchema, alertId: IdSchema }).strict(), args);
      return processorAlertPackage(deps, value.orgId, value.alertId);
    }
    case 'alerts.send': {
      const value = parseInput(z.object({ orgId: IdSchema, alertId: IdSchema, sentAt: IsoDateTimeSchema, sendMethod: z.string().trim().max(160).optional(), acknowledgementAt: IsoDateTimeSchema.optional(), expectedRevision: z.number().int() }).strict(), args);
      return recordProcessorAlertSent(deps, value.orgId, value.alertId, value, value.expectedRevision);
    }
    case 'imports.processorAlert': {
      const value = parseInput(z.object({ orgId: IdSchema, package: ProcessorAlertPackageSchema, receivedAt: IsoDateTimeSchema.optional() }).strict(), args);
      return importProcessorAlert(deps, value.orgId, value.package, value.receivedAt);
    }
    case 'imports.organisation': {
      const value = parseInput(z.object({ orgId: IdSchema, content: z.string().min(2).max(8_000_000), mode: z.enum(['preview', 'apply']).default('preview'), expectedRevision: z.number().int().optional() }).strict(), args);
      const document = parseOrganisationTransfer(value.content);
      const preview = previewOrganisationImport(deps, value.orgId, document);
      if (value.mode === 'preview') return preview;
      if (!preview.ok) throw new AppError(422, 'import_has_errors', 'The import report contains blocking errors');
      if (value.expectedRevision === undefined) throw new AppError(428, 'precondition_required', 'expectedRevision is required');
      return applyOrganisationImport(deps, value.orgId, document, preview, identity, value.expectedRevision, language);
    }
    case 'imports.controllerRecords': {
      const value = parseInput(z.object({ orgId: IdSchema, content: z.string().min(1), mode: z.enum(['preview', 'apply']).default('preview') }).strict(), args);
      const preview = previewCnilCsv(value.content);
      return value.mode === 'apply' ? applyCnilPreview(deps, value.orgId, preview, identity) : preview;
    }
    case 'ai.prepare': {
      const value = parseInput(z.object({ orgId: IdSchema, targetType: z.enum(['controller_record', 'processor_record', 'breach']), targetId: IdSchema }).strict(), args);
      return prepareAiPrompt(deps, value.orgId, value.targetType, value.targetId, language);
    }
    case 'ai.paste': {
      const value = parseInput(z.object({ orgId: IdSchema, targetType: z.enum(['controller_record', 'processor_record', 'breach']), targetId: IdSchema.optional(), json: z.string().min(2).max(1_000_000), expectedRevision: z.number().int().optional() }).strict(), args);
      return pasteAiResponse(deps, value.orgId, value, identity, value.expectedRevision, language);
    }
    case 'dashboard.get': {
      const value = parseInput(z.object({ orgId: IdSchema.optional() }).strict(), args);
      return getDashboard(deps, identity, value.orgId, language);
    }
    case 'search.get': {
      const value = parseInput(z.object({ orgId: IdSchema.optional(), q: z.string().min(1).max(200), limit: z.number().int().min(1).max(100).default(50) }).strict(), args);
      return { items: searchAll(deps, identity, value.orgId, value.q, value.limit) };
    }
    case 'definitions.list': {
      const value = parseInput(z.object({ lang: z.enum(['fr', 'en']).default('fr'), search: z.string().default('') }).strict(), args);
      return { items: listDefinitions(value.lang, value.search) };
    }
    case 'definitions.get': {
      const value = parseInput(z.object({ id: z.string(), lang: z.enum(['fr', 'en']).default('fr') }).strict(), args);
      return listDefinitions(value.lang).find((item) => item.id === value.id) ?? (() => { throw new AppError(404, 'not_found', 'Definition not found'); })();
    }
    case 'proposals.list': {
      const value = parseInput(z.object({ orgId: IdSchema.optional() }).strict(), args);
      return { items: listProposals(deps, identity, value.orgId) };
    }
    case 'proposals.get': {
      const value = parseInput(z.object({ id: IdSchema }).strict(), args);
      return getProposal(deps, value.id, identity);
    }
    case 'events.list': {
      const value = parseInput(z.object({ orgId: IdSchema.optional(), since: z.string().optional(), limit: z.number().int().min(1).max(100).default(50) }).strict(), args);
      return listEvents(deps, identity, value);
    }
    case 'audit.list': {
      const value = parseInput(PageArgs, args);
      return listAuditEvents(deps, identity, value.orgId, value);
    }
    case 'retention.candidates':
      return { items: retentionCandidates(deps, orgId(args)), automatic: false };
    case 'backups.create':
      parseInput(z.object({}).strict(), args ?? {});
      return createBackup(deps, 'manual');
    default:
      throw new AppError(404, 'operation_not_found', `Unsupported MCP operation ${operationId}`);
  }
}

const ExportFormat = z.enum(['pdf', 'csv', 'json', 'xlsx']).optional();
const ExportLanguage = z.enum(['fr', 'en']).optional();

function binaryResult(format: 'pdf' | 'xlsx', filename: string, bytes: Uint8Array) {
  return { format, filename, contentBase64: Buffer.from(bytes).toString('base64') };
}

async function pdfResult(
  deps: Runtime,
  orgId: string,
  template: ReportTemplate,
  sourceData: unknown,
  filename: string,
) {
  return binaryResult('pdf', filename, await buildTemplatePdf(deps, orgId, template, sourceData));
}

/** Async exports stay out of the synchronous proposal transaction. They are read-only operations. */
async function executeAsyncOperation(
  deps: Runtime,
  identity: IdentityContext,
  operationId: string,
  args: unknown,
  language: 'fr' | 'en' = 'fr',
): Promise<unknown> {
  const definition = operation(operationId);
  const selectedLanguage = language;
  switch (operationId) {
    case 'content.version':
      assertOperationScope(identity, definition, args);
      return { version: contentVersion() };
    case 'backups.list': {
      assertOperationScope(identity, definition, args);
      const value = parseInput(z.object({ cursor: z.string().optional(), limit: z.number().int().min(1).max(100).default(50) }).strict(), args ?? {});
      const all = listBackups(deps);
      const start = value.cursor ? Number.parseInt(value.cursor, 10) : 0;
      if (!Number.isInteger(start) || start < 0) throw new AppError(422, 'invalid_cursor', 'Invalid cursor');
      const items = all.slice(start, start + value.limit);
      return { items, nextCursor: start + items.length < all.length ? String(start + items.length) : null, total: all.length };
    }
    case 'backups.get': {
      assertOperationScope(identity, definition, args);
      const value = parseInput(z.object({ backupId: IdSchema }).strict(), args);
      return getBackup(deps, value.backupId);
    }
    case 'backups.create': {
      assertOperationScope(identity, definition, args);
      parseInput(z.object({}).strict(), args ?? {});
      return createBackup(deps, 'manual');
    }
    case 'organisations.export': {
      assertOperationScope(identity, definition, args);
      const value = parseInput(z.object({ orgId: IdSchema, language: ExportLanguage }).strict(), args);
      return organisationExport(deps, value.orgId, value.language ?? selectedLanguage);
    }
    case 'records.export': {
      assertOperationScope(identity, definition, args);
      const value = parseInput(z.object({ orgId: IdSchema, kind: z.enum(['controller-records', 'processor-records']), format: ExportFormat, language: ExportLanguage }).strict(), args);
      const kind = value.kind === 'controller-records' ? 'controller' : 'processor';
      const format = value.format ?? 'pdf';
      const lang = value.language ?? selectedLanguage;
      if (format === 'json') return { items: allRecords(deps, kind, value.orgId, lang), nextCursor: null };
      if (format === 'csv') return { format, filename: `${value.kind}.csv`, content: recordsCsv(deps, value.orgId, kind, lang) };
      if (format === 'xlsx') return binaryResult('xlsx', `${value.kind}.xlsx`, await recordsXlsx(deps, value.orgId, kind, lang));
      const records = allRecords(deps, kind, value.orgId, lang);
      const context = reportContext(deps, value.orgId);
      const template =
        kind === 'controller'
          ? controllerRegisterTemplate(records, lang, context)
          : processorRegisterTemplate(records, lang, context);
      return pdfResult(deps, value.orgId, template, records, `${value.kind}.pdf`);
    }
    case 'controllerRecords.export':
    case 'processorRecords.export': {
      assertOperationScope(identity, definition, args);
      const value = parseInput(z.object({ orgId: IdSchema, id: IdSchema, format: ExportFormat, language: ExportLanguage }).strict(), args);
      const kind = operationId === 'controllerRecords.export' ? 'controller' : 'processor';
      const format = value.format ?? 'pdf';
      const lang = value.language ?? selectedLanguage;
      const record = getRecord(deps, kind, value.orgId, value.id, lang);
      if (format === 'json') return record;
      if (format !== 'pdf') throw new AppError(422, 'unsupported_export_format', 'A single record supports PDF or JSON export');
      const template =
        kind === 'controller'
          ? controllerRecordFicheTemplate(record, lang, reportContext(deps, value.orgId))
          : processorRecordFicheTemplate(record, lang, reportContext(deps, value.orgId));
      const prefix = kind === 'controller' ? 'controller-records' : 'processor-records';
      return pdfResult(deps, value.orgId, template, record, `${prefix}-${value.id}.pdf`);
    }
    case 'obligations.export': {
      assertOperationScope(identity, definition, args);
      const value = parseInput(z.object({ orgId: IdSchema, format: ExportFormat, language: ExportLanguage }).strict(), args);
      const lang = value.language ?? selectedLanguage;
      const obligations = getObligations(deps, value.orgId, lang);
      if ((value.format ?? 'pdf') === 'json') return { items: obligations };
      return pdfResult(
        deps,
        value.orgId,
        obligationsReportTemplate(obligations, lang),
        obligations,
        'obligations.pdf',
      );
    }
    case 'breaches.export': {
      assertOperationScope(identity, definition, args);
      const value = parseInput(z.object({ orgId: IdSchema, id: IdSchema, format: ExportFormat, language: ExportLanguage }).strict(), args);
      const lang = value.language ?? selectedLanguage;
      const breach = getBreach(deps, value.orgId, value.id, lang);
      if ((value.format ?? 'pdf') === 'json') return breach;
      return pdfResult(deps, value.orgId, breachFicheTemplate(breach, lang), breach, `breach-${value.id}.pdf`);
    }
    case 'notifications.export': {
      assertOperationScope(identity, definition, args);
      const value = parseInput(z.object({ orgId: IdSchema, notificationId: IdSchema }).strict(), args);
      const notification = getNotification(deps, value.orgId, value.notificationId);
      return pdfResult(
        deps,
        value.orgId,
        cnilNotificationTemplate(notification),
        notification,
        `cnil-${value.notificationId}.pdf`,
      );
    }
    case 'alerts.export': {
      assertOperationScope(identity, definition, args);
      const value = parseInput(z.object({ orgId: IdSchema, alertId: IdSchema, format: ExportFormat }).strict(), args);
      const alert = getProcessorAlert(deps, value.orgId, value.alertId);
      if ((value.format ?? 'pdf') === 'json') return processorAlertPackage(deps, value.orgId, value.alertId);
      return pdfResult(
        deps,
        value.orgId,
        processorAlertPacketTemplate(alert, reportContext(deps, value.orgId)),
        alert,
        `processor-alert-${value.alertId}.pdf`,
      );
    }
    case 'retention.erasures': {
      assertOperationScope(identity, definition, args);
      const value = parseInput(z.object({ orgId: IdSchema }).strict(), args);
      return { items: listErasures(deps, value.orgId) };
    }
    case 'retention.erasureExport': {
      assertOperationScope(identity, definition, args);
      const value = parseInput(z.object({ orgId: IdSchema, erasureId: IdSchema, language: ExportLanguage }).strict(), args);
      const erasure = listErasures(deps, value.orgId).find((item) => item.id === value.erasureId);
      if (!erasure) throw new AppError(404, 'not_found', 'Erasure report not found');
      return pdfResult(
        deps,
        value.orgId,
        erasurePvTemplate(erasure, value.language ?? selectedLanguage),
        erasure,
        `erasure-${value.erasureId}.pdf`,
      );
    }
    default:
      return executeOperation(deps, identity, operationId, args, selectedLanguage);
  }
}

export type McpDispatchResult =
  | { kind: 'result'; result: unknown }
  | { kind: 'proposal'; proposal: ProposalDto };

class DryRunRollback extends Error {}

/**
 * Runs the write in a transaction that is always rolled back. The person who
 * approves then only sees proposals that can apply, with the warnings of the
 * resulting state, and the assistant gets validation errors immediately.
 * A backup writes a file, so it cannot be rolled back: it is not rehearsed.
 */
function rehearse(
  deps: Runtime,
  identity: IdentityContext,
  operationId: string,
  args: unknown,
  language: 'fr' | 'en',
): unknown {
  if (operationId === 'backups.create') return null;
  let result: unknown = null;
  try {
    deps.db.db.transaction(() => {
      result = executeOperation(deps, identity, operationId, args, language);
      throw new DryRunRollback();
    })();
  } catch (error) {
    if (!(error instanceof DryRunRollback)) throw error;
  }
  return result;
}

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

/** The entity a write targets, or null when it creates one or the key cannot read it. */
function currentTarget(
  deps: Runtime,
  identity: IdentityContext,
  operationId: string,
  args: unknown,
  language: 'fr' | 'en',
): Record<string, unknown> | null {
  const [domain, action] = operationId.split('.');
  if (action === 'create' || action === 'addEvent') return null;
  const reader = `${domain}.get`;
  if (!OPERATIONS.some((item) => item.id === reader && item.mcp)) return null;
  const { orgId: org, id, notificationId, alertId } = asRecord(args);
  const target = Object.fromEntries(
    Object.entries({ orgId: org, id, notificationId, alertId }).filter(([, value]) => value !== undefined),
  );
  try {
    return asRecord(executeOperation(deps, identity, reader, target, language));
  } catch (error) {
    // The proposal goes back to the assistant: never use it to reveal data
    // that the key is not allowed to read.
    if (error instanceof AppError && (error.statusCode === 403 || error.statusCode === 404)) return null;
    throw error;
  }
}

function nameOf(value: Record<string, unknown>): string | null {
  const source = { ...value, ...asRecord(value.data) };
  const name = source.name ?? source.description ?? source.label;
  return typeof name === 'string' && name ? name.slice(0, 160) : null;
}

function proposalReview(
  deps: Runtime,
  identity: IdentityContext,
  operationId: string,
  args: unknown,
  language: 'fr' | 'en',
): { diff: Record<string, unknown>; warnings: string[] } {
  const current = currentTarget(deps, identity, operationId, args, language);
  const after = asRecord(rehearse(deps, identity, operationId, args, language));
  const requested = asRecord(asRecord(args).data);
  const flat = current ? { ...current, ...asRecord(current.data) } : null;
  const fields = Object.keys(requested);
  const before = flat
    ? Object.fromEntries(
        (fields.length > 0 ? fields : ['status']).map((field) => [field, flat[field] ?? null]),
      )
    : null;
  // Warnings describe the whole entity: a key that cannot read it gets none.
  const domain = operationId.split('.')[0];
  const reader = OPERATIONS.find((item) => item.id === `${domain}.get` && item.mcp);
  const readable = !reader || hasScope(identity, reader.scope, asRecord(args).orgId as string | undefined);
  const guidance = readable ? asRecord(after.guidance) : {};
  const list = (value: unknown) => (Array.isArray(value) ? value.map(asRecord) : []);
  const missingLabel = language === 'fr' ? 'Champ manquant' : 'Missing field';
  const warnings = [
    ...list(guidance.missing).map((item) => `${missingLabel}${language === 'fr' ? ' ' : ''}: ${String(item.label)} (art. ${String(item.article)})`),
    ...list(guidance.warnings).map((item) => String(item.message)),
  ];
  const diff = { target: (current ? nameOf(current) : null) ?? nameOf(requested), before, requested: args };
  // The stored diff is capped at 64 KiB: the request itself always wins.
  const fits = Buffer.byteLength(JSON.stringify(diff)) < 60 * 1024;
  return { diff: fits ? diff : { ...diff, before: null, beforeOmitted: true }, warnings: [...new Set(warnings)].slice(0, 30) };
}

export async function dispatchMcp(
  deps: Runtime,
  identity: IdentityContext,
  operationId: string,
  args: unknown,
  options: { clientName?: string; supportsElicitation?: boolean; language?: 'fr' | 'en' } = {},
): Promise<McpDispatchResult> {
  const keyId = identity.apiKeyId;
  if (identity.apiKeyType !== 'assistant_ai' || !keyId) {
    throw new AppError(403, 'mcp_key_required', 'MCP requires an Assistant IA key');
  }
  const definition = operation(operationId);
  assertOperationScope(identity, definition, args);
  const readOnly = definition.method === 'get' || operationId === 'ai.prepare' ||
    ((operationId === 'imports.controllerRecords' || operationId === 'imports.organisation') && (args as { mode?: string })?.mode !== 'apply');
  const clientIdentity: IdentityContext = { ...identity, kind: 'mcp', mcpClient: options.clientName ?? 'unknown' };
  if (readOnly) {
    return {
      kind: 'result',
      result: await runWithRequestContext({ source: 'mcp', identity: clientIdentity, operationId }, () =>
        executeAsyncOperation(deps, clientIdentity, operationId, args, options.language ?? 'fr'),
      ),
    };
  }
  const keyRow = getApiKeyRow(deps, keyId);
  const approval = keyApprovalDetails(keyRow, definition.scope);
  if (approval.mode === 'direct') {
    return {
      kind: 'result',
      result: await runWithRequestContext({ source: 'mcp', identity: clientIdentity, operationId }, () =>
        executeAsyncOperation(deps, clientIdentity, operationId, args, options.language ?? 'fr'),
      ),
    };
  }
  const orgId: string | null | undefined = (args as { orgId?: string }).orgId ??
    (isInstanceLevelOperation(operationId) ? null : undefined);
  if (orgId === undefined) throw new AppError(422, 'validation_error', 'orgId is required for a write proposal');
  const beforeRevision = orgId === null ? getInstanceRevision(deps.db.db) : getOrgRevision(deps.db.db, orgId);
  const proposal = runWithRequestContext({ source: 'mcp', identity: clientIdentity, operationId }, () => {
    const review = proposalReview(deps, clientIdentity, operationId, args, options.language ?? 'fr');
    return createProposal(deps, {
      orgId,
      keyId,
      clientName: clientIdentity.mcpClient,
      scope: definition.scope,
      operation: operationId,
      summary: definition.summary,
      diff: { beforeRevision, ...review.diff },
      warnings: review.warnings,
      payload: args,
      location: approval.location === 'astree_only' || !options.supportsElicitation ? 'astree' : 'assistant',
    });
  });
  return { kind: 'proposal', proposal };
}
