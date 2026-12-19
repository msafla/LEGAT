import { DatabaseBackup, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { EmptyState, ErrorState, Loading, Notice, PageHeader, asError } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api } from '@/lib/api';
import { formatDateTime, shortId } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { useApp } from '@/lib/store';
import { useAsync } from '@/lib/use-async';

/** Instance-level local backup and guided restore (SPEC §25). */
export function BackupsPage() {
  const { t, lang } = useI18n();
  const { reload: reloadApp } = useApp();
  const { data, error, loading, reload } = useAsync(() => api.listBackups(), []);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<Error | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState('');
  const [understood, setUnderstood] = useState(false);

  const create = async () => {
    setBusy(true);
    setActionError(null);
    setMessage(null);
    try {
      await api.createBackup();
      setMessage(t('backups.created'));
      reload();
      void reloadApp();
    } catch (cause) {
      setActionError(asError(cause));
    } finally {
      setBusy(false);
    }
  };

  const restore = async () => {
    if (!selected) return;
    setBusy(true);
    setActionError(null);
    setMessage(null);
    try {
      // Read the latest instance revision immediately before the guarded swap.
      const instance = await api.getInstance();
      await api.restoreBackup(selected, { revision: instance.revision });
      setMessage(t('backups.restored'));
      setSelected(null);
      setConfirmation('');
      setUnderstood(false);
      reload();
      void reloadApp();
    } catch (cause) {
      setActionError(asError(cause));
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  const backups = data?.items ?? [];

  return (
    <div className="flex flex-col gap-6" data-testid="backups-page">
      <PageHeader title={t('backups.title')} description={t('backups.subtitle')} />
      <div>
        <Button type="button" className="rounded-full" disabled={busy} onClick={create}>
          <DatabaseBackup className="mr-2 size-4" aria-hidden="true" />
          {t('backups.create')}
        </Button>
      </div>
      {message && <Notice tone="success">{message}</Notice>}
      {actionError && <ErrorState error={actionError} />}

      {backups.length === 0 ? (
        <EmptyState title={t('backups.empty')} icon={<DatabaseBackup className="size-8" />} />
      ) : (
        <div className="panel table-scroll">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border-brand text-left text-text-secondary">
                <th className="px-4 py-3 font-medium">{t('common.createdAt')}</th>
                <th className="px-4 py-3 font-medium">{t('common.name')}</th>
                <th className="px-4 py-3 font-medium">{t('backups.hash')}</th>
                <th className="px-4 py-3 font-medium">{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {backups.map((backup) => (
                <tr key={backup.id} className="border-b border-border-brand last:border-0">
                  <td className="tabular px-4 py-3">{formatDateTime(backup.createdAt, lang)}</td>
                  <td className="px-4 py-3"><code className="text-xs">{shortId(backup.id, 12)}</code> · {backup.reason}</td>
                  <td className="px-4 py-3"><code className="text-xs">{shortId(backup.sha256, 16)}</code></td>
                  <td className="px-4 py-3">
                    <Button type="button" size="xs" variant="outline" className="rounded-full" onClick={() => setSelected(backup.id)}>
                      <RotateCcw className="mr-1 size-3.5" aria-hidden="true" />
                      {t('backups.restore')}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <span className="table-scroll-hint px-4 pb-2" aria-hidden="true">← →</span>
        </div>
      )}

      {selected && (
        <section className="panel flex flex-col gap-4 border-red-300 p-5" aria-labelledby="restore-title">
          <h2 id="restore-title" className="font-medium text-red-900">{t('backups.restoreTitle')}</h2>
          <Notice tone="warning">{t('backups.restoreNotice')}</Notice>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="restore-confirmation">{t('backups.confirmLabel')}</Label>
            <Input id="restore-confirmation" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} autoComplete="off" />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4" checked={understood} onChange={(event) => setUnderstood(event.target.checked)} />
            {t('backups.confirmCheckbox')}
          </label>
          <div className="flex gap-2">
            <Button type="button" variant="destructive" className="rounded-full" disabled={busy || confirmation !== 'RESTAURER' || !understood} onClick={restore}>
              {t('backups.restore')}
            </Button>
            <Button type="button" variant="ghost" className="rounded-full" onClick={() => { setSelected(null); setConfirmation(''); setUnderstood(false); }}>
              {t('common.cancel')}
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}
