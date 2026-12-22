import { FilePlus2, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BreachStatusBadge, SeverityBadge } from '@/components/badges';
import { ImportAlertPanel } from '@/components/breach-alerts';
import { Countdown } from '@/components/countdown';
import { DateTimeField, TextAreaField } from '@/components/fields';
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
import { api, getServerNow, listAll } from '@/lib/api';
import { formatDateTime, shortId } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { useApp } from '@/lib/store';
import { useAsync } from '@/lib/use-async';

export function BreachesPage() {
  const { t, lang } = useI18n();
  const { currentOrg } = useApp();
  const orgId = currentOrg?.id;
  const navigate = useNavigate();
  const { data, error, loading, reload } = useAsync(
    () => (orgId ? listAll((query) => api.listBreaches(orgId, query)) : Promise.resolve(null)),
    [orgId],
  );

  const [createOpen, setCreateOpen] = useState(false);
  const [description, setDescription] = useState<string | undefined>(undefined);
  const [awarenessAt, setAwarenessAt] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [createError, setCreateError] = useState<Error | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (!orgId) {
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title={t('breaches.title')} />
        <EmptyState title={t('org.none')} />
      </div>
    );
  }
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  const breaches = data ?? [];

  const create = async () => {
    setBusy(true);
    setCreateError(null);
    try {
      const created = await api.createBreach(orgId, { description, awarenessAt });
      setCreateOpen(false);
      setDescription(undefined);
      setAwarenessAt(undefined);
      // The clock is running: go straight to the qualification of the breach.
      navigate(`/breaches/${created.id}`);
    } catch (cause) {
      setCreateError(asError(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('breaches.title')}
        description={t('breaches.subtitle')}
        actions={
          <Button type="button" className="rounded-full" onClick={() => {
              // "Now" is the usual answer, and an empty date leaves no deadline at all.
              setAwarenessAt(new Date(getServerNow()).toISOString());
              setCreateOpen(true);
            }}>
            <FilePlus2 className="size-4" aria-hidden="true" />
            {t('breaches.create')}
          </Button>
        }
      />

      {notice && <Notice tone="success">{notice}</Notice>}

      <ImportAlertPanel
        orgId={orgId}
        onImported={() => {
          setNotice(t('breaches.created'));
          reload();
        }}
      />

      {breaches.length === 0 ? (
        <EmptyState title={t('breaches.empty')} icon={<ShieldAlert className="size-8" />} />
      ) : (
        <div className="panel table-scroll">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border-brand text-left text-text-secondary">
                <th className="px-4 py-3 font-medium">{t('breaches.col.awareness')}</th>
                <th className="px-4 py-3 font-medium">{t('breach.field.description')}</th>
                <th className="px-4 py-3 font-medium">{t('breaches.col.severity')}</th>
                <th className="px-4 py-3 font-medium">{t('breaches.col.deadline')}</th>
                <th className="px-4 py-3 font-medium">{t('breaches.col.status')}</th>
              </tr>
            </thead>
            <tbody>
              {breaches.map((breach) => (
                <tr key={breach.id} className="border-b border-border-brand last:border-0 hover:bg-surface-soft">
                  <td className="tabular px-4 py-3 whitespace-nowrap">{formatDateTime(breach.data.awarenessAt, lang)}</td>
                  <td className="max-w-72 px-4 py-3">
                    <Link
                      to={`/breaches/${breach.id}`}
                      className="font-medium text-brand-primary underline-offset-2 hover:underline"
                    >
                      {breach.data.description ?? shortId(breach.id)}
                    </Link>
                  </td>
                  <td className="px-4 py-3">
                    <SeverityBadge level={breach.evaluation?.level} />
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-col gap-1">
                      {breach.data.status !== 'closed' && breach.controllerDeadline && (
                        <Countdown deadline={breach.controllerDeadline} doneAt={breach.cnilNotifiedAt} label={t('dashboard.deadlineCnil')} />
                      )}
                      {breach.data.status !== 'closed' &&
                        breach.processorDeadlines.filter((deadline) => deadline.deadline).map((deadline) => (
                          <Countdown
                            key={deadline.clientId}
                            deadline={deadline.deadline}
                            doneAt={deadline.alertedAt}
                            label={`${t('dashboard.deadlineClient')} · ${deadline.clientName ?? shortId(deadline.clientId, 6)}`}
                          />
                        ))}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <BreachStatusBadge status={breach.data.status ?? 'open'} />
                  </td>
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
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t('breaches.create')}</DialogTitle>
            <DialogDescription>{t('breaches.subtitle')}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            <DateTimeField
              id="new-breach-awareness"
              label={t('breaches.newAwareness')}
              value={awarenessAt}
              onChange={setAwarenessAt}
            />
            <TextAreaField
              id="new-breach-description"
              label={t('breaches.newDescription')}
              value={description}
              onChange={setDescription}
              rows={3}
            />
            <p className="text-xs text-amber-900">{t('breach.minimisation')}</p>
          </div>
          {createError && <ErrorState error={createError} />}
          <DialogFooter>
            <Button type="button" variant="outline" className="rounded-full" onClick={() => setCreateOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="button" className="rounded-full" onClick={create} disabled={busy}>
              {busy ? t('common.saving') : t('common.create')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
