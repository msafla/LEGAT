import { AlarmClock, CheckCircle2 } from 'lucide-react';
import { countdownTo, formatCountdown, formatDateTime } from '@/lib/format';
import { getServerNow } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useNow } from '@/lib/use-async';
import { cn } from '@/lib/utils';

/**
 * Deadline countdown aligned on the server clock (frozen in demo mode).
 * Real elapsed hours, robust to DST changes (SPEC §8.2).
 */
export function Countdown({
  deadline,
  label,
  className,
}: {
  deadline: string | null | undefined;
  label?: string;
  className?: string;
}) {
  const { t, lang } = useI18n();
  const tick = useNow(30000);
  const now = getServerNow(tick);
  const countdown = countdownTo(deadline, now);

  if (!deadline || !countdown) {
    return (
      <span className={cn('text-sm text-text-secondary', className)}>{t('breach.deadlines.none')}</span>
    );
  }

  const overdue = countdown.overdue;
  return (
    <span
      className={cn(
        'inline-flex flex-wrap items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium',
        overdue ? 'border-red-300 bg-red-50 text-red-900' : 'border-amber-300 bg-amber-50 text-amber-900',
        className,
      )}
    >
      {overdue ? (
        <AlarmClock className="size-3.5" aria-hidden="true" />
      ) : (
        <CheckCircle2 className="size-3.5" aria-hidden="true" />
      )}
      {label && <span>{label} · </span>}
      <span className="tabular">{formatCountdown(countdown, lang)}</span>
      <span className="sr-only">
        ({t('common.date')} : {formatDateTime(deadline, lang)})
      </span>
    </span>
  );
}
