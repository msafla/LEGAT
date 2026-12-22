import { Check, ClipboardPaste, Sparkles } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  BreachDataSchema,
  ControllerRecordDataSchema,
  ProcessorRecordDataSchema,
} from '../../shared/gdpr';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { api, isApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import type { BreachDto, RecordDto } from '@/lib/types';
import { Notice } from '@/components/states';

export type AiTargetType = 'controller_record' | 'processor_record' | 'breach';

function schemaFor(targetType: AiTargetType) {
  if (targetType === 'controller_record') return ControllerRecordDataSchema;
  if (targetType === 'processor_record') return ProcessorRecordDataSchema;
  return BreachDataSchema;
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(area);
      return ok;
    } catch {
      return false;
    }
  }
}

/**
 * « Préparer pour mon IA » (SPEC §18.6): asks the server for the prompt
 * (instruction + JSON schema + current guidance) and copies it, together with
 * the current data, to the clipboard.
 */
export function PrepareForAiButton({
  orgId,
  targetType,
  targetId,
  currentData,
}: {
  orgId: string;
  targetType: AiTargetType;
  targetId: string;
  currentData: unknown;
}) {
  const { t, lang } = useI18n();
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="rounded-full"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const prepared = await api.prepareAiPrompt(orgId, { targetType, targetId });
          const text = [
            prepared.instruction,
            '',
            lang === 'fr' ? 'Schéma JSON attendu :' : 'Expected JSON schema:',
            JSON.stringify(prepared.schema, null, 2),
            '',
            lang === 'fr' ? 'Guidage courant :' : 'Current guidance:',
            JSON.stringify(prepared.guidance, null, 2),
            '',
            lang === 'fr' ? 'Données actuelles :' : 'Current data:',
            JSON.stringify(currentData ?? {}, null, 2),
          ].join('\n');
          const ok = await copyText(text);
          setCopied(ok);
          if (ok) setTimeout(() => setCopied(false), 2500);
        } catch {
          setCopied(false);
        } finally {
          setBusy(false);
        }
      }}
    >
      {copied ? <Check className="size-4 text-emerald-700" aria-hidden="true" /> : <Sparkles className="size-4" aria-hidden="true" />}
      {copied ? t('ai.copied') : t('ai.prepare')}
    </Button>
  );
}

type AiPastePanelProps = {
  orgId: string;
  targetType: AiTargetType;
  /** Existing target (record or breach). Omit targetId to create a new draft. */
  target?: RecordDto | BreachDto;
  onApplied: () => void;
};

/**
 * « Coller la réponse de mon IA » (SPEC §18.6): the JSON is validated strictly
 * (client-side preview + server-side zod), then saved as a DRAFT through
 * POST /orgs/:orgId/ai/paste — never validated directly. The server returns
 * the list of changed fields (écarts).
 */
export function AiPastePanel({ orgId, targetType, target, onApplied }: AiPastePanelProps) {
  const { t } = useI18n();
  const [text, setText] = useState('');
  const [errors, setErrors] = useState<string[] | null>(null);
  const [valid, setValid] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [differences, setDifferences] = useState<string[]>([]);
  const [applyError, setApplyError] = useState<string | null>(null);

  const currentData = useMemo(() => (target && 'data' in target ? target.data : {}), [target]);

  const validate = () => {
    setMessage(null);
    setApplyError(null);
    setDifferences([]);
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      setErrors([t('common.invalidJson')]);
      setValid(false);
      return;
    }
    const result = schemaFor(targetType).safeParse(parsed);
    if (!result.success) {
      setErrors(result.error.issues.map((issue) => `${issue.path.join('.') || '_'} : ${issue.message}`));
      setValid(false);
      return;
    }
    setErrors(null);
    setValid(true);
  };

  const apply = async () => {
    setBusy(true);
    setApplyError(null);
    setMessage(null);
    try {
      const result = await api.pasteAiResponse(
        orgId,
        { targetType, targetId: target?.id, json: text },
        target ? { revision: target.revision } : undefined,
      );
      setDifferences(result.differences);
      setMessage(t('ai.applied'));
      setText('');
      setValid(false);
      onApplied();
    } catch (cause) {
      if (isApiError(cause) && Object.keys(cause.fields).length > 0) {
        setErrors(Object.entries(cause.fields).map(([field, messages]) => `${field} : ${messages.join(', ')}`));
      }
      setApplyError(isApiError(cause) ? cause.title : t('error.generic'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel flex flex-col gap-3 p-5" aria-label={t('ai.title')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-lg font-medium">
          <ClipboardPaste className="size-5 text-brand-primary" aria-hidden="true" />
          {t('ai.title')}
        </h2>
        {target && (
          <PrepareForAiButton orgId={orgId} targetType={targetType} targetId={target.id} currentData={currentData} />
        )}
      </div>
      <p className="text-sm text-text-secondary">{t('ai.subtitle')}</p>
      <p className="text-xs font-medium text-amber-900">{t('ai.draftOnly')}</p>

      <label htmlFor={`ai-paste-${target?.id ?? 'new'}`} className="text-sm font-medium">
        {t('ai.pasteLabel')}
      </label>
      <Textarea
        id={`ai-paste-${target?.id ?? 'new'}`}
        rows={6}
        spellCheck={false}
        className="font-mono text-xs"
        placeholder={t('ai.pastePlaceholder')}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setValid(false);
        }}
      />
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={validate} disabled={text.trim().length < 2}>
          {t('ai.validate')}
        </Button>
        <Button type="button" size="sm" className="rounded-full" onClick={apply} disabled={busy || text.trim().length < 2}>
          {busy ? t('common.saving') : t('ai.apply')}
        </Button>
      </div>

      {errors && (
        <div role="alert" className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-900">
          <p className="font-medium">{t('ai.errors')}</p>
          <ul className="mt-1 list-inside list-disc text-xs">
            {errors.map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
        </div>
      )}
      {valid && errors === null && <Notice tone="success">{t('ai.valid')}</Notice>}
      {message && (
        <Notice tone="success">
          {message}
          {differences.length > 0 && (
            <span className="mt-1 block text-xs">
              {t('audit.changes')} {differences.join(', ')}
            </span>
          )}
        </Notice>
      )}
      {applyError && <Notice tone="warning">{applyError}</Notice>}
      <p className="text-xs text-text-secondary">{t('ai.disclaimer')}</p>
    </section>
  );
}
