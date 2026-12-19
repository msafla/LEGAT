import { AlertTriangle, ArrowRight, BookOpen, CircleAlert, ListChecks, OctagonAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Guidance } from '@/lib/types';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

/**
 * Four-layer didactic field wrapper (SPEC §15.1), always visible:
 * 1. simple question (the label), 2. exact legal term + article,
 * 3. collapsible explanation, 4. control message (warning / blocking).
 */
export function FieldShell({
  question,
  legalTerm,
  article,
  explanation,
  control,
  children,
  className,
}: {
  question: string;
  legalTerm?: string;
  article?: string;
  explanation?: string;
  control?: { message: string; blocking?: boolean };
  children: ReactNode;
  className?: string;
}) {
  const { t } = useI18n();
  return (
    <div className={cn('flex flex-col gap-2', className)}>
      <div className="flex flex-col gap-1">
        <span className="text-sm font-medium">{question}</span>
        {(legalTerm || article) && (
          <span className="text-xs text-text-secondary">
            <BookOpen className="mr-1 inline size-3.5" aria-hidden="true" />
            {t('help.legalTerm')} : <em>{legalTerm}</em>
            {article && (
              <span className="ml-1 rounded-full border border-border-brand bg-surface-soft px-2 py-0.5 font-medium text-brand-primary">
                {t('common.art')} {article}
              </span>
            )}
          </span>
        )}
      </div>
      {children}
      {explanation && (
        <details className="rounded-md border border-border-brand bg-surface-soft px-3 py-2 text-xs text-text-secondary">
          <summary className="cursor-pointer font-medium text-ink">{t('help.explanation')}</summary>
          <p className="mt-1 max-w-prose">{explanation}</p>
        </details>
      )}
      {control && (
        <p
          role={control.blocking ? 'alert' : 'status'}
          className={cn(
            'flex items-start gap-1.5 rounded-md border px-3 py-2 text-xs',
            control.blocking
              ? 'border-red-300 bg-red-50 text-red-900'
              : 'border-amber-300 bg-amber-50 text-amber-900',
          )}
        >
          {control.blocking ? (
            <OctagonAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          )}
          <span>
            <strong>{t('help.control')}</strong> : {control.message}
          </span>
        </p>
      )}
    </div>
  );
}

/**
 * Guidance object returned by every write response and by GET …/guidance
 * (SPEC §15.2): missing fields, warnings, next question, terms to explain.
 */
export function GuidancePanel({ guidance, title }: { guidance: Guidance; title?: string }) {
  const { t } = useI18n();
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
                {term}
              </a>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
