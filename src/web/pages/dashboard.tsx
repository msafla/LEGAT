import { AlertTriangle, ArrowRight, Bot, CalendarClock, KeyRound, Scale, ShieldAlert, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { SeverityBadge } from '@/components/badges';
import { Countdown } from '@/components/countdown';
import { EmptyState, ErrorState, Loading, PageHeader } from '@/components/states';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { useApp } from '@/lib/store';
import type { DashboardOrgRow } from '@/lib/types';
import { useAsync } from '@/lib/use-async';

function HeroIndicator({ label, value, href }: { label: string; value: number; href?: string }) {
  const content = (
    <div className="glass-dark flex flex-col gap-1 p-4">
      <span className="tabular text-3xl font-light">{value}</span>
      <span className="text-xs text-white/85">{label}</span>
    </div>
  );
  return href ? <Link to={href} className="block transition-transform hover:-translate-y-0.5">{content}</Link> : content;
}

function OrgSection({ row, defaultOpen }: { row: DashboardOrgRow; defaultOpen: boolean }) {
  const { t, lang } = useI18n();
  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-xl font-light">{row.organisationName}</h2>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Open breaches with countdowns (SPEC §14 violet band content) */}
        <div className="panel flex flex-col gap-3 p-5">
          <h3 className="flex items-center gap-2 font-medium">
            <ShieldAlert className="size-5 text-red-700" aria-hidden="true" />
            {t('dashboard.openBreaches')} ({row.openBreaches.length})
          </h3>
          {row.openBreaches.length === 0 ? (
            <p className="text-sm text-text-secondary">{t('dashboard.noBreaches')}</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {row.openBreaches.map((breach) => (
                <li key={breach.id} className="flex flex-wrap items-center gap-2 rounded-md border border-border-brand p-3">
                  <Link
                    to={`/breaches/${breach.id}`}
                    className="font-medium text-brand-primary underline-offset-2 hover:underline"
                  >
                    <code className="text-xs">{breach.id}</code>
                  </Link>
                  <SeverityBadge level={breach.severity as never} />
                  {breach.controllerDeadline && (
                    <Countdown deadline={breach.controllerDeadline} label={t('dashboard.deadlineCnil')} />
                  )}
                  {breach.processorDeadlines.map((deadline) => (
                    <Countdown
                      key={deadline.clientId}
                      deadline={deadline.deadline}
                      label={`${t('dashboard.deadlineClient')} ${deadline.hours ?? ''}h`}
                    />
                  ))}
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Obligation alerts */}
        <div className="panel flex flex-col gap-3 p-5">
          <h3 className="flex items-center gap-2 font-medium">
            <Scale className="size-5 text-brand-primary" aria-hidden="true" />
            {t('dashboard.obligationAlerts')} ({row.obligationAlerts.length})
          </h3>
          {row.obligationAlerts.length === 0 ? (
            <p className="text-sm text-text-secondary">{t('dashboard.noAlerts')}</p>
          ) : (
            <ul className="flex flex-col gap-1.5 text-sm">
              {row.obligationAlerts.map((item) => (
                <li key={`${item.obligation}-${item.alert}`} className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-700" aria-hidden="true" />
                  <span>
                    <code className="rounded bg-surface-soft px-1 text-xs">{item.obligation}</code> — {item.alert}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <Link to="/obligations" className="mt-auto inline-flex items-center gap-1 text-sm font-medium text-brand-primary hover:underline">
            {t('dashboard.viewAll')}
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="panel flex flex-col gap-2 p-5">
          <h3 className="flex items-center gap-2 text-sm font-medium">
            <CalendarClock className="size-4 text-amber-700" aria-hidden="true" />
            {t('dashboard.recordsToReview')}
          </h3>
          <p className="tabular text-2xl font-light">{row.recordsToReview.length}</p>
          {row.recordsToReview.length > 0 && (
            <p className="flex flex-wrap gap-1">
              {row.recordsToReview.map((id) => (
                <code key={id} className="rounded bg-surface-soft px-1.5 py-0.5 text-xs">
                  {id}
                </code>
              ))}
            </p>
          )}
          <Link to="/records/controller" className="mt-auto inline-flex items-center gap-1 text-sm font-medium text-brand-primary hover:underline">
            {t('nav.records')}
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>

        <div className="panel flex flex-col gap-2 p-5">
          <h3 className="flex items-center gap-2 text-sm font-medium">
            <Bot className="size-4 text-brand-primary" aria-hidden="true" />
            {t('dashboard.aiUnreviewed')}
          </h3>
          <p className="tabular text-2xl font-light">{row.aiValidatedUnreviewed.length}</p>
          {row.aiValidatedUnreviewed.length > 0 && (
            <p className="flex flex-wrap gap-1">
              {row.aiValidatedUnreviewed.map((id) => (
                <code key={id} className="rounded bg-surface-soft px-1.5 py-0.5 text-xs">
                  {id}
                </code>
              ))}
            </p>
          )}
        </div>

        <div className="panel flex flex-col gap-2 p-5">
          <h3 className="flex items-center gap-2 text-sm font-medium">
            <Scale className="size-4 text-brand-primary" aria-hidden="true" />
            {t('dashboard.dpiaRequired')}
          </h3>
          <p className="tabular text-2xl font-light">{row.dpiaRequiredUnreferenced.length}</p>
          {row.dpiaRequiredUnreferenced.length > 0 && (
            <ul className="flex flex-col gap-1 text-xs text-text-secondary">
              {row.dpiaRequiredUnreferenced.map((alert) => (
                <li key={alert}>{alert}</li>
              ))}
            </ul>
          )}
        </div>

        <div className="panel flex flex-col gap-2 p-5">
          <h3 className="flex items-center gap-2 text-sm font-medium">
            <Bot className="size-4 text-brand-primary" aria-hidden="true" />
            {t('dashboard.pendingProposals')}
          </h3>
          <p className="tabular text-2xl font-light">{row.pendingProposals}</p>
          <Link to="/keys" className="mt-auto inline-flex items-center gap-1 text-sm font-medium text-brand-primary hover:underline">
            {t('dashboard.viewAll')}
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>

        <div className="panel flex flex-col gap-2 p-5">
          <h3 className="flex items-center gap-2 text-sm font-medium">
            <KeyRound className="size-4 text-amber-700" aria-hidden="true" />
            {t('dashboard.expiringKeys')}
          </h3>
          <p className="tabular text-2xl font-light">{row.expiringKeys.length}</p>
          {row.expiringKeys.length > 0 && (
            <ul className="flex flex-col gap-1 text-xs text-text-secondary">
              {row.expiringKeys.map((key) => (
                <li key={key.id}>
                  {key.label} — {formatDateTime(key.expiresAt, lang)}
                </li>
              ))}
            </ul>
          )}
          <Link to="/keys" className="mt-auto inline-flex items-center gap-1 text-sm font-medium text-brand-primary hover:underline">
            {t('dashboard.viewAll')}
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>

        <div className="panel flex flex-col gap-2 p-5">
          <h3 className="flex items-center gap-2 text-sm font-medium">
            <Trash2 className="size-4 text-text-secondary" aria-hidden="true" />
            {t('dashboard.retentionCandidates')}
          </h3>
          <p className="tabular text-2xl font-light">{row.retentionCandidates.length}</p>
          <Link to="/retention" className="mt-auto inline-flex items-center gap-1 text-sm font-medium text-brand-primary hover:underline">
            {t('dashboard.viewAll')}
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>
      </div>

      <div className="panel flex items-center gap-4 p-5">
        <div className="flex-1">
          <h3 className="text-sm font-medium">{t('dashboard.completeness')}</h3>
          <div
            className="mt-2 h-2 w-full overflow-hidden rounded-full bg-surface-soft"
            role="progressbar"
            aria-valuenow={row.registerCompleteness}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={t('dashboard.completeness')}
          >
            <div className="h-full rounded-full bg-brand-primary transition-[width] duration-200" style={{ width: `${row.registerCompleteness}%` }} />
          </div>
        </div>
        <span className="tabular text-2xl font-light text-brand-primary">{row.registerCompleteness}%</span>
      </div>
      {defaultOpen && row.openBreaches.length > 0 && <span className="sr-only">{t('dashboard.openBreaches')}</span>}
    </section>
  );
}

export function DashboardPage() {
  const { t, lang } = useI18n();
  const { instance, currentOrg } = useApp();
  const multiple = instance?.mode === 'multiple';
  const orgId = multiple ? undefined : (currentOrg?.id ?? undefined);

  const { data, error, loading, reload } = useAsync(
    () => api.getDashboard(orgId),
    [orgId, multiple],
  );

  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('dashboard.title')} description={t('dashboard.subtitle')} />

      <div className="hero-band p-6 md:p-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm text-white/80">{t('app.taglineShort')}</p>
            <p className="mt-1 text-xs text-white/70">
              {t('dashboard.generatedAt')} {formatDateTime(data.generatedAt, lang)} · {t('common.contentVersion')} {data.contentVersion}
            </p>
          </div>
        </div>
        <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
          <HeroIndicator label={t('dashboard.openBreaches')} value={data.totals.openBreaches} href="/breaches" />
          <HeroIndicator label={t('dashboard.obligationAlerts')} value={data.totals.obligationAlerts} href="/obligations" />
          <HeroIndicator label={t('dashboard.recordsToReview')} value={data.totals.recordsToReview} href="/records/controller" />
          <HeroIndicator label={t('dashboard.pendingProposals')} value={data.totals.pendingProposals} href="/keys" />
        </div>
      </div>

      {data.organisations.length === 0 ? (
        <EmptyState title={t('dashboard.emptyOrg')} />
      ) : (
        data.organisations.map((row) => <OrgSection key={row.orgId} row={row} defaultOpen={false} />)
      )}
    </div>
  );
}
