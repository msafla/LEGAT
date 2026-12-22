import { AlertTriangle, ArrowRight, BookOpen, CircleAlert, ListChecks, OctagonAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import fieldHelpContent from '../../../content/field-help.json';
import { api } from '@/lib/api';
import { useAsync } from '@/lib/use-async';
import type { Guidance } from '@/lib/types';
import { useI18n } from '@/lib/i18n';

export type HelpFieldName = keyof typeof fieldHelpContent.fields;

type HelpLayer = {
  question: string;
  term: string;
  article: string;
  explanation: string;
  example?: string;
  counterexample?: string;
  control?: { text: string; article?: string };
};

/**
 * Field wrapped in its versioned didactic content (content/field-help.json,
 * the same file as the server guidance). All four layers are always present;
 * only the long explanation is folded (SPEC §15.1).
 */
export function HelpField({ field, children }: { field: HelpFieldName; children: ReactNode }) {
  const { t, lang } = useI18n();
  const help = fieldHelpContent.fields[field][lang] as HelpLayer;
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border-brand/70 p-4">
      <div className="flex flex-col gap-1">
        <span className="font-medium">{help.question}</span>
        <span className="text-xs text-text-secondary">
          <BookOpen className="mr-1 inline size-3.5" aria-hidden="true" />
          {t('help.legalTerm')} : <em>{help.term}</em>
          <span className="ml-1 inline-block rounded-full border border-border-brand bg-surface-soft px-2 py-0.5 font-medium whitespace-nowrap text-brand-primary">
            {/^\d/.test(help.article) ? `${t('common.art')} ` : ''}
            {help.article}
          </span>
        </span>
      </div>
      {children}
      <details className="text-xs text-text-secondary">
        <summary className="cursor-pointer font-medium text-brand-primary">{t('help.explanation')}</summary>
        <div className="mt-2 flex max-w-prose flex-col gap-1.5 rounded-md bg-surface-soft p-3">
          <p>{help.explanation}</p>
          {help.example && (
            <p>
              <strong className="text-emerald-800">{t('definitions.example')}</strong> : {help.example}
            </p>
          )}
          {help.counterexample && (
            <p>
              <strong className="text-red-800">{t('definitions.counterexample')}</strong> : {help.counterexample}
            </p>
          )}
          {help.control && (
            <p>
              <strong className="text-ink">{t('help.control')}</strong> : {help.control.text}
            </p>
          )}
        </div>
      </details>
    </div>
  );
}

/**
 * Guidance object returned by every write response and by GET …/guidance
 * (SPEC §15.2): missing fields, warnings, next question, terms to explain.
 */
export function GuidancePanel({ guidance, title }: { guidance: Guidance; title?: string }) {
  const { t, lang } = useI18n();
  const definitions = useAsync(() => api.listDefinitions(lang), []);
  const termNames = new Map((definitions.data ?? []).map((item) => [item.id, item.term]));
  const blocking = guidance.warnings.filter((warning) => warning.blocking);
  const nonBlocking = guidance.warnings.filter((warning) => !warning.blocking);
  const empty = guidance.missing.length === 0 && guidance.warnings.length === 0;

  return (
    <section aria-label={title ?? t('record.guidance.title')} className="panel flex flex-col gap-4 p-5">
      <h2 className="flex items-center gap-2 text-lg font-medium">
        <ListChecks className="size-5 text-brand-primary" aria-hidden="true" />
        {title ?? t('record.guidance.title')}
      </h2>

      {empty && <p className="text-sm text-emerald-800">{t('record.guidance.clean')}</p>}

      {guidance.next && (
        <div className="rounded-lg border border-brand-primary/30 bg-surface-soft p-3 text-sm">
          <p className="flex items-center gap-1.5 font-medium text-brand-primary">
            <ArrowRight className="size-4" aria-hidden="true" />
            {t('record.guidance.next')}
          </p>
          <p className="mt-1">{guidance.next.question}</p>
          {guidance.next.help && <p className="mt-1 text-xs text-text-secondary">{guidance.next.help}</p>}
          <p className="mt-1 text-xs text-text-secondary">
            <code>{guidance.next.field}</code>
          </p>
        </div>
      )}

      {guidance.missing.length > 0 && (
        <div>
          <h3 className="text-sm font-medium">{t('record.guidance.missing')}</h3>
          <ul className="mt-1 flex flex-col gap-1">
            {guidance.missing.map((item) => (
              <li key={`${item.field}-${item.label}`} className="flex flex-wrap items-center gap-2 text-sm">
                <CircleAlert className="size-4 text-amber-700" aria-hidden="true" />
                <code className="rounded bg-surface-soft px-1.5 py-0.5 text-xs">{item.field}</code>
                <span>{item.label}</span>
                <span className="rounded-full border border-border-brand px-2 py-0.5 text-xs text-brand-primary">
                  {t('common.art')} {item.article}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {blocking.length > 0 && (
        <div>
          <h3 className="text-sm font-medium text-red-900">{t('record.guidance.blocking')}</h3>
          <ul className="mt-1 flex flex-col gap-2">
            {blocking.map((warning) => (
              <li key={warning.code} className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-900">
                <p className="flex items-center gap-1.5 font-medium">
                  <OctagonAlert className="size-4" aria-hidden="true" />
                  {warning.message}
                </p>
                <p className="mt-1 text-xs">{warning.rule}</p>
                <p className="mt-1 text-xs">
                  <code>{warning.field}</code> · {t('common.art')} {warning.article}
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}

      {nonBlocking.length > 0 && (
        <div>
          <h3 className="text-sm font-medium">{t('record.guidance.warnings')}</h3>
          <ul className="mt-1 flex flex-col gap-2">
            {nonBlocking.map((warning) => (
              <li key={warning.code} className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                <p className="flex items-center gap-1.5 font-medium">
                  <AlertTriangle className="size-4" aria-hidden="true" />
                  {warning.message}
                </p>
                <p className="mt-1 text-xs">{warning.rule}</p>
                <p className="mt-1 text-xs">
                  <code>{warning.field}</code> · {t('common.art')} {warning.article}
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}

      {guidance.terms.length > 0 && (
        <div className="text-sm">
          <h3 className="font-medium">{t('record.guidance.terms')}</h3>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {guidance.terms.map((term) => (
              <a
                key={term}
                href={`#/definitions?term=${encodeURIComponent(term)}`}
                className="rounded-full border border-border-brand bg-surface-soft px-2.5 py-0.5 text-xs text-brand-primary underline-offset-2 hover:underline"
              >
                {termNames.get(term) ?? term}
              </a>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
