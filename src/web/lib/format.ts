import type { Lang } from '../../shared/core';
import { DEFAULT_TIME_ZONE } from '../../shared/datetime';

/** Timezone of the selected organisation: used to display and to enter times. */
let displayTimeZone = DEFAULT_TIME_ZONE;

export function setDisplayTimeZone(timeZone: string | null | undefined): void {
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: timeZone || DEFAULT_TIME_ZONE });
    displayTimeZone = timeZone || DEFAULT_TIME_ZONE;
  } catch {
    displayTimeZone = DEFAULT_TIME_ZONE;
  }
}

export function getDisplayTimeZone(): string {
  return displayTimeZone;
}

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
  timeZone = displayTimeZone,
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

/** Wall-clock offset of an IANA zone at a given instant, in milliseconds. */
function zoneOffset(instant: number, timeZone: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
      .formatToParts(new Date(instant))
      .map((part) => [part.type, Number(part.value)]),
  ) as Record<string, number>;
  const wall = Date.UTC(parts.year ?? 0, (parts.month ?? 1) - 1, parts.day, parts.hour, parts.minute, parts.second);
  return wall - Math.floor(instant / 1000) * 1000;
}

/**
 * ISO instant -> value for an <input type="datetime-local">, in the same
 * timezone as every displayed date: a person must never have to convert the
 * awareness time to UTC by hand (72 h deadline, art. 33.1).
 */
export function toDateTimeLocalValue(value: string | null | undefined, timeZone = displayTimeZone): string {
  if (!value) return '';
  const instant = Date.parse(value);
  if (Number.isNaN(instant)) return '';
  return new Date(instant + zoneOffset(instant, timeZone)).toISOString().slice(0, 16);
}

/** <input type="datetime-local"> value in the display timezone -> ISO instant. */
export function fromDateTimeLocalValue(value: string, timeZone = displayTimeZone): string | undefined {
  // Browsers emit years such as 0002 while a year is being typed.
  if (!/^[1-9]\d{3}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) return undefined;
  const wall = Date.parse(`${value.slice(0, 16)}:00Z`);
  if (Number.isNaN(wall)) return undefined;
  const guess = wall - zoneOffset(wall, timeZone);
  return new Date(wall - zoneOffset(guess, timeZone)).toISOString();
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

/** Case and accent insensitive form, as the server search uses. */
export function foldText(value: string): string {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
}
