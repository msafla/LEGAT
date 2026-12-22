import { FilePlus2, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { RecordStatusBadge } from '@/components/badges';
import { TextField } from '@/components/fields';
import { RegisterImportPanel } from '@/components/register-import';
import { EmptyState, ErrorState, Loading, Notice, PageHeader } from '@/components/states';
import { asError } from '@/components/states';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { api, exportUrl, listAll } from '@/lib/api';
import { foldText, formatDate, formatDateTime, shortId } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { useApp } from '@/lib/store';
import type { RecordDto, RecordKind, RecordStatus } from '@/lib/types';
import { useAsync } from '@/lib/use-async';

const STATUSES: RecordStatus[] = ['draft', 'validated', 'revision', 'to_review', 'closed'];

function recordName(record: RecordDto): string {
  return record.data.name ?? shortId(record.id);
}

export function RecordsPage() {
  const { kind: kindParam } = useParams();
  const kind: RecordKind = kindParam === 'processor' ? 'processor' : 'controller';
  const { t, lang } = useI18n();
  const { currentOrg } = useApp();
  const orgId = currentOrg?.id;

  const { data, error, loading, reload } = useAsync(
    () => (orgId ? listAll((query) => api.listRecords(orgId, kind, query)) : Promise.resolve(null)),
    [orgId, kind],
  );

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);
  const [createError, setCreateError] = useState<Error | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const records = useMemo(() => {
    const items = data ?? [];
    const needle = foldText(search.trim());
    return items.filter((record) => {
      if (statusFilter && record.status !== statusFilter) return false;
      if (needle && !foldText(recordName(record)).includes(needle)) return false;
      return true;
    });
  }, [data, search, statusFilter]);

  if (!orgId) {
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title={t(`records.title.${kind}`)} />
        <EmptyState title={t('org.none')} />
      </div>
    );
  }
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  const create = async () => {
    setBusy(true);
    setCreateError(null);
    try {
      await api.createRecord(orgId, kind, { name: newName.trim() });
      setCreateOpen(false);
      setNewName('');
      setSearch('');
      setStatusFilter('');
      setNotice(t('records.created'));
      reload();
    } catch (cause) {
      setCreateError(asError(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t(`records.title.${kind}`)}
        description={t(`records.subtitle.${kind}`)}
        actions={
          <>
            <span className="flex items-center gap-2 text-sm">
              <span className="text-text-secondary">{t('records.export')}</span>
              {(['pdf', 'csv', 'xlsx'] as const).map((format) => (
                <a
                  key={format}
                  href={exportUrl(`/orgs/${orgId}/exports/${kind === 'controller' ? 'controller-records' : 'processor-records'}`, { format, language: lang })}
                  className="rounded-full border border-border-brand bg-surface px-3 py-1 text-xs font-medium text-brand-primary uppercase hover:bg-surface-soft"
                >
                  {format}
                </a>
              ))}
            </span>
            <Button type="button" className="rounded-full" onClick={() => setCreateOpen(true)}>
              <FilePlus2 className="size-4" aria-hidden="true" />
              {t('records.create')}
            </Button>
          </>
        }
      />

      {notice && <Notice tone="success">{notice}</Notice>}

      <div className="flex flex-wrap items-end gap-3">
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-text-secondary" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t('records.searchPlaceholder')}
            aria-label={t('records.searchPlaceholder')}
            className="border-input bg-surface focus-visible:border-ring focus-visible:ring-ring/50 h-9 w-full rounded-full border pr-3 pl-9 text-sm shadow-xs outline-none focus-visible:ring-[3px]"
          />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <span className="text-text-secondary">{t('records.filterStatus')}</span>
          <select
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
            className="border-input bg-surface h-9 rounded-full border px-3 text-sm shadow-xs"
          >
            <option value="">{t('common.all')}</option>
            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {t(`status.${status}`)}
              </option>
            ))}
          </select>
        </label>
        <span className="tabular text-sm text-text-secondary">
          {records.length} {t('records.count')}
        </span>
      </div>

      {kind === 'controller' && (
        <RegisterImportPanel
          orgId={orgId}
          onImported={() => {
            setSearch('');
            setStatusFilter('');
            reload();
          }}
        />
      )}

      {records.length === 0 ? (
        <EmptyState title={(data?.length ?? 0) > 0 ? t('records.noMatch') : t('records.empty')} />
      ) : (
        <div className="panel table-scroll">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border-brand text-left text-text-secondary">
                <th className="px-4 py-3 font-medium">{t('records.col.name')}</th>
                <th className="px-4 py-3 font-medium">{t('records.col.status')}</th>
                <th className="px-4 py-3 font-medium">{t('records.col.version')}</th>
                <th className="px-4 py-3 font-medium">{t('records.col.reviewDate')}</th>
                <th className="px-4 py-3 font-medium">{t('records.col.completeness')}</th>
                <th className="px-4 py-3 font-medium">{t('records.col.updated')}</th>
              </tr>
            </thead>
            <tbody>
              {records.map((record) => (
                <tr key={record.id} className="border-b border-border-brand last:border-0 hover:bg-surface-soft">
                  <td className="px-4 py-3">
                    <Link
                      to={`/records/${kind}/${record.id}`}
                      className="font-medium text-brand-primary underline-offset-2 hover:underline"
                    >
                      {recordName(record)}
                    </Link>
                    {record.aiValidated && (
                      <span className="ml-2 rounded-full border border-brand-primary/30 bg-surface-soft px-2 py-0.5 text-xs text-brand-primary">
                        {t('record.aiValidated')}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <RecordStatusBadge status={record.status} />
                  </td>
                  <td className="tabular px-4 py-3">v{record.version}</td>
                  <td className="tabular px-4 py-3">{formatDate(record.reviewDate, lang)}</td>
                  <td className="px-4 py-3">
                    {record.guidance.missing.length === 0 ? (
                      <span className="text-emerald-800">
                        ✓ <span className="text-xs">{t('records.col.complete')}</span>
                      </span>
                    ) : (
                      <span className="tabular text-amber-800">
                        {record.guidance.missing.length} {t('records.col.missing')}
                      </span>
                    )}
                  </td>
                  <td className="tabular px-4 py-3 text-text-secondary">{formatDateTime(record.updatedAt, lang)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <span className="table-scroll-hint px-4 pb-2" aria-hidden="true">
            ← →
          </span>
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('records.create')}</DialogTitle>
            <DialogDescription>{t(`records.subtitle.${kind}`)}</DialogDescription>
          </DialogHeader>
          <TextField
            id="new-record-name"
            label={t(`records.newName.${kind}`)}
            required
            value={newName}
            onChange={(v) => setNewName(v ?? "")}
          />
          {createError && <ErrorState error={createError} />}
          <DialogFooter>
            <Button type="button" variant="outline" className="rounded-full" onClick={() => setCreateOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="button" className="rounded-full" onClick={create} disabled={busy || !newName.trim()}>
              {busy ? t('common.saving') : t('common.create')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
