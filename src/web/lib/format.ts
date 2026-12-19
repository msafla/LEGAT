import type { Lang } from '../../shared/core';

/** Civil date (YYYY-MM-DD) -> localized short date. */
export function formatDate(value: string | null | undefined, lang: Lang): string {
  if (!value) return '—';
  const date = value.length === 10 ? new Date(`${value}T00:00:00Z`) : new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(lang === 'fr' ? 'fr-FR' : 'en-GB', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

/** ISO instant -> localized date + time in the given IANA timezone. */
export function formatDateTime(
  value: string | null | undefined,
  lang: Lang,
  timeZone = 'Europe/Paris',
): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  try {
    return new Intl.DateTimeFormat(lang === 'fr' ? 'fr-FR' : 'en-GB', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone,
    }).format(date);
  } catch {
    return formatDateTime(value, lang, 'UTC');
  }
}

/** ISO instant -> value for an <input type="datetime-local"> (UTC). */
export function toDateTimeLocalValue(value: string | null | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}T${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
}

/** <input type="datetime-local"> value (interpreted as UTC) -> ISO instant. */
export function fromDateTimeLocalValue(value: string): string | undefined {
  if (!value) return undefined;
  const date = new Date(`${value}:00Z`);
  if (Number.isNaN(date.getTime())) return undefined;
  return date.toISOString();
}

export type Countdown = {
  totalMinutes: number;
  overdue: boolean;
  days: number;
  hours: number;
  minutes: number;
};

/** Real elapsed time between two instants (robust to DST changes). */
export function countdownTo(deadline: string | null | undefined, now: number): Countdown | null {
  if (!deadline) return null;
  const target = Date.parse(deadline);
  if (Number.isNaN(target)) return null;
  const diffMinutes = Math.round((target - now) / 60000);
  const overdue = diffMinutes < 0;
  const abs = Math.abs(diffMinutes);
  return {
    totalMinutes: diffMinutes,
    overdue,
    days: Math.floor(abs / 1440),
    hours: Math.floor((abs % 1440) / 60),
    minutes: abs % 60,
  };
}

export function formatCountdown(countdown: Countdown, lang: Lang): string {
  const { days, hours, minutes, overdue } = countdown;
  const parts: string[] = [];
  if (days > 0) parts.push(lang === 'fr' ? `${days} j` : `${days} d`);
  if (hours > 0 || days > 0) parts.push(lang === 'fr' ? `${hours} h` : `${hours} h`);
  if (days === 0) parts.push(lang === 'fr' ? `${minutes} min` : `${minutes} min`);
  const body = parts.join(' ');
  if (overdue) return lang === 'fr' ? `Dépassé de ${body}` : `Overdue by ${body}`;
  return lang === 'fr' ? `${body} restant${days + hours + minutes > 1 ? 's' : ''}` : `${body} left`;
}

/** Truncate a long identifier for display. */
export function shortId(id: string, size = 8): string {
  return id.length <= size ? id : `${id.slice(0, size)}…`;
}
