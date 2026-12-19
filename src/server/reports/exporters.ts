import { createHash } from 'node:crypto';
import { MAX_EXPORT_ROWS } from '../../shared/limits';
import type { Lang } from '../../shared/core';
import type { BreachDto } from '../../shared/gdpr';
import type { MutationDeps } from '../db/database';
import { AppError } from '../http/errors';
import { listParties } from '../modules/gdpr/parties';
import { listRecords, type RecordDto, type RecordKind } from '../modules/gdpr/records';
import { listBreaches, listBreachEvents } from '../modules/gdpr/breaches';
import { listNotifications } from '../modules/gdpr/notifications';
import { listProcessorAlerts } from '../modules/gdpr/alerts';
import { getObligations } from '../modules/gdpr/obligations';
import { getOrganisation } from '../core/organisations';
import { retentionCandidates } from '../core/retention';
import { contentVersion } from '../core/content';
import { buildDocumentPdf } from './pdf-document';
import type { ReportTemplate } from './templates';

export { buildDocumentPdf } from './pdf-document';
export type { BuildDocumentPdfOptions } from './pdf-document';
export type { PdfSection } from './templates';

/**
 * Shared HTTP/MCP entry point: resolve the organisation NAME and inject the
 * runtime clock so both surfaces render the same template with the same
 * provenance. The renderer itself remains pure and deterministic.
 */
export async function buildTemplatePdf(
  deps: MutationDeps,
  orgId: string,
  template: ReportTemplate,
  sourceData: unknown,
): Promise<Uint8Array> {
  const organisation = getOrganisation(deps, orgId);
  return buildDocumentPdf({
    title: template.title,
    keyword: template.keyword,
    nature: template.nature,
    templateId: template.templateId,
    organisation: organisation.name,
    generatedAt: deps.clock.nowUtc(),
    language: template.language,
    sections: template.sections,
    sourceData,
  });
}

function allRecords(deps: MutationDeps, kind: RecordKind, orgId: string, lang: Lang): RecordDto[] {
  const items: RecordDto[] = [];
  let cursor: string | undefined;
  do {
    const page = listRecords(deps, kind, orgId, { cursor, limit: 100 }, lang);
    items.push(...page.items);
    cursor = page.nextCursor ?? undefined;
    if (items.length > MAX_EXPORT_ROWS) throw new AppError(422, 'export_too_large', 'Export row limit exceeded');
  } while (cursor);
  return items;
}

function allBreaches(deps: MutationDeps, orgId: string, lang: Lang): BreachDto[] {
  const items: BreachDto[] = [];
  let cursor: string | undefined;
  do {
    const page = listBreaches(deps, orgId, { cursor, limit: 100 }, lang);
    items.push(...page.items);
    cursor = page.nextCursor ?? undefined;
    if (items.length > MAX_EXPORT_ROWS) throw new AppError(422, 'export_too_large', 'Export row limit exceeded');
  } while (cursor);
  return items;
}

function allParties(deps: MutationDeps, orgId: string) {
  const items: ReturnType<typeof listParties>['items'] = [];
  let cursor: string | undefined;
  do {
    const page = listParties(deps, orgId, { cursor, limit: 100 });
    items.push(...page.items);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return items;
}

export function organisationExport(deps: MutationDeps, orgId: string, lang: Lang = 'fr') {
  const organisation = getOrganisation(deps, orgId);
  const breaches = allBreaches(deps, orgId, lang);
  const payload = {
    schema: 'astree.organisation/v1',
    exportedAt: deps.clock.nowUtc(),
    contentVersion: contentVersion(),
    organisation,
    parties: allParties(deps, orgId),
    controllerRecords: allRecords(deps, 'controller', orgId, lang),
    processorRecords: allRecords(deps, 'processor', orgId, lang),
    breaches: breaches.map((breach) => ({
        ...breach,
        events: listBreachEvents(deps, orgId, breach.id),
        notifications: listNotifications(deps, orgId, breach.id),
        alerts: listProcessorAlerts(deps, orgId, breach.id),
    })),
    obligations: getObligations(deps, orgId, lang),
    retentionCandidates: retentionCandidates(deps, orgId),
  };
  const sha256 = createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  return { ...payload, sha256 };
}

function csvCell(value: unknown): string {
  const text = typeof value === 'string' ? value : JSON.stringify(value ?? '');
  return `"${text.replace(/"/g, '""')}"`;
}

export function recordsCsv(deps: MutationDeps, orgId: string, kind: RecordKind, lang: Lang = 'fr'): string {
  const records = allRecords(deps, kind, orgId, lang);
  const headers = ['id', 'name', 'status', 'version', 'purposes', 'data_subjects', 'data_categories', 'retention', 'security_measures', 'review_date', 'updated_at'];
  const lines = [headers.map(csvCell).join(',')];
  for (const record of records) {
    const data = record.data as Record<string, unknown>;
    lines.push([
      record.id,
      data.name,
      record.status,
      record.version,
      data.purposes ?? data.processingCategories,
      data.dataSubjectCategories,
      data.dataCategories,
      data.retentions,
      data.securityMeasures,
      record.reviewDate,
      record.updatedAt,
    ].map(csvCell).join(','));
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

export async function recordsXlsx(deps: MutationDeps, orgId: string, kind: RecordKind, lang: Lang = 'fr'): Promise<Buffer> {
  const records = await allRecords(deps, kind, orgId, lang);
  const { Workbook } = await import('exceljs');
  const workbook = new Workbook();
  const sheet = workbook.addWorksheet(kind === 'controller' ? 'Registre RT' : 'Registre ST');
  sheet.columns = [
    { header: 'ID', key: 'id', width: 38 },
    { header: 'Nom / Name', key: 'name', width: 32 },
    { header: 'Statut / Status', key: 'status', width: 16 },
    { header: 'Version', key: 'version', width: 10 },
    { header: 'Finalités / Purposes', key: 'purposes', width: 48 },
    { header: 'Personnes / Data subjects', key: 'subjects', width: 38 },
    { header: 'Données / Data', key: 'categories', width: 38 },
    { header: 'Conservation / Retention', key: 'retention', width: 38 },
    { header: 'Sécurité / Security', key: 'security', width: 48 },
    { header: 'Revue / Review', key: 'review', width: 16 },
  ];
  for (const record of records) {
    const data = record.data as Record<string, unknown>;
    sheet.addRow({
      id: record.id,
      name: data.name,
      status: record.status,
      version: record.version,
      purposes: JSON.stringify(data.purposes ?? data.processingCategories ?? []),
      subjects: JSON.stringify(data.dataSubjectCategories ?? []),
      categories: JSON.stringify(data.dataCategories ?? []),
      retention: JSON.stringify(data.retentions ?? []),
      security: JSON.stringify(data.securityMeasures ?? []),
      review: record.reviewDate,
    });
  }
  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

