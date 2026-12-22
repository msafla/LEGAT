import { AlertTriangle, ArrowRight, Bot, CalendarClock, CheckCircle2, KeyRound, Scale, ShieldAlert, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { SeverityBadge } from '@/components/badges';
import { Countdown } from '@/components/countdown';
import { EmptyState, ErrorState, Loading, useDocumentTitle } from '@/components/states';
import { api } from '@/lib/api';
import { formatDateTime, shortId } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { useApp } from '@/lib/store';
import type { DashboardOrgRow, DashboardRecordRef, SeverityLevel } from '@/lib/types';
import { useAsync } from '@/lib/use-async';

const MAX_ALERTS = 6;
const MAX_LINKS = 4;

function HeroIndicator({ label, value, href }: { label: string; value: number; href: string }) {
  return (
    <Link to={href} className="glass-dark flex flex-col gap-1 p-4 transition-transform hover:-translate-y-0.5">
      <span className="tabular text-3xl font-light">{value}</span>
      <span className="text-xs text-white/85">{label}</span>
    </Link>
  );
}

function SeeAll({ to, onOpen }: { to: string; onOpen: () => void }) {
  const { t } = useI18n();
  return (
    <Link to={to} onClick={onOpen} className="mt-auto inline-flex items-center gap-1 pt-1 text-sm font-medium text-brand-primary hover:underline">
      {t('dashboard.viewAll')}
      <ArrowRight className="size-4" aria-hidden="true" />
    </Link>
  );
}

function RecordLinks({ records, onOpen }: { records: DashboardRecordRef[]; onOpen: () => void }) {
  const { t } = useI18n();
  return (
    <ul className="flex flex-col gap-1 text-sm">
      {records.slice(0, MAX_LINKS).map((record) => (
        <li key={record.id}>
          <Link to={`/records/${record.kind}/${record.id}`} onClick={onOpen} className="text-brand-primary underline-offset-2 hover:underline">
            {record.name ?? shortId(record.id)}
          </Link>
        </li>
      ))}
      {records.length > MAX_LINKS && (
        <li className="text-xs text-text-secondary">
          + {records.length - MAX_LINKS} {t('dashboard.more')}
        </li>
      )}
    </ul>
  );
}

type Task = { key: string; label: string; count: number; icon: ReactNode; body?: ReactNode; to: string };

function OrgSection({ row, showName }: { row: DashboardOrgRow; showName: boolean }) {
  const { t, lang } = useI18n();
  const { selectOrg } = useApp();
  // Every link of this section opens a page of this organisation.
  const onOpen = () => selectOrg(row.orgId);
  const visible = (section: DashboardOrgRow['hiddenSections'][number]) => !row.hiddenSections.includes(section);
  const recordsVisible = visible('controllerRecords') || visible('processorRecords');
  const recordsHome = row.recordsToReview[0]?.kind ?? 'controller';

  const tasks: Task[] = [
    ...(recordsVisible
      ? [
          {
            key: 'review',
            label: t('dashboard.recordsToReview'),
            count: row.recordsToReview.length,
            icon: <CalendarClock className="size-4 text-amber-700" aria-hidden="true" />,
            body: <RecordLinks records={row.recordsToReview} onOpen={onOpen} />,
            to: `/records/${recordsHome}`,
          },
          {
            key: 'ai',
            label: t('dashboard.aiUnreviewed'),
            count: row.aiValidatedUnreviewed.length,
            icon: <Bot className="size-4 text-brand-primary" aria-hidden="true" />,
            body: <RecordLinks records={row.aiValidatedUnreviewed} onOpen={onOpen} />,
            to: `/records/${row.aiValidatedUnreviewed[0]?.kind ?? 'controller'}`,
          },
        ]
      : []),
    ...(visible('proposals')
      ? [
          {
            key: 'proposals',
            label: t('dashboard.pendingProposals'),
            count: row.pendingProposals,
            icon: <Bot className="size-4 text-brand-primary" aria-hidden="true" />,
            to: '/keys?tab=proposals',
          },
        ]
      : []),
    ...(visible('keys')
      ? [
          {
            key: 'keys',
            label: t('dashboard.expiringKeys'),
            count: row.expiringKeys.length,
            icon: <KeyRound className="size-4 text-amber-700" aria-hidden="true" />,
            body: (
              <ul className="flex flex-col gap-1 text-sm">
                {row.expiringKeys.slice(0, MAX_LINKS).map((key) => (
                  <li key={key.id}>
                    {key.label} <span className="text-xs text-text-secondary">({formatDateTime(key.expiresAt, lang)})</span>
                  </li>
                ))}
              </ul>
            ),
            to: '/keys',
          },
        ]
      : []),
    ...(visible('retention')
      ? [
          {
            key: 'retention',
            label: t('dashboard.retentionCandidates'),
            count: row.retentionCandidates.length,
            icon: <Trash2 className="size-4 text-text-secondary" aria-hidden="true" />,
            to: '/retention',
          },
        ]
      : []),
  ];
  const active = tasks.filter((task) => task.count > 0);
  const clear = tasks.filter((task) => task.count === 0);
  const incomplete = row.completeness.filter((item) => item.missing > 0).sort((a, b) => b.missing - a.missing);

  return (
    <section className="flex flex-col gap-4">
      {showName && <h2 className="text-xl font-light">{row.organisationName}</h2>}

      <div className="grid gap-4 lg:grid-cols-2">
        {visible('breaches') && (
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
                  <li key={breach.id} className="flex flex-col gap-2 rounded-md border border-border-brand p-3">
                    <div className="flex items-start justify-between gap-2">
                      <Link
                        to={`/breaches/${breach.id}`}
                        onClick={onOpen}
                        className="line-clamp-2 font-medium text-brand-primary underline-offset-2 hover:underline"
                      >
                        {breach.description ?? `${t('dashboard.breachWithoutDescription')} (${shortId(breach.id)})`}
                      </Link>
                      <SeverityBadge level={breach.severity as SeverityLevel | null} />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {breach.controllerDeadline && (
                        <Countdown deadline={breach.controllerDeadline} doneAt={breach.cnilNotifiedAt} label={t('dashboard.deadlineCnil')} />
                      )}
                      {breach.processorDeadlines.map(
                        (deadline) =>
                          deadline.deadline && (
                            <Countdown
                              key={deadline.clientId}
                              deadline={deadline.deadline}
                              doneAt={deadline.alertedAt}
                              label={`${deadline.clientName ?? t('dashboard.deadlineClient')} (${deadline.hours ?? '?'} h)`}
                            />
                          ),
                      )}
                      {!breach.controllerDeadline && breach.processorDeadlines.length === 0 && (
                        <span className="text-xs text-text-secondary">{t('breach.deadlines.none')}</span>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {visible('obligations') && (
          <div className="panel flex flex-col gap-3 p-5">
            <h3 className="flex items-center gap-2 font-medium">
              <Scale className="size-5 text-brand-primary" aria-hidden="true" />
              {t('dashboard.obligationAlerts')} ({row.obligationAlerts.length})
            </h3>
            {row.obligationAlerts.length === 0 ? (
              <p className="text-sm text-text-secondary">{t('dashboard.noAlerts')}</p>
            ) : (
              <ul className="flex flex-col gap-2.5 text-sm">
                {row.obligationAlerts.slice(0, MAX_ALERTS).map((item) => (
                  <li key={`${item.obligation}-${item.alert}`} className="flex items-start gap-2">
                    <AlertTriangle className="mt-1 size-4 shrink-0 text-amber-700" aria-hidden="true" />
                    <span>
                      <span className="block">{item.alert}</span>
                      <span className="block text-xs text-text-secondary">
                        {item.label} · {t('common.art')} {item.article}
                      </span>
                    </span>
                  </li>
                ))}
                {row.obligationAlerts.length > MAX_ALERTS && (
                  <li className="pl-6 text-xs text-text-secondary">
                    + {row.obligationAlerts.length - MAX_ALERTS} {t('dashboard.more')}
                  </li>
                )}
              </ul>
            )}
            <SeeAll to="/obligations" onOpen={onOpen} />
          </div>
        )}
      </div>

      {active.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {active.map((task) => (
            <div key={task.key} className="panel flex flex-col gap-2 p-5">
              <h3 className="flex items-center gap-2 text-sm font-medium">
                {task.icon}
                {task.label} ({task.count})
              </h3>
              {task.body}
              <SeeAll to={task.to} onOpen={onOpen} />
            </div>
          ))}
        </div>
      )}
      {clear.length > 0 && (
        <p className="flex items-start gap-2 text-sm text-text-secondary">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-700" aria-hidden="true" />
          <span>
            {t('dashboard.nothingFor')} {clear.map((task) => task.label).join(' · ')}
          </span>
        </p>
      )}

      {recordsVisible && row.registerCompleteness !== null && (
        <div className="panel flex flex-col gap-4 p-5 md:flex-row md:items-start">
          <div className="flex-1">
            <h3 className="flex items-baseline justify-between text-sm font-medium">
              {t('dashboard.completeness')}
              <span className="tabular text-2xl font-light text-brand-primary">{row.registerCompleteness} %</span>
            </h3>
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
          {incomplete.length > 0 && (
            <div className="md:w-1/2">
              <h4 className="text-sm font-medium">{t('dashboard.toComplete')}</h4>
              <ul className="mt-1 flex flex-col gap-1 text-sm">
                {incomplete.slice(0, MAX_LINKS).map((record) => (
                  <li key={record.id} className="flex items-baseline justify-between gap-3">
                    <Link to={`/records/${record.kind}/${record.id}`} onClick={onOpen} className="text-brand-primary underline-offset-2 hover:underline">
                      {record.name ?? shortId(record.id)}
                    </Link>
                    <span className="tabular shrink-0 text-xs text-amber-800">
                      {record.missing} {t('records.col.missing')}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      {recordsVisible && row.registerCompleteness === null && (
        <EmptyState
          title={t('dashboard.emptyRegister')}
          description={t('dashboard.emptyRegisterHint')}
          action={
            <Link to="/records/controller" onClick={onOpen} className="inline-flex items-center gap-1 font-medium text-brand-primary hover:underline">
              {t('records.create')}
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          }
        />
      )}
    </section>
  );
}

export function DashboardPage() {
  const { t, lang } = useI18n();
  const { instance, currentOrg } = useApp();
  const multiple = instance?.mode === 'multiple';
  const orgId = multiple ? undefined : (currentOrg?.id ?? undefined);

  const { data, error, loading, reload } = useAsync(() => api.getDashboard(orgId), [orgId, multiple]);

  useDocumentTitle(t('dashboard.title'));

  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;

  // The selected organisation comes first; the others keep the server order.
  const rows = [...data.organisations].sort((a, b) => Number(b.orgId === currentOrg?.id) - Number(a.orgId === currentOrg?.id));

  return (
    <div className="flex flex-col gap-8">
      <div className="hero-band p-6 md:p-8">
        <h1 className="text-3xl font-light text-white">{t('dashboard.title')}</h1>
        <p className="mt-1 text-sm text-white/85">{t('dashboard.subtitle')}</p>
        <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
          <HeroIndicator label={t('dashboard.openBreaches')} value={data.totals.openBreaches} href="/breaches" />
          <HeroIndicator label={t('dashboard.obligationAlerts')} value={data.totals.obligationAlerts} href="/obligations" />
          <HeroIndicator label={t('dashboard.recordsToReview')} value={data.totals.recordsToReview} href="/records/controller" />
          <HeroIndicator label={t('dashboard.pendingProposals')} value={data.totals.pendingProposals} href="/keys?tab=proposals" />
        </div>
      </div>

      {rows.length === 0 ? (
        <EmptyState title={t('dashboard.emptyOrg')} />
      ) : (
        rows.map((row) => <OrgSection key={row.orgId} row={row} showName={multiple || rows.length > 1} />)
      )}

      <p className="text-xs text-text-secondary">
        {t('dashboard.generatedAt')} {formatDateTime(data.generatedAt, lang)} · {t('common.contentVersion')} {data.contentVersion}
      </p>
    </div>
  );
}
