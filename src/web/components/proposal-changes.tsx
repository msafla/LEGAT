import { useI18n } from '@/lib/i18n';
import type { MessageKey } from '@/lib/i18n';

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

/** Readable form of a field value: lists on separate lines, objects as their texts. */
export function readableValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? '✓' : '✗';
  if (Array.isArray(value)) return value.length === 0 ? '—' : value.map(readableValue).join('\n');
  if (typeof value === 'object') {
    return Object.entries(asRecord(value))
      .filter(([, item]) => item !== null && item !== undefined && item !== '')
      .map(([key, item]) => (key === 'text' || key === 'name' ? readableValue(item) : `${key} : ${readableValue(item)}`))
      .join(' · ');
  }
  return String(value);
}

/** What the assistant asks to write, field by field, next to the current value. */
export function ProposalChanges({ diff }: { diff: unknown }) {
  const { t } = useI18n();
  const { requested, before, beforeOmitted } = asRecord(diff);
  const args = asRecord(requested);
  const { orgId: _org, id: _id, expectedRevision: _revision, notificationId: _n, alertId: _a, data, ...options } = args;
  const values = { ...options, ...asRecord(data) };
  const fields = Object.keys(values);
  const current = before ? asRecord(before) : null;
  const updates = Boolean(args.id ?? args.notificationId ?? args.alertId);
  const label = (field: string) => {
    const key = `field.${field}`;
    const text = t(key as MessageKey);
    return !text || text === key ? field : text;
  };

  return (
    <div className="flex flex-col gap-2">
      {fields.length > 0 && (
        <div className="table-scroll rounded-md border border-border-brand">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border-brand text-left text-xs text-text-secondary">
                <th className="px-3 py-2 font-medium">{t('proposals.field')}</th>
                {current && <th className="px-3 py-2 font-medium">{t('proposals.before')}</th>}
                <th className="px-3 py-2 font-medium">{current ? t('proposals.after') : t('proposals.change')}</th>
              </tr>
            </thead>
            <tbody>
              {fields.map((field) => (
                <tr key={field} className="border-b border-border-brand align-top last:border-0">
                  <th scope="row" className="px-3 py-2 text-left font-medium">{label(field)}</th>
                  {current && <td className="px-3 py-2 whitespace-pre-line text-text-secondary">{readableValue(current[field])}</td>}
                  <td className="px-3 py-2 whitespace-pre-line">{readableValue(values[field])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {(beforeOmitted === true || (updates && !current)) && (
        <p className="text-xs text-text-secondary">{t('proposals.beforeUnavailable')}</p>
      )}
    </div>
  );
}
