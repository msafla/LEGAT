import { ArrowLeft, Bot, CheckCircle2, RefreshCw, Save, ShieldCheck, Trash2, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AiPastePanel, PrepareForAiButton } from '@/components/ai';
import { RecordStatusBadge } from '@/components/badges';
import { DpiaPanel } from '@/components/dpia-panel';
import {
  CheckboxField,
  DateField,
  NumberField,
  PartyMultiSelect,
  SelectField,
  StringListField,
  TextField,
} from '@/components/fields';
import { GuidancePanel, HelpField } from '@/components/guidance';
import { ClausesField, DataCategoriesEditor, PurposesEditor, RetentionsEditor, TransfersEditor } from '@/components/record-editors';
import { ErrorState, Loading, Notice } from '@/components/states';
import { asError, useDocumentTitle } from '@/components/states';
import { Button } from '@/components/ui/button';
import { api, listAll, RevisionConflictError } from '@/lib/api';
import { formatDate, formatDateTime } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { useApp } from '@/lib/store';
import type { PartyDto, RecordKind } from '@/lib/types';
import type { ControllerRecordData, ProcessorRecordData } from '../../shared/gdpr';
import { useAsync, useLeaveWarning } from '@/lib/use-async';

type RecordData = ControllerRecordData | ProcessorRecordData;

const text = (value: string | undefined): string | undefined => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
};
const arr = <T,>(value: T[] | undefined): T[] | undefined => (value && value.length > 0 ? value : undefined);

/** Rows left entirely empty are dropped; partial rows go to the server, which names the missing part. */
function cleanTransfers(rows: ControllerRecordData['transfers']): ControllerRecordData['transfers'] {
  return arr(rows?.filter((row) => row.guarantee || [row.country, row.recipient, row.guaranteeReference].some((value) => text(value))));
}

function cleanController(data: ControllerRecordData): ControllerRecordData {
  return {
    name: text(data.name),
    jointControllerIds: arr(data.jointControllerIds),
    purposes: data.purposes
      ?.filter((purpose) => purpose.text.trim().length > 0)
      .map((purpose) => ({
        text: purpose.text.trim(),
        legalBasis: purpose.legalBasis,
        legitimateInterest: text(purpose.legitimateInterest),
        legalText: text(purpose.legalText),
        coreActivity: purpose.coreActivity,
      })),
    dataSubjectCategories: arr(data.dataSubjectCategories),
    vulnerablePeople: data.vulnerablePeople,
    minors: data.minors,
    volumeBand: data.volumeBand,
    dataCategories: data.dataCategories
      ?.filter((category) => category.name.trim().length > 0)
      .map((category) => ({
        name: category.name.trim(),
        sensitive: category.sensitive,
        article92Condition: text(category.article92Condition),
        infraction: category.infraction,
        infractionBasis: text(category.infractionBasis),
      })),
    source: data.source,
    recipientNames: arr(data.recipientNames),
    recipientIds: arr(data.recipientIds),
    noRecipients: data.noRecipients,
    processorIds: arr(data.processorIds),
    transfers: cleanTransfers(data.transfers),
    retentions: arr(
      data.retentions?.filter((row) => [row.category, row.activeDuration, row.startPoint, row.archiveDuration].some((value) => text(value))),
    ),
    securityMeasures: arr(data.securityMeasures),
    reviewDate: data.reviewDate,
    dpiaReference: text(data.dpiaReference),
    dpiaDate: data.dpiaDate,
    residualHighRisk: data.residualHighRisk,
    closedAt: data.closedAt,
  };
}

function cleanProcessor(data: ProcessorRecordData): ProcessorRecordData {
  return {
    name: text(data.name),
    clientId: data.clientId,
    clientDpo: text(data.clientDpo),
    clientRepresentative: text(data.clientRepresentative),
    processingCategories: arr(data.processingCategories),
    subprocessorIds: arr(data.subprocessorIds),
    authorizationType: data.authorizationType,
    authorizationDate: data.authorizationDate,
    transfers: cleanTransfers(data.transfers),
    securityMeasures: arr(data.securityMeasures),
    contractReference: text(data.contractReference),
    contractDate: data.contractDate,
    article283Clauses: arr(data.article283Clauses),
    alertHours: data.alertHours ?? null,
    reviewDate: data.reviewDate,
    closedAt: data.closedAt,
  };
}

/* ------------------------------------------------------------------------- */
/* Controller form                                                           */
/* ------------------------------------------------------------------------- */

function ControllerForm({
  form,
  setForm,
  parties,
}: {
  form: ControllerRecordData;
  setForm: (data: ControllerRecordData) => void;
  parties: PartyDto[];
}) {
  const { t } = useI18n();
  const set = <K extends keyof ControllerRecordData>(key: K, value: ControllerRecordData[K]) =>
    setForm({ ...form, [key]: value });

  return (
    <div className="flex flex-col gap-6">
      <section className="panel flex flex-col gap-4 p-5">
        <h2 className="text-lg font-medium">{t('record.section.identity')}</h2>
        <HelpField field="name">
          <TextField id="rec-name" label={t('field.name')} required value={form.name} onChange={(v) => set('name', v)} />
        </HelpField>
        <PartyMultiSelect
          label={t('field.jointControllers')}
          parties={parties}
          types={['joint_controller']}
          selected={form.jointControllerIds}
          onChange={(v) => set('jointControllerIds', v)}
        />
      </section>

      <section className="panel flex flex-col gap-4 p-5">
        <h2 className="text-lg font-medium">{t('record.section.purposes')}</h2>
        <HelpField field="purposes">
          <PurposesEditor value={form.purposes} onChange={(v) => set('purposes', v)} />
        </HelpField>
      </section>

      <section className="panel flex flex-col gap-4 p-5">
        <h2 className="text-lg font-medium">{t('record.section.people')}</h2>
        <HelpField field="dataSubjectCategories">
          <StringListField
            id="rec-subjects"
            label={t('field.dataSubjectCategories')}
            value={form.dataSubjectCategories}
            onChange={(v) => set('dataSubjectCategories', v)}
          />
        </HelpField>
        <div className="flex flex-wrap gap-6">
          <CheckboxField id="rec-vulnerable" label={t('field.vulnerablePeople')} checked={form.vulnerablePeople} onChange={(v) => set('vulnerablePeople', v)} />
          <CheckboxField id="rec-minors" label={t('field.minors')} checked={form.minors} onChange={(v) => set('minors', v)} />
        </div>
        <SelectField
          id="rec-volume"
          label={t('field.volumeBand')}
          value={form.volumeBand}
          onChange={(v) => set('volumeBand', v as ControllerRecordData['volumeBand'])}
          options={(['lt100', '100_1000', '1000_10000', 'gt10000', 'unknown'] as const).map((value) => ({
            value,
            label: t(`field.volume.${value}`),
          }))}
        />
      </section>

      <section className="panel flex flex-col gap-4 p-5">
        <h2 className="text-lg font-medium">{t('record.section.data')}</h2>
        <HelpField field="dataCategories">
          <DataCategoriesEditor value={form.dataCategories} onChange={(v) => set('dataCategories', v)} />
        </HelpField>
      </section>

      <section className="panel flex flex-col gap-4 p-5">
        <h2 className="text-lg font-medium">{t('record.section.source')}</h2>
        <HelpField field="source">
          <SelectField
          id="rec-source"
          label={t('field.source')}
          value={form.source}
          onChange={(v) => set('source', v as ControllerRecordData['source'])}
          options={(['person', 'third_party', 'public', 'mixed', 'unknown'] as const).map((value) => ({
            value,
            label: t(`field.source.${value}`),
          }))}
        />
        </HelpField>
      </section>

      <section className="panel flex flex-col gap-4 p-5">
        <h2 className="text-lg font-medium">{t('record.section.recipients')}</h2>
        <HelpField field="recipients">
          <StringListField
            id="rec-recipients"
            label={t('field.recipientNames')}
            value={form.recipientNames}
            onChange={(v) => set('recipientNames', v)}
          />
        </HelpField>
        <PartyMultiSelect
          label={t('field.recipientIds')}
          parties={parties}
          types={['recipient']}
          selected={form.recipientIds}
          onChange={(v) => set('recipientIds', v)}
        />
        <CheckboxField id="rec-no-recipients" label={t('field.noRecipients')} checked={form.noRecipients} onChange={(v) => set('noRecipients', v)} />
        <PartyMultiSelect
          label={t('field.processorIds')}
          parties={parties}
          types={['processor', 'subprocessor']}
          selected={form.processorIds}
          onChange={(v) => set('processorIds', v)}
          hint={`${t('common.art')} 28.3`}
        />
      </section>

      <section className="panel flex flex-col gap-4 p-5">
        <h2 className="text-lg font-medium">{t('record.section.transfers')}</h2>
        <HelpField field="transfers">
          <TransfersEditor value={form.transfers} onChange={(v) => set('transfers', v)} />
        </HelpField>
      </section>

      <section className="panel flex flex-col gap-4 p-5">
        <h2 className="text-lg font-medium">{t('record.section.retention')}</h2>
        <HelpField field="retentions">
          <RetentionsEditor value={form.retentions} onChange={(v) => set('retentions', v)} />
        </HelpField>
      </section>

      <section className="panel flex flex-col gap-4 p-5">
        <h2 className="text-lg font-medium">{t('record.section.security')}</h2>
        <HelpField field="securityMeasures">
          <StringListField
            id="rec-security"
            label={t('field.securityMeasures')}
            value={form.securityMeasures}
            onChange={(v) => set('securityMeasures', v)}
          />
        </HelpField>
      </section>

      <section className="panel flex flex-col gap-4 p-5">
        <h2 className="text-lg font-medium">{t('record.section.review')}</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <DateField id="rec-review" label={t('field.reviewDate')} value={form.reviewDate} onChange={(v) => set('reviewDate', v)} />
          <DateField id="rec-closed" label={t('field.closedAt')} value={form.closedAt} onChange={(v) => set('closedAt', v)} />
          <TextField id="rec-dpia-ref" label={t('field.dpiaReference')} value={form.dpiaReference} onChange={(v) => set('dpiaReference', v)} />
          <DateField id="rec-dpia-date" label={t('field.dpiaDate')} value={form.dpiaDate} onChange={(v) => set('dpiaDate', v)} />
        </div>
        <CheckboxField id="rec-residual" label={t('field.residualHighRisk')} checked={form.residualHighRisk} onChange={(v) => set('residualHighRisk', v)} />
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------------- */
/* Processor form                                                            */
/* ------------------------------------------------------------------------- */

function ProcessorForm({
  form,
  setForm,
  parties,
}: {
  form: ProcessorRecordData;
  setForm: (data: ProcessorRecordData) => void;
  parties: PartyDto[];
}) {
  const { t } = useI18n();
  const set = <K extends keyof ProcessorRecordData>(key: K, value: ProcessorRecordData[K]) =>
    setForm({ ...form, [key]: value });
  const clients = parties.filter((party) => party.types.includes('client'));

  return (
    <div className="flex flex-col gap-6">
      <section className="panel flex flex-col gap-4 p-5">
        <h2 className="text-lg font-medium">{t('record.section.processor')}</h2>
        <HelpField field="name">
          <TextField id="prec-name" label={t('field.name')} required value={form.name} onChange={(v) => set('name', v)} />
        </HelpField>
        <HelpField field="clientId">
          <SelectField
          id="prec-client"
          label={t('field.clientId')}
          value={form.clientId}
          onChange={(v) => set('clientId', v)}
          options={clients.map((client) => ({ value: client.id, label: client.name }))}
        />
        </HelpField>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField id="prec-client-dpo" label={t('field.clientDpo')} value={form.clientDpo} onChange={(v) => set('clientDpo', v)} />
          <TextField id="prec-client-rep" label={t('field.clientRepresentative')} value={form.clientRepresentative} onChange={(v) => set('clientRepresentative', v)} />
        </div>
        <HelpField field="processingCategories">
          <StringListField
          id="prec-categories"
          label={t('field.processingCategories')}
          value={form.processingCategories}
          onChange={(v) => set('processingCategories', v)}
        />
        </HelpField>
        <PartyMultiSelect
          label={t('field.subprocessorIds')}
          parties={parties}
          types={['subprocessor', 'processor']}
          selected={form.subprocessorIds}
          onChange={(v) => set('subprocessorIds', v)}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            id="prec-auth-type"
            label={t('field.authorizationType')}
            value={form.authorizationType}
            onChange={(v) => set('authorizationType', v as ProcessorRecordData['authorizationType'])}
            options={[
              { value: 'general', label: t('field.authorizationType.general') },
              { value: 'specific', label: t('field.authorizationType.specific') },
            ]}
          />
          <DateField id="prec-auth-date" label={t('field.authorizationDate')} value={form.authorizationDate} onChange={(v) => set('authorizationDate', v)} />
        </div>
      </section>

      <section className="panel flex flex-col gap-4 p-5">
        <h2 className="text-lg font-medium">{t('record.section.transfers')}</h2>
        <HelpField field="transfers">
          <TransfersEditor value={form.transfers} onChange={(v) => set('transfers', v)} />
        </HelpField>
      </section>

      <section className="panel flex flex-col gap-4 p-5">
        <h2 className="text-lg font-medium">{t('record.section.security')}</h2>
        <HelpField field="securityMeasures">
          <StringListField
          id="prec-security"
          label={t('field.securityMeasures')}
          value={form.securityMeasures}
          onChange={(v) => set('securityMeasures', v)}
        />
        </HelpField>
      </section>

      <section className="panel flex flex-col gap-4 p-5">
        <h2 className="text-lg font-medium">{t('record.section.contract')}</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField id="prec-contract-ref" label={t('field.contractReference')} value={form.contractReference} onChange={(v) => set('contractReference', v)} />
          <DateField id="prec-contract-date" label={t('field.contractDate')} value={form.contractDate} onChange={(v) => set('contractDate', v)} />
          <NumberField id="prec-alert-hours" label={t('field.alertHours')} value={form.alertHours ?? undefined} onChange={(v) => set('alertHours', v ?? null)} min={0} max={720} />
        </div>
        <HelpField field="article283Clauses">
          <ClausesField value={form.article283Clauses} onChange={(v) => set('article283Clauses', v)} />
        </HelpField>
      </section>

      <section className="panel flex flex-col gap-4 p-5">
        <h2 className="text-lg font-medium">{t('record.section.review')}</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <DateField id="prec-review" label={t('field.reviewDate')} value={form.reviewDate} onChange={(v) => set('reviewDate', v)} />
          <DateField id="prec-closed" label={t('field.closedAt')} value={form.closedAt} onChange={(v) => set('closedAt', v)} />
        </div>
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------------- */
/* Page                                                                      */
/* ------------------------------------------------------------------------- */

export function RecordEditPage() {
  const { kind: kindParam, id } = useParams();
  const kind: RecordKind = kindParam === 'processor' ? 'processor' : 'controller';
  const { t, lang } = useI18n();
  const { currentOrg } = useApp();
  const orgId = currentOrg?.id;

  const recordQuery = useAsync(
    () => (orgId && id ? api.getRecord(orgId, kind, id) : Promise.resolve(null)),
    [orgId, kind, id],
  );
  const partiesQuery = useAsync(
    () => (orgId ? listAll((query) => api.listParties(orgId, query)) : Promise.resolve(null)),
    [orgId],
  );

  const record = recordQuery.data;
  const versionsQuery = useAsync(
    () => (orgId && id ? api.listRecordVersions(orgId, kind, id) : Promise.resolve(null)),
    [orgId, kind, id, record?.version],
  );
  const [form, setForm] = useState<RecordData | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<Error | null>(null);

  // Keyed on the revision: refreshing guidance or switching language keeps the
  // edits that are not saved yet.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    if (record) setForm(record.data);
  }, [record?.id, record?.revision]);
  useDocumentTitle(record?.data.name ?? t('nav.records'));
  const edited = Boolean(record && form && form !== record.data);
  useLeaveWarning(edited);

  if (!orgId || !id) {
    return <ErrorState error={new Error(t('org.none'))} />;
  }
  if (recordQuery.loading) return <Loading />;
  if (recordQuery.error) return <ErrorState error={recordQuery.error} onRetry={recordQuery.reload} />;
  if (!record || !form) return null;

  const parties = partiesQuery.data ?? [];
  const recordLabel = form.name ?? record.id;

  const run = async (action: string, operation: () => Promise<unknown>, successKey: string) => {
    setBusy(action);
    setActionError(null);
    setNotice(null);
    try {
      await operation();
      setNotice(t(successKey as never));
      recordQuery.reload();
    } catch (cause) {
      setActionError(asError(cause));
      // The edits may be saved although the action was refused: read the record again.
      if (action !== 'save' && !(cause instanceof RevisionConflictError)) recordQuery.reload();
    } finally {
      setBusy(null);
    }
  };

  const payloadOf = (data: RecordData) =>
    kind === 'controller' ? cleanController(data as ControllerRecordData) : cleanProcessor(data as ProcessorRecordData);
  const dirty = JSON.stringify(payloadOf(form)) !== JSON.stringify(payloadOf(record.data));

  /** Saves the pending edits and returns the revision to act on. */
  const saveEdits = async (): Promise<number> => {
    const saved = await api.updateRecord(orgId, kind, record.id, payloadOf(form), { revision: record.revision });
    return saved.revision;
  };

  const save = () => run('save', saveEdits, 'record.saved');

  // Validating or closing applies to what is on screen: pending edits are saved first.
  const action = (name: 'validate' | 'close' | 'review', successKey: string) =>
    run(
      name,
      async () => {
        const revision = dirty ? await saveEdits() : record.revision;
        await api.recordAction(orgId, kind, record.id, name, { revision });
      },
      successKey,
    );

  const removeDraft = () =>
    run('delete', async () => {
      await api.deleteRecord(orgId, kind, record.id, { revision: record.revision });
      window.location.hash = `#/records/${kind}`;
    }, 'record.deleted');

  const conflict = actionError instanceof RevisionConflictError;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link to={`/records/${kind}`} className="inline-flex items-center gap-1 text-sm text-text-secondary hover:text-brand-primary">
          <ArrowLeft className="size-4" aria-hidden="true" />
          {t('record.back')}
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="page-title">{recordLabel}</h1>
          <RecordStatusBadge status={record.status} />
          {record.aiValidated && (
            <span className="inline-flex items-center gap-1 rounded-full border border-brand-primary/30 bg-surface-soft px-2.5 py-0.5 text-xs font-medium text-brand-primary" title={t('record.aiValidatedHint')}>
              <Bot className="size-3.5" aria-hidden="true" />
              {t('record.aiValidated')}
            </span>
          )}
          {record.humanReviewed && (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-900">
              <ShieldCheck className="size-3.5" aria-hidden="true" />
              {t('record.humanReviewed')}
            </span>
          )}
        </div>
        <p className="mt-1 text-sm text-text-secondary">
          {t('common.version')} {record.version} · {t('common.revision')} {record.revision} · {t('records.col.reviewDate')} {formatDate(record.reviewDate, lang)} · {t('common.updatedAt')} {formatDateTime(record.updatedAt, lang)}
        </p>
      </div>

      <fieldset className="flex min-w-0 flex-wrap gap-2">
        <legend className="sr-only">{t('common.actions')}</legend>
        <Button type="button" className="rounded-full" onClick={save} disabled={busy !== null}>
          <Save className="size-4" aria-hidden="true" />
          {busy === 'save' ? t('common.saving') : t('record.save')}
        </Button>
        <Button type="button" variant="outline" className="rounded-full" onClick={() => action('validate', 'record.validated')} disabled={busy !== null || record.status === 'validated' || record.status === 'closed'}>
          <CheckCircle2 className="size-4" aria-hidden="true" />
          {t('record.validate')}
        </Button>
        {record.aiValidated && (
          <Button type="button" variant="outline" className="rounded-full" onClick={() => action('review', 'record.reviewed')} disabled={busy !== null}>
            <ShieldCheck className="size-4" aria-hidden="true" />
            {t('record.review')}
          </Button>
        )}
        <Button type="button" variant="outline" className="rounded-full" onClick={() => action('close', 'record.closed')} disabled={busy !== null || record.status === 'closed'}>
          <XCircle className="size-4" aria-hidden="true" />
          {t('record.close')}
        </Button>
        {record.status === 'draft' && !record.validatedData && (
          <Button type="button" variant="ghost" className="rounded-full text-red-800" onClick={removeDraft} disabled={busy !== null}>
            <Trash2 className="size-4" aria-hidden="true" />
            {t('common.remove')}
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          className="rounded-full"
          onClick={() => {
            setActionError(null);
            setNotice(null);
            recordQuery.reload();
            void versionsQuery.reload();
          }}
          disabled={busy !== null}
        >
          <RefreshCw className="size-4" aria-hidden="true" />
          {t('record.refreshGuidance')}
        </Button>
        <PrepareForAiButton
          orgId={orgId}
          targetType={kind === 'controller' ? 'controller_record' : 'processor_record'}
          targetId={record.id}
          currentData={form}
        />
      </fieldset>

      {dirty && <Notice tone="warning">{t('common.unsaved')}</Notice>}
      {notice && !dirty && <Notice tone="success">{notice}</Notice>}
      {actionError && (
        <ErrorState
          error={actionError}
          onRetry={conflict ? recordQuery.reload : undefined}
        />
      )}
      {conflict && <Notice tone="warning">{t('record.conflict')}</Notice>}

      <div className="grid items-start gap-6 xl:grid-cols-[1fr_380px]">
        <div>
          {kind === 'controller' ? (
            <ControllerForm form={form as ControllerRecordData} setForm={setForm} parties={parties} />
          ) : (
            <ProcessorForm form={form as ProcessorRecordData} setForm={setForm} parties={parties} />
          )}
        </div>
        <div className="flex flex-col gap-6">
          <GuidancePanel guidance={record.guidance} />
          {record.validatedData && (
            <details className="panel p-5">
              <summary className="cursor-pointer text-sm font-medium">{t('record.validatedData')} (v{record.version})</summary>
              <pre className="mt-2 max-h-96 overflow-auto rounded-md bg-surface-soft p-3 text-xs">
                {JSON.stringify(record.validatedData, null, 2)}
              </pre>
            </details>
          )}
          {(versionsQuery.data?.length ?? 0) > 0 && (
            <details className="panel p-5">
              <summary className="cursor-pointer text-sm font-medium">
                {t('common.version')} — {versionsQuery.data?.length}
              </summary>
              <ul className="mt-2 flex flex-col gap-2">
                {versionsQuery.data?.map((version) => (
                  <li key={version.version} className="rounded-md border border-border-brand p-3 text-xs">
                    <p className="font-medium">
                      v{version.version} · {formatDateTime(version.validatedAt, lang)}
                      {version.aiValidated && <span className="ml-2 text-brand-primary">{t('record.aiValidated')}</span>}
                    </p>
                    <pre className="mt-1 max-h-40 overflow-auto rounded bg-surface-soft p-2">{JSON.stringify(version.data, null, 2)}</pre>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      </div>

      {kind === 'controller' && <DpiaPanel orgId={orgId} recordId={record.id} />}

      <AiPastePanel
        orgId={orgId}
        targetType={kind === 'controller' ? 'controller_record' : 'processor_record'}
        target={record}
        onApplied={recordQuery.reload}
      />
    </div>
  );
}
