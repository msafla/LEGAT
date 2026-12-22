import type { Lang } from './core';

export const DEFAULT_TIME_ZONE = 'Europe/Paris';

/** Date and time in the organisation's zone, e.g. "15/04/2028 12:00". */
export function formatDateTime(value: string, lang: Lang, timeZone: string = DEFAULT_TIME_ZONE): string {
  const instant = new Date(value);
  if (Number.isNaN(instant.getTime())) return value;
  const format = (zone: string) => new Intl.DateTimeFormat(lang === 'fr' ? 'fr-FR' : 'en-GB', {
    timeZone: zone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
    .format(instant)
    .replace(',', '');
  try {
    return format(timeZone);
  } catch {
    return format(DEFAULT_TIME_ZONE);
  }
}
