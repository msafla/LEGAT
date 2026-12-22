import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { ExportQuerySchema } from '../../shared/schemas';
import type { Runtime } from '../runtime';
import { AppError } from '../http/errors';
import { assertScope } from '../core/authz';
import { getBreach } from '../modules/gdpr/breaches';
import { getNotification } from '../modules/gdpr/notifications';
import { getProcessorAlert, processorAlertPackage } from '../modules/gdpr/alerts';
import { getObligations } from '../modules/gdpr/obligations';
import { getRecord } from '../modules/gdpr/records';
import { listErasures } from '../core/retention';
import { additionalScopes } from '../openapi/catalog';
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
import { lang, OrgIdParamsSchema, OrgParamsSchema, params, query } from './helpers';

const ExportKindParams = z.object({ orgId: z.string(), kind: z.enum(['controller-records', 'processor-records']) }).strict();
const NotificationParams = z.object({ orgId: z.string(), notificationId: z.string() }).strict();
const AlertParams = z.object({ orgId: z.string(), alertId: z.string() }).strict();

function pdf(reply: FastifyReply, bytes: Uint8Array, filename: string) {
  return reply
    .type('application/pdf')
    .header('Content-Disposition', `attachment; filename="${filename}"`)
    .send(Buffer.from(bytes));
}

function exportScope(format: string | undefined): string {
  if (format === 'pdf') return 'exports:pdf';
  if (format === 'json') return 'exports:json';
  return 'exports:csv';
}

/** HTTP and MCP share buildTemplatePdf (organisation name + runtime clock). */
async function renderTemplatePdf(
  reply: FastifyReply,
  runtime: Runtime,
  orgId: string,
  template: ReportTemplate,
  sourceData: unknown,
  filename: string,
) {
  return pdf(reply, await buildTemplatePdf(runtime, orgId, template, sourceData), filename);
}

export function registerExportRoutes(app: FastifyInstance, runtime: Runtime): void {
  app.get('/api/orgs/:orgId/exports/organisation', async (request, reply) => {
    const { orgId } = params(OrgParamsSchema, request);
    const { language } = query(ExportQuerySchema, request);
    assertScope(request, 'exports:json', orgId);
    for (const scope of additionalScopes('organisations.export', {})) assertScope(request, scope, orgId);
    const value = await organisationExport(runtime, orgId, language ?? lang(request));
    return reply.header('Content-Disposition', 'attachment; filename="astree-organisation.json"').send(value);
  });

  app.get('/api/orgs/:orgId/exports/:kind', async (request, reply) => {
    const { orgId, kind } = params(ExportKindParams, request);
    const { format = 'pdf', language } = query(ExportQuerySchema, request);
    assertScope(request, exportScope(format), orgId);
    for (const scope of additionalScopes('records.export', { kind })) assertScope(request, scope, orgId);
    const recordKind = kind === 'controller-records' ? 'controller' : 'processor';
    const selectedLanguage = language ?? lang(request);
    if (format === 'json') {
      return { items: allRecords(runtime, recordKind, orgId, selectedLanguage), nextCursor: null };
    }
    if (format === 'csv') {
      return reply.type('text/csv; charset=utf-8').header('Content-Disposition', `attachment; filename="${kind}.csv"`).send(recordsCsv(runtime, orgId, recordKind, selectedLanguage));
    }
    if (format === 'xlsx') {
      return reply
        .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
        .header('Content-Disposition', `attachment; filename="${kind}.xlsx"`)
        .send(await recordsXlsx(runtime, orgId, recordKind, selectedLanguage));
    }
    const records = allRecords(runtime, recordKind, orgId, selectedLanguage);
    const context = reportContext(runtime, orgId);
    const template =
      recordKind === 'controller'
        ? controllerRegisterTemplate(records, selectedLanguage, context)
        : processorRegisterTemplate(records, selectedLanguage, context);
    return renderTemplatePdf(reply, runtime, orgId, template, records, `${kind}.pdf`);
  });

  app.get('/api/orgs/:orgId/obligations/export', async (request, reply) => {
    const { orgId } = params(OrgParamsSchema, request);
    const { format = 'pdf', language } = query(ExportQuerySchema, request);
    assertScope(request, 'obligations:read', orgId);
    assertScope(request, exportScope(format), orgId);
    const selectedLanguage = language ?? lang(request);
    const obligations = getObligations(runtime, orgId, selectedLanguage);
    if (format === 'json') return { items: obligations };
    return renderTemplatePdf(
      reply,
      runtime,
      orgId,
      obligationsReportTemplate(obligations, selectedLanguage),
      obligations,
      'obligations.pdf',
    );
  });

  app.get('/api/orgs/:orgId/breaches/:id/export', async (request, reply) => {
    const { orgId, id } = params(OrgIdParamsSchema, request);
    const { format = 'pdf', language } = query(ExportQuerySchema, request);
    assertScope(request, 'breaches:read', orgId);
    assertScope(request, exportScope(format), orgId);
    const selectedLanguage = language ?? lang(request);
    const breach = getBreach(runtime, orgId, id, selectedLanguage);
    if (format === 'json') return breach;
    return renderTemplatePdf(reply, runtime, orgId, breachFicheTemplate(breach, selectedLanguage), breach, `breach-${id}.pdf`);
  });

  app.get('/api/orgs/:orgId/notifications/:notificationId/export', async (request, reply) => {
    const { orgId, notificationId } = params(NotificationParams, request);
    query(ExportQuerySchema, request);
    assertScope(request, 'cnil_notifications:prepare', orgId);
    assertScope(request, 'exports:pdf', orgId);
    const notification = getNotification(runtime, orgId, notificationId);
    // SPEC §21: the CNIL dossier is always French; the builder takes no language.
    return renderTemplatePdf(reply, runtime, orgId, cnilNotificationTemplate(notification), notification, `cnil-${notificationId}.pdf`);
  });

  app.get('/api/orgs/:orgId/alerts/:alertId/export', async (request, reply) => {
    const { orgId, alertId } = params(AlertParams, request);
    const { format = 'pdf' } = query(ExportQuerySchema, request);
    assertScope(request, 'processor_alerts:prepare', orgId);
    assertScope(request, exportScope(format), orgId);
    const alert = getProcessorAlert(runtime, orgId, alertId);
    if (format === 'json') return processorAlertPackage(runtime, orgId, alertId);
    return renderTemplatePdf(reply, runtime, orgId, processorAlertPacketTemplate(alert, reportContext(runtime, orgId)), alert, `processor-alert-${alertId}.pdf`);
  });

  for (const [kind, prefix] of [['controller', 'controller-records'], ['processor', 'processor-records']] as const) {
    app.get(`/api/orgs/:orgId/${prefix}/:id/export`, async (request, reply) => {
      const { orgId, id } = params(OrgIdParamsSchema, request);
      const { format = 'pdf', language } = query(ExportQuerySchema, request);
      assertScope(request, kind === 'controller' ? 'controller_records:read' : 'processor_records:read', orgId);
      assertScope(request, exportScope(format), orgId);
      const selectedLanguage = language ?? lang(request);
      const record = getRecord(runtime, kind, orgId, id, selectedLanguage);
      if (format === 'json') return record;
      if (format !== 'pdf') throw new AppError(422, 'unsupported_export_format', 'A single record supports PDF or JSON export');
      const template =
        kind === 'controller'
          ? controllerRecordFicheTemplate(record, selectedLanguage, reportContext(runtime, orgId))
          : processorRecordFicheTemplate(record, selectedLanguage, reportContext(runtime, orgId));
      return renderTemplatePdf(reply, runtime, orgId, template, record, `${prefix}-${id}.pdf`);
    });
  }

  app.get('/api/orgs/:orgId/retention/erasures', async (request) => {
    const { orgId } = params(OrgParamsSchema, request);
    assertScope(request, 'retention:read', orgId);
    return { items: listErasures(runtime, orgId) };
  });

  app.get('/api/orgs/:orgId/retention/erasures/:erasureId/export', async (request, reply) => {
    const { orgId, erasureId } = params(z.object({ orgId: z.string(), erasureId: z.string() }).strict(), request);
    assertScope(request, 'retention:read', orgId);
    assertScope(request, 'exports:pdf', orgId);
    const selectedLanguage = lang(request);
    const erasure = listErasures(runtime, orgId).find((item) => item.id === erasureId);
    if (!erasure) throw new AppError(404, 'not_found', 'Erasure report not found');
    return renderTemplatePdf(reply, runtime, orgId, erasurePvTemplate(erasure, selectedLanguage), erasure, `erasure-${erasureId}.pdf`);
  });
}
