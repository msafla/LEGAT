import { AlertCircle, Inbox, Loader2, RefreshCw } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { ApiError, isApiError, RevisionConflictError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

export function Loading({ label }: { label?: string }) {
  const { t } = useI18n();
  return (
    <div role="status" aria-live="polite" className="flex items-center gap-3 py-10 text-text-secondary">
      <Loader2 className="size-5 animate-spin text-brand-primary" aria-hidden="true" />
      <span>{label ?? t('common.loading')}</span>
    </div>
  );
}

export function ErrorState({
  error,
  onRetry,
  className,
}: {
  error: unknown;
  onRetry?: () => void;
  className?: string;
}) {
  const { t } = useI18n();
  const apiError = isApiError(error) ? error : null;
  const conflict = error instanceof RevisionConflictError;
  const title = conflict
    ? t('error.revisionConflict')
    : apiError?.title ?? (error instanceof Error ? error.message : t('error.generic'));
  return (
    <div
      role="alert"
      className={cn('panel flex flex-col gap-3 border-red-300 bg-red-50 p-5 text-red-900', className)}
    >
      <div className="flex items-center gap-2 font-medium">
        <AlertCircle className="size-5" aria-hidden="true" />
        <span>{conflict ? t('error.revisionConflict') : t('common.error')}</span>
      </div>
      <p className="text-sm">{title}</p>
      {conflict && <p className="text-sm">{t('error.revisionConflictHint')}</p>}
      {apiError?.fields && Object.keys(apiError.fields).length > 0 && (
        <div className="text-sm">
          <p className="font-medium">{t('error.fields')}</p>
          <ul className="list-inside list-disc">
            {Object.entries(apiError.fields).map(([field, messages]) => (
              <li key={field}>
                <code className="rounded bg-red-100 px-1">{field}</code> : {messages.join(', ')}
              </li>
            ))}
          </ul>
        </div>
      )}
      {apiError && apiError.status > 0 && (
        <p className="text-xs text-red-800">
          HTTP {apiError.status} · <code>{apiError.code}</code>
        </p>
      )}
      {onRetry && (
        <div>
          <Button variant="outline" size="sm" onClick={onRetry} className="rounded-full border-red-300 bg-white">
            <RefreshCw className="size-4" aria-hidden="true" />
            {conflict ? t('error.reload') : t('common.retry')}
          </Button>
        </div>
      )}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
  icon,
}: {
  title?: string;
  description?: string;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div className="panel flex flex-col items-center gap-3 border-dashed p-10 text-center">
      <div className="text-text-secondary" aria-hidden="true">
        {icon ?? <Inbox className="size-8" />}
      </div>
      <p className="font-medium">{title ?? t('common.empty')}</p>
      {description && <p className="max-w-prose text-sm text-text-secondary">{description}</p>}
      {action}
    </div>
  );
}

/** One browser title per screen (WCAG 2.4.2). */
export function useDocumentTitle(title: string | null | undefined): void {
  useEffect(() => {
    document.title = title ? `${title} · LEGAT` : 'LEGAT';
  }, [title]);
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  useDocumentTitle(title);
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="page-title">{title}</h1>
        {description && <p className="mt-2 max-w-prose text-text-secondary">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Inline success / info message (role="status" for screen readers). */
export function Notice({
  children,
  tone = 'info',
}: {
  children: ReactNode;
  tone?: 'info' | 'success' | 'warning';
}) {
  const tones = {
    info: 'border-border-brand bg-surface-soft text-ink',
    success: 'border-emerald-300 bg-emerald-50 text-emerald-900',
    warning: 'border-amber-300 bg-amber-50 text-amber-900',
  } as const;
  return (
    <p role="status" className={cn('rounded-lg border px-4 py-3 text-sm', tones[tone])}>
      {children}
    </p>
  );
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.title;
  if (error instanceof Error) return error.message;
  return String(error);
}

/** Normalize a caught value to an Error for error state hooks. */
export function asError(cause: unknown): Error {
  return cause instanceof Error ? cause : new Error(String(cause));
}
