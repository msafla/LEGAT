import { Scale, ShieldAlert, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { ObligationStatusBadge } from '@/components/badges';
import { TextAreaField } from '@/components/fields';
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
import { api, exportUrl } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { useApp } from '@/lib/store';
import type { ObligationDto } from '@/lib/types';
import { useAsync } from '@/lib/use-async';

export function ObligationsPage() {
  const { t, lang } = useI18n();
  const { currentOrg } = useApp();
  const orgId = currentOrg?.id;
  const { data, error, loading, reload } = useAsync(
    () => (orgId ? api.listObligations(orgId) : Promise.resolve(null)),
    [orgId],
  );

  const [overrideTarget, setOverrideTarget] = useState<ObligationDto | null>(null);
  const [justification, setJustification] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<Error | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (!orgId) {
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title={t('obligations.title')} />
        <EmptyState title={t('org.none')} />
      </div>
    );
  }
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  // What needs an action first, then what applies, then the rest.
  const rank = (item: ObligationDto) => (item.alerts.length > 0 && !item.overridden ? 0 : item.status === 'to_verify' ? 1 : item.status === 'applicable' ? 2 : 3);
  const obligations = [...(data ?? [])].sort((a, b) => rank(a) - rank(b));

  const withdrawOverride = async (obligation: ObligationDto) => {
    if (!obligation.override) return;
    setBusy(true);
    setActionError(null);
    try {
      await api.clearObligationOverride(orgId, obligation.id, { revision: obligation.override.revision });
      setNotice(t('obligations.overrideWithdrawn'));
      reload();
    } catch (cause) {
      setActionError(asError(cause));
    } finally {
      setBusy(false);
    }
  };

  const submitOverride = async () => {
    if (!overrideTarget) return;
    setBusy(true);
    setActionError(null);
    try {
      await api.overrideObligation(orgId, overrideTarget.id, {
        obligation: overrideTarget.id,
        justification: justification.trim(),
      });
      setOverrideTarget(null);
      setJustification('');
      setNotice(t('obligations.overridden_ok'));
      reload();
    } catch (cause) {
      setActionError(asError(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('obligations.title')}
        description={t('obligations.subtitle')}
        actions={
          <a
            href={exportUrl(`/orgs/${orgId}/obligations/export`, { format: 'pdf', language: lang })}
            className="inline-flex items-center rounded-full border border-border-brand bg-surface px-4 py-2 text-sm font-medium text-brand-primary hover:bg-surface-soft"
          >
            {t('obligations.export')}
          </a>
        }
      />
      {notice && <Notice tone="success">{notice}</Notice>}
      {actionError && !overrideTarget && <ErrorState error={actionError} />}

      {obligations.length === 0 ? (
        <EmptyState title={t('obligations.empty')} icon={<Scale className="size-8" />} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {obligations.map((obligation) => (
            <article key={obligation.id} className="panel flex flex-col gap-3 p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h2 className="text-base font-medium">{obligation.label}</h2>
                <ObligationStatusBadge status={obligation.status} alerts={obligation.alerts.length} />
              </div>
              <p className="text-xs text-text-secondary">
                {t('obligations.article')} {obligation.article}
                {obligation.overridden && (
                  <span className="ml-2 rounded-full border border-brand-primary/30 bg-surface-soft px-2 py-0.5 text-brand-primary">
                    {t('obligations.overridden')}
                  </span>
                )}
              </p>
              <div className="text-sm">
                <h3 className="text-xs font-medium text-text-secondary">{t('obligations.reasoning')}</h3>
                <p className="mt-1 max-w-prose">{obligation.reasoning}</p>
              </div>
              {obligation.alerts.length > 0 && (
                <div className="text-sm">
                  <h3 className="flex items-center gap-1 text-xs font-medium text-amber-800">
                    <ShieldAlert className="size-3.5" aria-hidden="true" />
                    {t('obligations.alerts')}
                  </h3>
                  <ul className="mt-1 flex flex-col gap-1">
                    {obligation.alerts.map((alert) => (
                      <li key={alert} className="rounded-md border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs text-amber-900">
                        {alert}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {obligation.override && (
                <div className="rounded-md border border-brand-primary/30 bg-surface-soft p-3 text-sm">
                  <p>« {obligation.override.justification} »</p>
                  <p className="mt-1 text-xs text-text-secondary">
                    {obligation.override.author} · {formatDateTime(obligation.override.at, lang)}
                  </p>
                  <Button type="button" variant="ghost" size="sm" className="mt-2 rounded-full" disabled={busy} onClick={() => void withdrawOverride(obligation)}>
                    <Undo2 className="size-4" aria-hidden="true" />
                    {t('obligations.withdrawOverride')}
                  </Button>
                </div>
              )}
              {obligation.status !== 'not_applicable' && !obligation.overridden && (
                <div className="mt-auto pt-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="rounded-full"
                    onClick={() => {
                      setOverrideTarget(obligation);
                      setJustification('');
                      setActionError(null);
                    }}
                  >
                    {t('obligations.override')}
                  </Button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}

      <Dialog open={overrideTarget !== null} onOpenChange={(open) => !open && setOverrideTarget(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t('obligations.override')}</DialogTitle>
            <DialogDescription>
              {overrideTarget?.label} — {t('obligations.overrideJustification')}
            </DialogDescription>
          </DialogHeader>
          <TextAreaField
            id="override-justification"
            label={t('obligations.overrideJustification')}
            required
            value={justification}
            onChange={(v) => setJustification(v ?? "")}
            rows={4}
          />
          {actionError && <ErrorState error={actionError} />}
          <DialogFooter>
            <Button type="button" variant="outline" className="rounded-full" onClick={() => setOverrideTarget(null)}>
              {t('common.cancel')}
            </Button>
            <Button type="button" className="rounded-full" onClick={submitOverride} disabled={busy || !justification.trim()}>
              {busy ? t('common.saving') : t('common.confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
