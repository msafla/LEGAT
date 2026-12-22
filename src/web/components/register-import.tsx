import { FileField } from '@/components/fields';
import { FileSpreadsheet, Upload } from 'lucide-react';
import { useState } from 'react';
import { asError, ErrorState, Notice } from '@/components/states';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import type { OrganisationImportReport, RegisterImportIssue, RegisterImportPreview } from '@/lib/types';

const MAX_BYTES = 6_000_000;

async function toBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

/** French spreadsheets still save CSV as Windows-1252: fall back when the bytes are not UTF-8. */
async function readText(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder('windows-1252').decode(buffer);
  }
}

function IssueList({ issues }: { issues: RegisterImportIssue[] }) {
  const { t } = useI18n();
  return (
    <ul className="flex max-h-48 flex-col gap-1 overflow-y-auto text-xs">
      {issues.map((issue) => (
        <li key={`${issue.row}-${issue.field ?? ''}-${issue.message}`}>
          {t('import.row')} {issue.row}
          {issue.field && <code className="ml-1 rounded bg-surface-soft px-1">{issue.field}</code>} : {issue.message}
        </li>
      ))}
    </ul>
  );
}

/** Import of a CNIL-model register (CSV or XLSX): preview first, then drafts only (SPEC §19.2). */
export function RegisterImportPanel({ orgId, onImported }: { orgId: string; onImported: () => void }) {
  const { t } = useI18n();
  const [file, setFile] = useState<{ name: string; format: 'csv' | 'xlsx'; content: string } | null>(null);
  const [preview, setPreview] = useState<RegisterImportPreview | null>(null);
  const [result, setResult] = useState<{ count: number; errors: RegisterImportIssue[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const run = async (operation: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await operation();
    } catch (cause) {
      setError(asError(cause));
    } finally {
      setBusy(false);
    }
  };

  const choose = (selected: File | undefined) => {
    setPreview(null);
    setResult(null);
    setFile(null);
    setError(null);
    if (!selected) return;
    if (selected.size > MAX_BYTES) {
      setError(new Error(t('import.tooLarge')));
      return;
    }
    void run(async () => {
      const format = selected.name.toLowerCase().endsWith('.xlsx') ? 'xlsx' : 'csv';
      const content = format === 'xlsx' ? await toBase64(selected) : await readText(selected);
      setPreview(await api.previewRegisterImport(orgId, { format, content }));
      setFile({ name: selected.name, format, content });
    });
  };

  const apply = () =>
    run(async () => {
      if (!file) return;
      const applied = await api.applyRegisterImport(orgId, { format: file.format, content: file.content });
      setResult({ count: applied.created.length, errors: applied.errors });
      setPreview(null);
      setFile(null);
      onImported();
    });

  const ready = preview?.rows.filter((row) => row.errors.length === 0) ?? [];

  return (
    <details className="panel p-5">
      <summary className="flex cursor-pointer items-center gap-2 text-sm font-medium">
        <FileSpreadsheet className="size-4 text-brand-primary" aria-hidden="true" />
        {t('import.register.title')}
      </summary>
      <div className="mt-4 flex flex-col gap-4">
        <p className="max-w-prose text-sm text-text-secondary">{t('import.register.description')}</p>
        <FileField id="register-import-file" label={t('import.register.file')} accept=".csv,.xlsx" disabled={busy} onChoose={choose} />
        {error && <ErrorState error={error} />}
        {preview && (
          <div className="flex flex-col gap-3 rounded-lg border border-border-brand bg-surface-soft p-4 text-sm">
            <p className="font-medium">
              {ready.length} {t('import.register.ready')} · {preview.rows.length - ready.length} {t('import.register.rejected')}
            </p>
            <ul className="flex max-h-48 list-inside list-disc flex-col gap-1 overflow-y-auto">
              {ready.map((row) => (
                <li key={row.row}>{row.data.name ?? `${t('import.row')} ${row.row}`}</li>
              ))}
            </ul>
            {preview.ignoredColumns.length > 0 && (
              <Notice tone="warning">
                {t('import.register.ignored')} {preview.ignoredColumns.join(', ')}
              </Notice>
            )}
            {preview.errors.length > 0 && <IssueList issues={preview.errors} />}
            <div>
              <Button type="button" className="rounded-full" onClick={apply} disabled={busy || ready.length === 0}>
                <Upload className="size-4" aria-hidden="true" />
                {t('import.register.apply')} ({ready.length})
              </Button>
            </div>
          </div>
        )}
        {result && (
          <>
            <Notice tone="success">
              {result.count} {t('import.register.done')}
            </Notice>
            {result.errors.length > 0 && <IssueList issues={result.errors} />}
          </>
        )}
      </div>
    </details>
  );
}

const COUNT_KEYS = ['parties', 'controllerRecords', 'processorRecords', 'breaches', 'notifications', 'processorAlerts'] as const;

/** Import of a complete LEGAT organisation export (schema astree.organisation/v1). */
export function OrganisationImportPanel({ orgId, onImported }: { orgId: string; onImported: () => void }) {
  const { t, lang } = useI18n();
  const [content, setContent] = useState<string | null>(null);
  const [report, setReport] = useState<OrganisationImportReport | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const run = async (operation: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await operation();
    } catch (cause) {
      setError(asError(cause));
    } finally {
      setBusy(false);
    }
  };

  const choose = (selected: File | undefined) => {
    setReport(null);
    setDone(false);
    setContent(null);
    if (!selected) return;
    void run(async () => {
      const text = await readText(selected);
      setReport(await api.previewOrganisationImport(orgId, text));
      setContent(text);
    });
  };

  const apply = () =>
    run(async () => {
      if (!content) return;
      // The revision is read immediately before the guarded write.
      const target = await api.getOrganisation(orgId);
      setReport(await api.applyOrganisationImport(orgId, content, { revision: target.revision }));
      setContent(null);
      setDone(true);
      onImported();
    });

  const issues = report?.issues.filter((issue) => issue.severity !== 'info') ?? [];

  return (
    <section className="panel flex flex-col gap-4 p-5" aria-labelledby="organisation-import-title">
      <h2 id="organisation-import-title" className="text-lg font-medium">
        {t('import.organisation.title')}
      </h2>
      <p className="max-w-prose text-sm text-text-secondary">{t('import.organisation.description')}</p>
      <FileField id="organisation-import-file" label={t('import.organisation.file')} accept=".json,application/json" disabled={busy} onChoose={choose} />
      {error && <ErrorState error={error} />}
      {report && (
        <div className="flex flex-col gap-3 rounded-lg border border-border-brand bg-surface-soft p-4 text-sm">
          {report.source && (
            <p className="font-medium">
              {report.source.organisationName} · {formatDateTime(report.source.exportedAt, lang)}
            </p>
          )}
          <ul className="grid gap-1 sm:grid-cols-2">
            {COUNT_KEYS.map((key) => (
              <li key={key}>
                {t(`import.count.${key}`)} : <strong className="tabular">{report.counts[key] ?? 0}</strong>
              </li>
            ))}
          </ul>
          {issues.length > 0 && (
            <ul className="flex max-h-48 list-inside list-disc flex-col gap-1 overflow-y-auto text-xs">
              {issues.map((issue) => (
                <li key={`${issue.section}-${issue.code}-${issue.message}`} className={issue.severity === 'error' ? 'text-red-800' : 'text-amber-900'}>
                  {issue.message}
                </li>
              ))}
            </ul>
          )}
          {!done && (
            <div>
              <Button type="button" className="rounded-full" onClick={apply} disabled={busy || !content || report.ok === false}>
                <Upload className="size-4" aria-hidden="true" />
                {t('import.organisation.apply')}
              </Button>
            </div>
          )}
        </div>
      )}
      {done && <Notice tone="success">{t('import.organisation.done')}</Notice>}
    </section>
  );
}
