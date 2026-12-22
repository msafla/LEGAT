import { FlaskConical, ShieldQuestion } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ErrorState, Loading, Notice } from '@/components/states';
import { asError } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CheckboxField, DateField, TextField } from '@/components/fields';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import type { DpiaDto } from '@/lib/types';
import { dpiaTraceLine } from '../../shared/dpia-trace';
import type { DpiaCriterion, DpiaScreeningInput } from '../../shared/gdpr';
import { useAsync } from '@/lib/use-async';
import { cn } from '@/lib/utils';

const CRITERIA: DpiaCriterion[] = [
  'evaluation_scoring',
  'automated_decision',
  'systematic_monitoring',
  'sensitive_data',
  'large_scale',
  'data_matching',
  'vulnerable_people',
  'innovative_technology',
  'prevents_right_or_service',
];

const CONCLUSION_TONE: Record<DpiaDto['conclusion'], string> = {
  required: 'border-red-300 bg-red-50 text-red-900',
  not_required: 'border-emerald-300 bg-emerald-50 text-emerald-900',
  to_assess: 'border-amber-300 bg-amber-50 text-amber-900',
  not_required_a_priori: 'border-emerald-300 bg-emerald-50 text-emerald-900',
};

/**
 * DPIA screening panel (SPEC §11): CNIL list questions, WP248 criteria
 * pre-checked from the record, server-computed conclusion and trace.
 * LEGAT does not perform the DPIA itself.
 */
export function DpiaPanel({ orgId, recordId }: { orgId: string; recordId: string }) {
  const { t, lang } = useI18n();
  const { data, error, loading, reload } = useAsync(() => api.getDpia(orgId, recordId), [orgId, recordId]);
  const [form, setForm] = useState<DpiaScreeningInput>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<Error | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a background refresh keeps the edits not saved yet
  useEffect(() => {
    if (data) {
      setForm({
        mandatoryListType: data.mandatoryListType,
        article35_3: data.article35_3,
        exemptionListType: data.exemptionListType,
        criteria: data.criteria,
        confirmed: data.confirmed,
        dpiaReference: data.dpiaReference,
        dpiaDate: data.dpiaDate,
        residualHighRisk: data.residualHighRisk,
        reviewDate: data.reviewDate,
      });
    }
  }, [data?.id, data?.revision, recordId]);

  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;

  const toggleCriterion = (criterion: DpiaCriterion, checked: boolean) => {
    const current = new Set(form.criteria ?? []);
    if (checked) current.add(criterion);
    else current.delete(criterion);
    setForm((previous) => ({ ...previous, criteria: [...current] }));
  };

  const save = async () => {
    setBusy(true);
    setSaveError(null);
    setMessage(null);
    try {
      await api.putDpia(orgId, recordId, form, data.revision > 0 ? { revision: data.revision } : undefined);
      setMessage(t('dpia.saved'));
      reload();
    } catch (cause) {
      setSaveError(asError(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel flex flex-col gap-4 p-5" aria-label={t('dpia.title')}>
      <div>
        <h2 className="flex items-center gap-2 text-lg font-medium">
          <ShieldQuestion className="size-5 text-brand-primary" aria-hidden="true" />
          {t('dpia.title')}
        </h2>
        <p className="mt-1 text-sm text-text-secondary">{t('dpia.subtitle')}</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">{t('dpia.conclusion')}</span>
        <Badge variant="outline" className={cn('rounded-full border px-3 py-1 text-sm', CONCLUSION_TONE[data.conclusion])}>
          {t(`dpia.conclusion.${data.conclusion}`)}
        </Badge>
        <span className="text-xs text-text-secondary">
          {t('dpia.contentVersion')} : <code>{data.contentVersion}</code>
        </span>
      </div>

      {data.id === 'preview' && <Notice>{t('dpia.notSaved')}</Notice>}
      {data.residualHighRisk && <Notice tone="warning">{t('dpia.priorConsultation')}</Notice>}

      <div className="grid gap-3 sm:grid-cols-3">
        <CheckboxField
          id="dpia-mandatory"
          label={t('dpia.mandatoryList')}
          checked={form.mandatoryListType}
          onChange={(v) => setForm((p) => ({ ...p, mandatoryListType: v }))}
        />
        <CheckboxField
          id="dpia-353"
          label={t('dpia.article35_3')}
          checked={form.article35_3}
          onChange={(v) => setForm((p) => ({ ...p, article35_3: v }))}
        />
        <CheckboxField
          id="dpia-exemption"
          label={t('dpia.exemptionList')}
          checked={form.exemptionListType}
          onChange={(v) => setForm((p) => ({ ...p, exemptionListType: v }))}
        />
      </div>

      <fieldset>
        <legend className="mb-2 text-sm font-medium">{t('dpia.criteria')}</legend>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {CRITERIA.map((criterion) => (
            <CheckboxField
              key={criterion}
              id={`dpia-criterion-${criterion}`}
              label={t(`dpia.criterion.${criterion}`)}
              checked={form.criteria?.includes(criterion) ?? data.criteria.includes(criterion)}
              onChange={(v) => toggleCriterion(criterion, v)}
            />
          ))}
        </div>
      </fieldset>

      <CheckboxField
        id="dpia-confirmed"
        label={t('dpia.confirmed')}
        checked={form.confirmed}
        onChange={(v) => setForm((p) => ({ ...p, confirmed: v }))}
      />

      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          id="dpia-ref"
          label={t('field.dpiaReference')}
          value={form.dpiaReference}
          onChange={(v) => setForm((p) => ({ ...p, dpiaReference: v }))}
        />
        <DateField
          id="dpia-date"
          label={t('field.dpiaDate')}
          value={form.dpiaDate}
          onChange={(v) => setForm((p) => ({ ...p, dpiaDate: v }))}
        />
        <DateField
          id="dpia-review"
          label={t('field.reviewDate')}
          value={form.reviewDate}
          onChange={(v) => setForm((p) => ({ ...p, reviewDate: v }))}
        />
        <CheckboxField
          id="dpia-residual"
          label={t('field.residualHighRisk')}
          checked={form.residualHighRisk}
          onChange={(v) => setForm((p) => ({ ...p, residualHighRisk: v }))}
        />
      </div>

      {data.trace.length > 0 && (
        <div className="rounded-md border border-border-brand bg-surface-soft p-3">
          <h3 className="flex items-center gap-1.5 text-sm font-medium">
            <FlaskConical className="size-4 text-brand-primary" aria-hidden="true" />
            {t('dpia.trace')}
          </h3>
          <ol className="mt-1 list-inside list-decimal text-xs text-text-secondary">
            {data.trace.map((step) => (
              <li key={step}>{dpiaTraceLine(step, lang)}</li>
            ))}
          </ol>
        </div>
      )}

      {saveError && <ErrorState error={saveError} />}
      {message && <Notice tone="success">{message}</Notice>}

      <div className="flex justify-end">
        <Button type="button" className="rounded-full" onClick={save} disabled={busy}>
          {busy ? t('common.saving') : t('dpia.save')}
        </Button>
      </div>
    </section>
  );
}
