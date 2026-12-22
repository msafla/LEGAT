import { ArrowLeft, Save, ShieldAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AiPastePanel, PrepareForAiButton } from '@/components/ai';
import { AlertsPanel } from '@/components/breach-alerts';
import { NotificationsPanel } from '@/components/breach-notifications';
import { BreachStatusBadge, SeverityBadge } from '@/components/badges';
import { Countdown } from '@/components/countdown';
import {
  CheckboxField,
  DateTimeField,
  NumberField,
  SelectField,
  StringListField,
  TextAreaField,
  TextField,
} from '@/components/fields';
import { GuidancePanel, HelpField } from '@/components/guidance';
import { ClientCountsEditor } from '@/components/record-editors';
import { ErrorState, Loading, Notice } from '@/components/states';
import { asError, useDocumentTitle } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api, exportUrl, listAll, RevisionConflictError } from '@/lib/api';
import { formatDateTime, shortId } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { useApp } from '@/lib/store';
import type { RecordDto } from '@/lib/types';
import { chronologyLabel } from '../../shared/breach-labels';
import type { BreachData } from '../../shared/gdpr';
import { useAsync, useLeaveWarning } from '@/lib/use-async';
import { cn } from '@/lib/utils';

const text = (value: string | undefined): string | undefined => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
};
const arr = <T,>(value: T[] | undefined): T[] | undefined => (value && value.length > 0 ? value : undefined);

const NATURES = ['confidentiality', 'integrity', 'availability'] as const;
const CIRCUMSTANCES = [
  'lost_equipment',
  'unwanted_publication',
  'wrong_recipient',
  'hacking',
  'malware',
  'internal_error',
  'other',
] as const;
const DPC_CATEGORIES = ['simple', 'behavioral', 'financial', 'sensitive'] as const;
const EI_LEVELS = ['negligible', 'limited', 'significant', 'maximum'] as const;
const CB_VALUES = [
  { value: '0', key: 'enisa.cb.none' },
  { value: '0.25', key: 'enisa.cb.low' },
  { value: '0.5', key: 'enisa.cb.high' },
] as const;
const EXCEPTIONS = ['unintelligible', 'risk_removed', 'disproportionate_effort'] as const;

function RecordMultiSelect({
  label,
  records,
  selected,
  onChange,
}: {
  label: string;
  records: RecordDto[];
  selected: string[] | undefined;
  onChange: (ids: string[] | undefined) => void;
}) {
  const { t } = useI18n();
  const selectedIds = new Set(selected ?? []);
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="text-sm font-medium">{label}</legend>
      {records.length === 0 ? (
        <p className="text-sm text-text-secondary">{t('records.empty')}</p>
      ) : (
        <ul className="grid max-h-56 gap-1.5 overflow-y-auto sm:grid-cols-2">
          {records.map((record) => (
            <li key={record.id}>
              <label className="flex cursor-pointer items-center gap-2 rounded-md border border-border-brand bg-surface px-3 py-2 text-sm hover:bg-surface-soft">
                <input
                  type="checkbox"
                  className="size-4"
                  checked={selectedIds.has(record.id)}
                  onChange={(event) => {
                    const next = new Set(selectedIds);
                    if (event.target.checked) next.add(record.id);
                    else next.delete(record.id);
                    onChange(next.size > 0 ? [...next] : undefined);
                  }}
                />
                <span className="flex-1 truncate">{record.data.name ?? shortId(record.id)}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </fieldset>
  );
}

function CheckboxGroup({
  legend,
  options,
  selected,
  onChange,
  labelPrefix,
}: {
  legend: string;
  options: readonly string[];
  selected: string[] | undefined;
  onChange: (values: string[] | undefined) => void;
  labelPrefix: string;
}) {
  const { t } = useI18n();
  const selectedSet = new Set(selected ?? []);
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="text-sm font-medium">{legend}</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {options.map((option) => (
          <CheckboxField
            key={option}
            id={`${labelPrefix}-${option}`}
            label={t(`${labelPrefix}.${option}` as never)}
            checked={selectedSet.has(option)}
            onChange={(checked) => {
              const next = new Set(selectedSet);
              if (checked) next.add(option);
              else next.delete(option);
              onChange(next.size > 0 ? [...next] : undefined);
            }}
          />
        ))}
      </div>
    </fieldset>
  );
}

function breachPayload(data: BreachData): BreachData {
  return {
      ...data,
      description: text(data.description),
      detectionMode: text(data.detectionMode),
      detectedBy: text(data.detectedBy),
      notificationJustification: text(data.notificationJustification),
      communicationJustification: text(data.communicationJustification),
      consequences: text(data.consequences),
      measuresTaken: text(data.measuresTaken),
      measuresPlanned: text(data.measuresPlanned),
      controllerRecordIds: arr(data.controllerRecordIds),
      processorRecordIds: arr(data.processorRecordIds),
      nature: arr(data.nature),
      circumstances: arr(data.circumstances),
      otherMemberStates: arr(data.otherMemberStates),
    };
}

export function BreachEditPage() {
  const { id } = useParams();
  const { t, lang } = useI18n();
  const { currentOrg } = useApp();
  const orgId = currentOrg?.id;

  const breachQuery = useAsync(
    () => (orgId && id ? api.getBreach(orgId, id) : Promise.resolve(null)),
    [orgId, id],
  );
  const controllerRecordsQuery = useAsync(
    () => (orgId ? listAll((query) => api.listRecords(orgId, 'controller', query)) : Promise.resolve(null)),
    [orgId],
  );
  const processorRecordsQuery = useAsync(
    () => (orgId ? listAll((query) => api.listRecords(orgId, 'processor', query)) : Promise.resolve(null)),
    [orgId],
  );
  const partiesQuery = useAsync(
    () => (orgId ? listAll((query) => api.listParties(orgId, query)) : Promise.resolve(null)),
    [orgId],
  );
  const breach = breachQuery.data;
  const eventsQuery = useAsync(
    () => (orgId && id ? api.listBreachEvents(orgId, id) : Promise.resolve(null)),
    [orgId, id, breach?.revision],
  );

  const [form, setForm] = useState<BreachData | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<Error | null>(null);
  const [eventLabel, setEventLabel] = useState('');
  const [eventDetails, setEventDetails] = useState<string | undefined>(undefined);
  const [closeReason, setCloseReason] = useState('');

  // Keyed on the revision: a background refresh keeps the edits not saved yet.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    if (breach) setForm(breach.data);
  }, [breach?.id, breach?.revision]);
  useDocumentTitle(breach?.data.description ?? t('nav.breaches'));
  useLeaveWarning(Boolean(breach && form && form !== breach.data));

  if (!orgId || !id) return <ErrorState error={new Error(t('org.none'))} />;
  if (breachQuery.loading) return <Loading />;
  if (breachQuery.error) return <ErrorState error={breachQuery.error} onRetry={breachQuery.reload} />;
  if (!breach || !form) return null;

  const set = <K extends keyof BreachData>(key: K, value: BreachData[K]) => setForm({ ...form, [key]: value });
  const conflict = actionError instanceof RevisionConflictError;

  const run = async (action: string, operation: () => Promise<unknown>, successKey: string) => {
    setBusy(action);
    setActionError(null);
    setNotice(null);
    try {
      await operation();
      setNotice(t(successKey as never));
      breachQuery.reload();
    } catch (cause) {
      setActionError(asError(cause));
      // The edits may be saved although the action was refused: read the breach again.
      if (action !== 'save' && !(cause instanceof RevisionConflictError)) breachQuery.reload();
    } finally {
      setBusy(null);
    }
  };

  const dirty = JSON.stringify(breachPayload(form)) !== JSON.stringify(breachPayload(breach.data));

  /** Saves the pending edits, if any, and returns the revision to act on. */
  const saveEdits = async (): Promise<number> => {
    if (!dirty) return breach.revision;
    const saved = await api.updateBreach(orgId, breach.id, breachPayload(form), { revision: breach.revision });
    return saved.revision;
  };

  const save = () => run('save', saveEdits, 'breach.saved');

  const addEvent = () =>
    run(
      'event',
      async () => {
        const revision = await saveEdits();
        await api.addBreachEvent(orgId, breach.id, { label: eventLabel.trim(), details: text(eventDetails) }, { revision });
        setEventLabel('');
        setEventDetails(undefined);
      },
      'timeline.added',
    );

  const closeOrReopen = (mode: 'close' | 'reopen') =>
    run(
      mode,
      async () => {
        const revision = mode === 'close' ? await saveEdits() : breach.revision;
        const body = { reason: closeReason.trim() };
        await (mode === 'close' ? api.closeBreach : api.reopenBreach)(orgId, breach.id, body, { revision });
        setCloseReason('');
      },
      mode === 'close' ? 'breach.closed' : 'breach.reopened',
    );

  const evaluation = breach.evaluation;
  const isClosed = breach.data.status === 'closed';
  const title = breach.data.description ?? shortId(breach.id);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link to="/breaches" className="inline-flex items-center gap-1 text-sm text-text-secondary hover:text-brand-primary">
          <ArrowLeft className="size-4" aria-hidden="true" />
          {t('breach.back')}
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="max-w-3xl text-3xl leading-tight font-light">{title}</h1>
          <BreachStatusBadge status={breach.data.status ?? 'open'} />
          <SeverityBadge level={evaluation?.level} />
        </div>
        <p className="mt-1 text-sm text-text-secondary">
          {t('common.revision')} {breach.revision} · {t('common.updatedAt')} {formatDateTime(breach.updatedAt, lang)} ·{' '}
          <a
            href={exportUrl(`/orgs/${orgId}/breaches/${breach.id}/export`, { format: 'pdf', language: lang })}
            className="font-medium text-brand-primary underline-offset-2 hover:underline"
          >
            {t('breach.export')}
          </a>
        </p>
      </div>

      {/* Countdowns (SPEC §8.2) */}
      <section aria-label={t('breach.deadlines.title')} className="hero-band flex flex-wrap items-center gap-3 p-4">
        <span className="flex items-center gap-2 text-sm font-medium text-white">
          <ShieldAlert className="size-4 text-brand-accent" aria-hidden="true" />
          {t('breach.deadlines.title')}
        </span>
        {!isClosed && breach.controllerDeadline && (
          <Countdown deadline={breach.controllerDeadline} doneAt={breach.cnilNotifiedAt} label={t('breach.deadlines.controller')} className="border-white/30 bg-white/10 text-white" />
        )}
        {!isClosed &&
          breach.processorDeadlines.map((deadline) =>
            deadline.deadline ? (
              <Countdown
                key={deadline.clientId}
                deadline={deadline.deadline}
                doneAt={deadline.alertedAt}
                label={`${t('breach.deadlines.processor')} · ${deadline.clientName ?? shortId(deadline.clientId, 6)} (${deadline.hours ?? '?'} h)`}
                className="border-white/30 bg-white/10 text-white"
              />
            ) : (
              <span key={deadline.clientId} className="rounded-full border border-white/30 bg-white/10 px-3 py-1 text-xs text-white">
                {deadline.clientName ? `${deadline.clientName} · ` : ''}
                {t('breach.deadlines.bestEfforts')}
              </span>
            ),
          )}
        {!isClosed && !breach.controllerDeadline && breach.processorDeadlines.length === 0 && (
          <span className="text-xs text-white/80">{t('breach.deadlines.none')}</span>
        )}
        {breach.data.importedFromAlert && <span className="text-xs text-white/80">{t('breach.deadlines.imported')}</span>}
      </section>

      <fieldset className="flex min-w-0 flex-wrap gap-2">
        <legend className="sr-only">{t('common.actions')}</legend>
        <Button type="button" className="rounded-full" onClick={save} disabled={busy !== null || isClosed}>
          <Save className="size-4" aria-hidden="true" />
          {busy === 'save' ? t('common.saving') : t('common.save')}
        </Button>
        <PrepareForAiButton orgId={orgId} targetType="breach" targetId={breach.id} currentData={form} />
      </fieldset>

      {dirty && !isClosed && <Notice tone="warning">{t('common.unsaved')}</Notice>}
      {notice && !dirty && <Notice tone="success">{notice}</Notice>}
      {actionError && <ErrorState error={actionError} onRetry={conflict ? breachQuery.reload : undefined} />}
      {conflict && <Notice tone="warning">{t('record.conflict')}</Notice>}

      <Tabs defaultValue="qualification">
        <TabsList className="h-auto flex-wrap justify-start rounded-full">
          <TabsTrigger value="qualification" className="rounded-full">{t('breach.tabs.qualification')}</TabsTrigger>
          <TabsTrigger value="evaluation" className="rounded-full">{t('breach.tabs.evaluation')}</TabsTrigger>
          <TabsTrigger value="decisions" className="rounded-full">{t('breach.tabs.decisions')}</TabsTrigger>
          <TabsTrigger value="timeline" className="rounded-full">{t('breach.tabs.timeline')}</TabsTrigger>
          <TabsTrigger value="notification" className="rounded-full">{t('breach.tabs.notification')}</TabsTrigger>
          <TabsTrigger value="alerts" className="rounded-full">{t('breach.tabs.alerts')}</TabsTrigger>
        </TabsList>

        {/* ------------------------------------------------ Qualification */}
        <TabsContent value="qualification" className="mt-4">
          <div className="panel grid gap-4 p-5 sm:grid-cols-2">
            <HelpField field="awarenessAt">
              <DateTimeField id="br-awareness" label={t('breach.field.awarenessAt')} value={form.awarenessAt} onChange={(v) => set('awarenessAt', v)} />
            </HelpField>
            <TextField id="br-detection" label={t('breach.field.detectionMode')} value={form.detectionMode} onChange={(v) => set('detectionMode', v)} />
            <TextField id="br-detectedby" label={t('breach.field.detectedBy')} value={form.detectedBy} onChange={(v) => set('detectedBy', v)} />
            <DateTimeField id="br-started" label={t('breach.field.startedAt')} value={form.startedAt} onChange={(v) => set('startedAt', v)} />
            <DateTimeField id="br-ended" label={t('breach.field.endedAt')} value={form.endedAt} onChange={(v) => set('endedAt', v)} />
            <CheckboxField id="br-ongoing" label={t('breach.field.ongoing')} checked={form.ongoing} onChange={(v) => set('ongoing', v)} />
            <div className="sm:col-span-2">
              <HelpField field="description">
                <TextAreaField id="br-description" label={t('breach.field.description')} value={form.description} onChange={(v) => set('description', v)} rows={3} />
              </HelpField>
            </div>
            <div className="sm:col-span-2">
              <HelpField field="nature">
                <CheckboxGroup
                legend={t('breach.field.nature')}
                options={NATURES}
                selected={form.nature}
                onChange={(v) => set('nature', v as BreachData['nature'])}
                labelPrefix="breach.nature"
              />
              </HelpField>
            </div>
            <div className="sm:col-span-2">
              <HelpField field="circumstances">
                <CheckboxGroup
                legend={t('breach.field.circumstances')}
                options={CIRCUMSTANCES}
                selected={form.circumstances}
                onChange={(v) => set('circumstances', v as BreachData['circumstances'])}
                labelPrefix="breach.circumstance"
              />
              </HelpField>
            </div>
            <SelectField
              id="br-origin"
              label={t('breach.field.origin')}
              value={form.origin}
              onChange={(v) => set('origin', v as BreachData['origin'])}
              options={(['internal', 'external', 'unknown'] as const).map((value) => ({ value, label: t(`breach.origin.${value}`) }))}
            />
            <SelectField
              id="br-origin-intent"
              label={t('breach.field.originIntent')}
              value={form.originIntent}
              onChange={(v) => set('originIntent', v as BreachData['originIntent'])}
              options={(['accidental', 'malicious', 'unknown'] as const).map((value) => ({ value, label: t(`breach.originIntent.${value}`) }))}
            />
            <div className="sm:col-span-2">
              <RecordMultiSelect
                label={t('breach.field.controllerRecords')}
                records={controllerRecordsQuery.data ?? []}
                selected={form.controllerRecordIds}
                onChange={(v) => set('controllerRecordIds', v)}
              />
            </div>
            <div className="sm:col-span-2">
              <RecordMultiSelect
                label={t('breach.field.processorRecords')}
                records={processorRecordsQuery.data ?? []}
                selected={form.processorRecordIds}
                onChange={(v) => set('processorRecordIds', v)}
              />
            </div>
            <NumberField id="br-people" label={t('breach.field.affectedPeopleCount')} value={form.affectedPeopleCount} onChange={(v) => set('affectedPeopleCount', v)} min={0} />
            <NumberField id="br-records" label={t('breach.field.affectedRecordCount')} value={form.affectedRecordCount} onChange={(v) => set('affectedRecordCount', v)} min={0} />
            <div className="sm:col-span-2">
              <ClientCountsEditor
                value={form.clientCounts}
                clients={(partiesQuery.data ?? []).filter((party) => party.types.includes('client'))}
                onChange={(v) => set('clientCounts', v)}
              />
            </div>
            <div className="sm:col-span-2">
              <StringListField
                id="br-member-states"
                label={t('breach.field.otherMemberStates')}
                value={form.otherMemberStates}
                onChange={(v) => set('otherMemberStates', v)}
                rows={2}
              />
            </div>
            <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 sm:col-span-2">
              {t('breach.minimisation')}
            </p>
          </div>
        </TabsContent>

        {/* ------------------------------------------------ ENISA evaluation */}
        <TabsContent value="evaluation" className="mt-4">
          <div className="flex flex-col gap-6">
            <div className="panel flex flex-col gap-4 p-5">
              <div>
                <h2 className="text-lg font-medium">{t('enisa.title')}</h2>
                <p className="mt-1 text-sm text-text-secondary">{t('enisa.subtitle')}</p>
              </div>
              <HelpField field="dpcCategory">
                <CheckboxGroup
                legend={t('enisa.dpc')}
                options={DPC_CATEGORIES}
                selected={form.dpcCategories ?? (form.dpcCategory ? [form.dpcCategory] : undefined)}
                onChange={(v) => set('dpcCategories', v as BreachData['dpcCategories'])}
                labelPrefix="enisa.dpcCategory"
              />
              </HelpField>
              <div className="grid gap-4 sm:grid-cols-2">
                <NumberField id="br-dpc-score" label={t('enisa.dpcScore')} value={form.dpcScore} onChange={(v) => set('dpcScore', v)} min={1} max={4} />
                <HelpField field="eiLevel">
                  <SelectField
                  id="br-ei"
                  label={t('enisa.ei')}
                  value={form.eiLevel}
                  onChange={(v) => set('eiLevel', v as BreachData['eiLevel'])}
                  options={EI_LEVELS.map((value) => ({ value, label: t(`enisa.eiLevel.${value}`) }))}
                />
                </HelpField>
                <SelectField
                  id="br-cb-conf"
                  label={t('enisa.cb.confidentiality')}
                  value={form.cbConfidentiality !== undefined ? String(form.cbConfidentiality) : undefined}
                  onChange={(v) => set('cbConfidentiality', v === undefined ? undefined : (Number(v) as 0 | 0.25 | 0.5))}
                  options={CB_VALUES.map((option) => ({ value: option.value, label: t(option.key) }))}
                />
                <SelectField
                  id="br-cb-int"
                  label={t('enisa.cb.integrity')}
                  value={form.cbIntegrity !== undefined ? String(form.cbIntegrity) : undefined}
                  onChange={(v) => set('cbIntegrity', v === undefined ? undefined : (Number(v) as 0 | 0.25 | 0.5))}
                  options={CB_VALUES.map((option) => ({ value: option.value, label: t(option.key) }))}
                />
                <SelectField
                  id="br-cb-avail"
                  label={t('enisa.cb.availability')}
                  value={form.cbAvailability !== undefined ? String(form.cbAvailability) : undefined}
                  onChange={(v) => set('cbAvailability', v === undefined ? undefined : (Number(v) as 0 | 0.25 | 0.5))}
                  options={CB_VALUES.map((option) => ({ value: option.value, label: t(option.key) }))}
                />
              </div>
              <TextAreaField
                id="br-dpc-justification"
                label={t('enisa.dpcAdjustment')}
                value={form.dpcAdjustmentJustification}
                onChange={(v) => set('dpcAdjustmentJustification', v)}
                rows={2}
              />
              <div className="flex flex-wrap gap-6">
                <CheckboxField id="br-malicious" label={t('enisa.maliciousIntent')} checked={form.maliciousIntent} onChange={(v) => set('maliciousIntent', v)} />
                <CheckboxField id="br-unintelligible" label={t('enisa.unintelligibleData')} checked={form.unintelligibleData} onChange={(v) => set('unintelligibleData', v)} />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <SelectField
                  id="br-severity-override"
                  label={t('enisa.override')}
                  value={form.severityOverride}
                  onChange={(v) => set('severityOverride', v as BreachData['severityOverride'])}
                  options={(['low', 'medium', 'high', 'very_high'] as const).map((value) => ({ value, label: t(`severity.${value}`) }))}
                />
                <TextAreaField
                  id="br-severity-justification"
                  label={t('enisa.overrideJustification')}
                  value={form.severityJustification}
                  onChange={(v) => set('severityJustification', v)}
                  rows={2}
                />
              </div>
            </div>

            <div className={cn('panel flex flex-col gap-3 p-5', evaluation ? 'border-brand-primary/40' : 'border-dashed')}>
              <h2 className="text-lg font-medium">{t('enisa.result')}</h2>
              {evaluation ? (
                <>
                  <p className="tabular font-mono text-sm">{evaluation.formula}</p>
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="text-sm">
                      {t('enisa.score')} : <strong className="tabular">{evaluation.score}</strong>
                    </span>
                    <SeverityBadge level={evaluation.level} />
                  </div>
                  <p className="tabular text-sm text-text-secondary">
                    DPC {evaluation.dpc} · EI {evaluation.ei} · CB +{evaluation.cb}
                  </p>
                  {evaluation.flags.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {evaluation.flags.map((flag) => (
                        <span key={flag} className="rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-xs text-amber-900">
                          ⚑ {t(`enisa.flag.${flag}` as never)}
                        </span>
                      ))}
                    </div>
                  )}
                  <p className="text-xs text-text-secondary">
                    {t('enisa.source')} :{' '}
                    <a href={evaluation.source} target="_blank" rel="noreferrer" className="text-brand-primary underline-offset-2 hover:underline">
                      ENISA 2013
                    </a>
                  </p>
                  <p className="rounded-md border border-border-brand bg-surface-soft p-3 text-xs text-text-secondary">
                    {t('enisa.suggestion')}
                  </p>
                </>
              ) : (
                <p className="text-sm text-text-secondary">{t('enisa.notComputed')}</p>
              )}
            </div>
          </div>
        </TabsContent>

        {/* ------------------------------------------------ Decisions */}
        <TabsContent value="decisions" className="mt-4">
          <div className="panel flex flex-col gap-4 p-5">
            <div>
              <h2 className="text-lg font-medium">{t('decisions.title')}</h2>
              <p className="mt-1 text-sm text-text-secondary">{t('decisions.subtitle')}</p>
            </div>
            <HelpField field="notifyCnil">
              <CheckboxField id="br-notify" label={t('decisions.notifyCnil')} checked={form.notifyCnil} onChange={(v) => set('notifyCnil', v)} />
            </HelpField>
            <TextAreaField
              id="br-notif-justification"
              label={t('decisions.notificationJustification')}
              value={form.notificationJustification}
              onChange={(v) => set('notificationJustification', v)}
              rows={2}
            />
            <TextAreaField
              id="br-late-reason"
              label={t('decisions.lateReason')}
              value={form.lateNotificationReason}
              onChange={(v) => set('lateNotificationReason', v)}
              rows={2}
            />
            <HelpField field="communicateToPeople">
              <CheckboxField id="br-communicate" label={t('decisions.communicateToPeople')} checked={form.communicateToPeople} onChange={(v) => set('communicateToPeople', v)} />
            </HelpField>
            <TextAreaField
              id="br-comm-justification"
              label={t('decisions.communicationJustification')}
              value={form.communicationJustification}
              onChange={(v) => set('communicationJustification', v)}
              rows={2}
            />
            <CheckboxGroup
              legend={t('decisions.communicationExceptions')}
              options={EXCEPTIONS}
              selected={form.communicationExceptions}
              onChange={(v) => set('communicationExceptions', v as BreachData['communicationExceptions'])}
              labelPrefix="decisions.exception"
            />
            <HelpField field="consequences">
              <TextAreaField id="br-consequences" label={t('decisions.consequences')} value={form.consequences} onChange={(v) => set('consequences', v)} rows={3} />
            </HelpField>
            <HelpField field="measuresTaken">
              <TextAreaField id="br-measures-taken" label={t('decisions.measuresTaken')} value={form.measuresTaken} onChange={(v) => set('measuresTaken', v)} rows={3} />
            </HelpField>
            <TextAreaField id="br-measures-planned" label={t('decisions.measuresPlanned')} value={form.measuresPlanned} onChange={(v) => set('measuresPlanned', v)} rows={3} />
          </div>
        </TabsContent>

        {/* ------------------------------------------------ Timeline */}
        <TabsContent value="timeline" className="mt-4">
          <div className="flex flex-col gap-6">
            <div className="panel flex flex-col gap-4 p-5">
              <h2 className="text-lg font-medium">{t('timeline.title')}</h2>
              {eventsQuery.loading ? (
                <Loading />
              ) : eventsQuery.error ? (
                <ErrorState error={eventsQuery.error} onRetry={eventsQuery.reload} />
              ) : (eventsQuery.data?.length ?? 0) === 0 ? (
                <p className="text-sm text-text-secondary">{t('timeline.empty')}</p>
              ) : (
                <ol className="flex flex-col gap-2">
                  {eventsQuery.data?.map((event) => (
                    <li key={event.id} className="rounded-md border border-border-brand p-3 text-sm">
                      <p className="flex flex-wrap items-center gap-2">
                        <span className="tabular text-xs text-text-secondary">{formatDateTime(event.at, lang)}</span>
                                                <span className="font-medium">{chronologyLabel(event.label, lang)}</span>
                      </p>
                      {event.details && <p className="mt-1 text-xs text-text-secondary">{event.details}</p>}
                    </li>
                  ))}
                </ol>
              )}
              <div className="grid gap-3 border-t border-border-brand pt-4 sm:grid-cols-2">
                <TextField id="event-label" label={t('timeline.label')} required value={eventLabel} onChange={(v) => setEventLabel(v ?? "")} />
                <TextField id="event-details" label={t('timeline.details')} value={eventDetails} onChange={setEventDetails} />
              </div>
              <div>
                <Button type="button" variant="outline" className="rounded-full" onClick={addEvent} disabled={busy !== null || !eventLabel.trim() || isClosed}>
                  {t('timeline.add')}
                </Button>
              </div>
            </div>

            <div className="panel flex flex-col gap-3 p-5">
              <h2 className="text-lg font-medium">{isClosed ? t('breach.reopen') : t('breach.close')}</h2>
              <TextField
                id="close-reason"
                label={t('breach.closureReason')}
                required
                value={closeReason}
                onChange={(v) => setCloseReason(v ?? "")}
              />
              <div>
                {isClosed ? (
                  <Button type="button" variant="outline" className="rounded-full" onClick={() => closeOrReopen('reopen')} disabled={busy !== null || !closeReason.trim()}>
                    {t('breach.reopen')}
                  </Button>
                ) : (
                  <Button type="button" variant="outline" className="rounded-full" onClick={() => closeOrReopen('close')} disabled={busy !== null || !closeReason.trim()}>
                    {t('breach.close')}
                  </Button>
                )}
              </div>
            </div>
          </div>
        </TabsContent>

        {/* ------------------------------------------------ CNIL notification */}
        <TabsContent value="notification" className="mt-4">
          <NotificationsPanel orgId={orgId} breachId={breach.id} />
        </TabsContent>

        {/* ------------------------------------------------ Processor alerts */}
        <TabsContent value="alerts" className="mt-4">
          <AlertsPanel orgId={orgId} breachId={breach.id} />
        </TabsContent>
      </Tabs>

      <div className="grid items-start gap-6 xl:grid-cols-[1fr_380px]">
        <AiPastePanel orgId={orgId} targetType="breach" target={breach} onApplied={breachQuery.reload} />
        <GuidancePanel guidance={breach.guidance} />
      </div>
    </div>
  );
}
