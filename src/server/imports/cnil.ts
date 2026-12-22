import { parse } from 'csv-parse/sync';
import type { Cell } from 'exceljs';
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
  /** Columns that match no LEGAT field: reported so nothing disappears silently. */
  ignoredColumns: string[];
};

/** Column titles accepted for each field; compared without case, accents or punctuation. */
const FIELD_TITLES: Record<string, string[]> = {
  name: ['name', 'nom', 'nom du traitement', 'processing name'],
  purposes: ['purposes', 'finalite', 'finalites', 'objectifs poursuivis'],
  dataSubjectCategories: ['dataSubjectCategories', 'categories de personnes concernees', 'personnes concernees', 'data subject categories'],
  dataCategories: ['dataCategories', 'categories de donnees', 'categories de donnees collectees', 'data categories'],
  recipientNames: ['recipientNames', 'destinataires', 'categories de destinataires', 'recipients', 'destinataires (ou « aucun »)', 'recipients (or "none")'],
  noRecipients: ['noRecipients', 'aucun destinataire', 'no recipients'],
  retentions: ['retentions', 'durees de conservation', 'duree de conservation', 'durees de conservation par categorie', 'retention periods', 'retention periods per category'],
  securityMeasures: ['securityMeasures', 'mesures de securite', 'security measures'],
  vulnerablePeople: ['vulnerablePeople', 'personnes vulnerables', 'vulnerable people'],
  minors: ['minors', 'mineurs'],
  reviewDate: ['reviewDate', 'date de revue', 'review date'],
};

function normalizeHeader(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

const FIELD_BY_TITLE = new Map(
  Object.entries(FIELD_TITLES).flatMap(([field, titles]) => titles.map((title) => [normalizeHeader(title), field] as const)),
);

/** Reverses the formula protection added by the register export. */
function cellText(value: unknown): string {
  return String(value ?? '').replace(/^'(?=[=+\-@\t\r])/, '').trim();
}

/** ISO date from an ISO, French or spreadsheet date; other text is left for the validator to report. */
function civilDate(value: string): string {
  const french = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(value);
  if (french) return `${french[3]}-${french[2]?.padStart(2, '0')}-${french[1]?.padStart(2, '0')}`;
  return /^\d{4}-\d{2}-\d{2}T/.test(value) ? value.slice(0, 10) : value;
}

const isYes = (value: string) => /^(oui|yes|true|x|1)$/i.test(value);
const isNo = (value: string) => /^(non|no|false|0)$/i.test(value);
const isNoRecipient = (value: string) => /^(aucun|aucun destinataire|none|no recipients?)$/i.test(value);

function split(value: string): string[] {
  return value
    .split(/\r?\n|\||;/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function retention(line: string) {
  // The register export writes "category : duration"; a plain duration stays accepted.
  const match = /^(.{1,160}?)\s+:\s+(.+)$/.exec(line);
  return match
    ? { category: match[1], activeDuration: match[2], startPoint: '' }
    : { category: 'Import CNIL', activeDuration: line, startPoint: '' };
}

function mapRow(row: Record<string, unknown>): ControllerRecordData {
  const data: Record<string, unknown> = {};
  for (const [header, raw] of Object.entries(row)) {
    const key = FIELD_BY_TITLE.get(normalizeHeader(header));
    const value = cellText(raw);
    if (!key || !value) continue;
    if (key === 'purposes') data[key] = split(value).map((text) => ({ text }));
    else if (key === 'dataCategories') data[key] = split(value).map((name) => ({ name }));
    else if (key === 'retentions') data[key] = split(value).map(retention);
    else if (key === 'recipientNames') {
      const names = split(value);
      if (names.some(isNoRecipient)) data.noRecipients = true;
      const kept = names.filter((name) => !isNoRecipient(name));
      if (kept.length > 0) data[key] = kept;
    } else if (key === 'dataSubjectCategories' || key === 'securityMeasures') data[key] = split(value);
    else if (key === 'noRecipients' || key === 'vulnerablePeople' || key === 'minors') {
      if (isYes(value)) data[key] = true;
      else if (isNo(value) && key !== 'noRecipients') data[key] = false;
    } else if (key === 'reviewDate') data[key] = civilDate(value);
    else data[key] = value;
  }
  return data as ControllerRecordData;
}

/** French spreadsheet applications save CSV files with semicolons. */
function delimiterOf(content: string): string {
  const header = content.replace(/^\uFEFF/, '').split(/\r?\n/, 1)[0] ?? '';
  const count = (delimiter: string) => header.replace(/"[^"]*"/g, '').split(delimiter).length;
  return [',', ';', '\t'].reduce((best, delimiter) => (count(delimiter) > count(best) ? delimiter : best), ',');
}

function previewRows(records: Array<{ row: number; values: Record<string, unknown> }>, headers: string[]): ImportPreview {
  if (records.length > MAX_IMPORT_ROWS) throw new AppError(422, 'import_too_large', 'Too many import rows');
  const result: ImportPreview = {
    rows: [],
    errors: [],
    ignoredColumns: headers.filter((header) => header.trim() && !FIELD_BY_TITLE.has(normalizeHeader(header))),
  };
  for (const { row, values } of records) {
    const mapped = mapRow(values);
    const parsed = ControllerRecordDataSchema.safeParse(mapped);
    const errors: ImportIssue[] = parsed.success
      ? []
      : parsed.error.issues.map((issue) => ({ row, field: issue.path.join('.'), message: issue.message }));
    if (!mapped.name) errors.push({ row, field: 'name', message: 'Missing processing name' });
    result.rows.push({ row, data: mapped, errors });
    result.errors.push(...errors);
  }
  return result;
}

export function previewCnilCsv(content: string): ImportPreview {
  let records: string[][];
  try {
    records = parse(content, {
      columns: false,
      delimiter: delimiterOf(content),
      skip_empty_lines: true,
      bom: true,
      relax_column_count: false,
      trim: true,
    }) as string[][];
  } catch (error) {
    throw new AppError(422, 'invalid_csv', error instanceof Error ? error.message : 'Invalid CSV');
  }
  const [headers = [], ...rows] = records;
  return previewRows(
    rows.map((cells, index) => ({ row: index + 2, values: Object.fromEntries(headers.map((header, column) => [header, cells[column]])) })),
    headers,
  );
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
  const rows: Array<{ row: number; values: Record<string, unknown> }> = [];
  const text = (cell: Cell) => (cell.value instanceof Date ? cell.value.toISOString() : cell.text);
  sheet.eachRow((row, rowNumber) => {
    if (headers.length === 0) {
      row.eachCell((cell, column) => {
        headers[column - 1] = text(cell);
      });
      return;
    }
    // Cells are matched by column number: an empty cell must not shift the next ones.
    const values: Record<string, unknown> = {};
    row.eachCell((cell, column) => {
      const header = headers[column - 1];
      if (header) values[header] = text(cell);
    });
    if (Object.values(values).some((value) => String(value ?? '').trim())) rows.push({ row: rowNumber, values });
  });
  return previewRows(rows, headers.filter((header) => header !== undefined));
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
