import { createHash } from 'node:crypto';
import { MAX_EXPORT_ROWS } from '../../shared/limits';
import type { Lang } from '../../shared/core';
import type { BreachDto } from '../../shared/gdpr';
import type { MutationDeps } from '../db/database';
import { AppError } from '../http/errors';
import { listParties } from '../modules/gdpr/parties';
import { listAllRecords, type RecordDto, type RecordKind } from '../modules/gdpr/records';
import { listAllBreaches, listBreachEvents } from '../modules/gdpr/breaches';
import { listNotifications } from '../modules/gdpr/notifications';
import { listProcessorAlerts } from '../modules/gdpr/alerts';
import { getObligations } from '../modules/gdpr/obligations';
import { getOrganisation } from '../core/organisations';
import { retentionCandidates } from '../core/retention';
import { contentVersion } from '../core/content';
import { buildDocumentPdf } from './pdf-document';
import { registerTable } from './register-table';
import type { ReportContext, ReportTemplate } from './templates';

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

function withinExportLimit<T>(items: T[]): T[] {
  if (items.length > MAX_EXPORT_ROWS) throw new AppError(422, 'export_too_large', 'Export row limit exceeded');
  return items;
}

/** Complete register: an export is never silently truncated to one page. */
export function allRecords(deps: MutationDeps, kind: RecordKind, orgId: string, lang: Lang): RecordDto[] {
  return withinExportLimit(listAllRecords(deps, kind, orgId, lang));
}

function allBreaches(deps: MutationDeps, orgId: string, lang: Lang): BreachDto[] {
  return withinExportLimit(listAllBreaches(deps, orgId, lang));
}

/** Organisation identity and party names shown in register documents. */
export function reportContext(deps: MutationDeps, orgId: string): ReportContext {
  return {
    organisation: getOrganisation(deps, orgId),
    partyNames: new Map(allParties(deps, orgId).map((party) => [party.id, party.name])),
  };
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

/** A leading formula character would be executed by a spreadsheet application. */
function spreadsheetText(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

function csvCell(value: string): string {
  return `"${spreadsheetText(value).replace(/"/g, '""')}"`;
}

export function recordsCsv(deps: MutationDeps, orgId: string, kind: RecordKind, lang: Lang = 'fr'): string {
  const { headers, rows } = registerTable(kind, allRecords(deps, kind, orgId, lang), reportContext(deps, orgId), lang);
  return `\uFEFF${[headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

export async function recordsXlsx(deps: MutationDeps, orgId: string, kind: RecordKind, lang: Lang = 'fr'): Promise<Buffer> {
  const { headers, rows } = registerTable(kind, allRecords(deps, kind, orgId, lang), reportContext(deps, orgId), lang);
  const { Workbook } = await import('exceljs');
  const workbook = new Workbook();
  const sheet = workbook.addWorksheet(kind === 'controller' ? 'Registre RT' : 'Registre ST', {
    views: [{ state: 'frozen', xSplit: 2, ySplit: 1 }],
  });
  sheet.addRow(headers);
  for (const row of rows) sheet.addRow(row.map(spreadsheetText));
  sheet.getRow(1).font = { bold: true };
  sheet.columns.forEach((column, index) => {
    column.width = index === 0 ? 38 : 32;
    column.alignment = { vertical: 'top', wrapText: true };
  });
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
