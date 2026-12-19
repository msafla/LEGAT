import { parse } from 'csv-parse/sync';
import type { IdentityContext } from '../context';
import type { MutationDeps } from '../db/database';
import { AppError } from '../http/errors';
import { MAX_IMPORT_ROWS } from '../../shared/limits';
import { ControllerRecordDataSchema, type ControllerRecordData } from '../../shared/gdpr';
import { createRecord } from '../modules/gdpr/records';

export type ImportIssue = { row: number; field?: string; message: string };
export type ImportPreview = {
  rows: Array<{ row: number; data: ControllerRecordData; errors: ImportIssue[] }>;
  errors: ImportIssue[];
};

const aliases: Record<string, string> = {
  name: 'name',
  nom: 'name',
  'nom du traitement': 'name',
  'processing name': 'name',
  finalites: 'purposes',
  finalité: 'purposes',
  purposes: 'purposes',
  'catégories de personnes concernées': 'dataSubjectCategories',
  'categories de personnes concernees': 'dataSubjectCategories',
  dataSubjectCategories: 'dataSubjectCategories',
  'catégories de données': 'dataCategories',
  'categories de donnees': 'dataCategories',
  dataCategories: 'dataCategories',
  destinataires: 'recipientNames',
  recipients: 'recipientNames',
  'durées de conservation': 'retentions',
  'durees de conservation': 'retentions',
  retentions: 'retentions',
  'mesures de sécurité': 'securityMeasures',
  'mesures de securite': 'securityMeasures',
  securityMeasures: 'securityMeasures',
  'date de revue': 'reviewDate',
  reviewDate: 'reviewDate',
};

function normalizeHeader(value: string): string {
  return value.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function split(value: unknown): string[] {
  return String(value ?? '')
    .split(/\r?\n|\||;/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function mapRow(row: Record<string, unknown>): ControllerRecordData {
  const data: Record<string, unknown> = {};
  for (const [header, value] of Object.entries(row)) {
    const key = aliases[normalizeHeader(header)] ?? aliases[header.trim()];
    if (!key) continue;
    if (key === 'purposes') data[key] = split(value).map((text) => ({ text }));
    else if (key === 'dataCategories') data[key] = split(value).map((name) => ({ name }));
    else if (key === 'retentions') {
      data[key] = split(value).map((duration) => ({ category: 'Import CNIL', activeDuration: duration, startPoint: '' }));
    } else if (key === 'recipientNames' || key === 'dataSubjectCategories' || key === 'securityMeasures') {
      data[key] = split(value);
    } else data[key] = String(value ?? '').trim();
  }
  if (String(row['Aucun destinataire'] ?? row.noRecipients ?? '').toLowerCase() === 'oui') data.noRecipients = true;
  return data as ControllerRecordData;
}

export function previewCnilCsv(content: string): ImportPreview {
  let records: Array<Record<string, unknown>>;
  try {
    records = parse(content, {
      columns: true,
      skip_empty_lines: true,
      bom: true,
      relax_column_count: false,
      trim: true,
    }) as Array<Record<string, unknown>>;
  } catch (error) {
    throw new AppError(422, 'invalid_csv', error instanceof Error ? error.message : 'Invalid CSV');
  }
  if (records.length > MAX_IMPORT_ROWS) throw new AppError(422, 'import_too_large', 'Too many import rows');
  const result: ImportPreview = { rows: [], errors: [] };
  records.forEach((row, index) => {
    const rowNumber = index + 2;
    const mapped = mapRow(row);
    const parsed = ControllerRecordDataSchema.safeParse(mapped);
    const errors: ImportIssue[] = [];
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        errors.push({ row: rowNumber, field: issue.path.join('.'), message: issue.message });
      }
    }
    if (!mapped.name) errors.push({ row: rowNumber, field: 'name', message: 'Missing processing name' });
    result.rows.push({ row: rowNumber, data: mapped, errors });
    result.errors.push(...errors);
  });
  return result;
}

export async function previewCnilXlsx(content: string): Promise<ImportPreview> {
  if (!/^[A-Za-z0-9+/=\r\n]+$/.test(content)) throw new AppError(422, 'invalid_xlsx', 'XLSX content must be base64');
  const { Workbook } = await import('exceljs');
  const workbook = new Workbook();
  try {
    // ExcelJS's Buffer generic is narrower than the Node 24 Buffer type.
    await workbook.xlsx.load(Buffer.from(content, 'base64') as never);
  } catch {
    throw new AppError(422, 'invalid_xlsx', 'Invalid XLSX workbook');
  }
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new AppError(422, 'invalid_xlsx', 'Workbook has no worksheet');
  const headers: string[] = [];
  const rows: Array<Record<string, unknown>> = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) {
      row.eachCell((cell, column) => {
        headers[column - 1] = String(cell.value ?? '');
      });
      return;
    }
    const value: Record<string, unknown> = {};
    row.eachCell((cell, column) => {
      value[headers[column - 1] ?? `column_${column}`] = cell.value;
    });
    rows.push(value);
  });
  const escaped = rows.map((row) => Object.values(row).map((value) => `"${String(value ?? '').replace(/"/g, '""')}"`).join(','));
  const csv = [headers.map((header) => `"${header.replace(/"/g, '""')}"`).join(','), ...escaped].join('\r\n');
  return previewCnilCsv(csv);
}

export function applyCnilPreview(
  deps: MutationDeps,
  orgId: string,
  preview: ImportPreview,
  identity: IdentityContext,
) {
  const created: ReturnType<typeof createRecord>[] = [];
  const errors = [...preview.errors];
  deps.db.db.transaction(() => {
    for (const row of preview.rows) {
      if (row.errors.length > 0) continue;
      try {
        created.push(createRecord(deps, 'controller', orgId, row.data, identity));
      } catch (error) {
        errors.push({ row: row.row, message: error instanceof Error ? error.message : String(error) });
      }
    }
  })();
  return { created, errors, validated: false, status: 'draft' };
}
