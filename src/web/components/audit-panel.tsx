import { ScrollText } from 'lucide-react';
import { useEffect, useState } from 'react';
import { asError, EmptyState, ErrorState, Loading } from '@/components/states';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import type { MessageKey } from '@/lib/i18n';
import type { AuditEvent } from '@/lib/types';

/** Top-level fields whose value differs between the two snapshots of an event. */
export function changedFields(before: unknown, after: unknown): string[] {
  const asRecord = (value: unknown) => (value && typeof value === 'object' ? (value as Record<string, unknown>) : {});
  const flatten = (value: unknown) => {
    const { data, ...rest } = asRecord(value);
    return { ...rest, ...asRecord(data) };
  };
  const left = flatten(before);
  const right = flatten(after);
  const technical = new Set(['revision', 'updatedAt', 'createdAt', 'guidance', 'id', 'orgId']);
  return [...new Set([...Object.keys(left), ...Object.keys(right)])].filter(
    (key) => !technical.has(key) && JSON.stringify(left[key]) !== JSON.stringify(right[key]),
  );
}

/** Name of the entity an event is about, when its snapshot carries one. */
export function subjectName(event: Pick<AuditEvent, 'before' | 'after'>): string | null {
  for (const snapshot of [event.after, event.before]) {
    if (!snapshot || typeof snapshot !== 'object') continue;
    const record = snapshot as Record<string, unknown>;
    const data = record.data && typeof record.data === 'object' ? (record.data as Record<string, unknown>) : {};
    const name = data.name ?? record.name ?? record.displayName ?? data.description ?? record.label;
    if (typeof name === 'string' && name) return name.length > 90 ? `${name.slice(0, 89)}…` : name;
  }
  return null;
}

/** Append-only audit journal of an organisation, newest first (SPEC §25). */
export function AuditPanel({ orgId }: { orgId: string }) {
  const { t, lang } = useI18n();
  const [events, setEvents] = useState<AuditEvent[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const load = async (from: string | null) => {
    setBusy(true);
    setError(null);
    try {
      const page = await api.listAuditEvents(orgId, { limit: 50, cursor: from ?? undefined });
      setEvents((previous) => (from && previous ? [...previous, ...page.items] : page.items));
      setCursor(page.nextCursor);
    } catch (cause) {
      setError(asError(cause));
    } finally {
      setBusy(false);
    }
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: first page of the selected organisation only
  useEffect(() => {
    void load(null);
  }, [orgId]);

  // `t` returns the key itself when a text is missing: show the raw code instead.
  const label = (key: string, fallback: string) => {
    const text = t(key as MessageKey);
    return !text || text === key ? fallback : text;
  };
  const actorLabel = (actor: string | null | undefined) => {
    if (!actor) return '—';
    const [kind, id] = actor.split(':');
    if (kind === 'local') return t('audit.actor.local');
    // The end of a time-ordered identifier is its distinctive part.
    if (kind === 'api-key' && id) return `${t('audit.actor.key')} …${id.slice(-6)}`;
    if (kind === 'user' && id) return `${t('audit.actor.user')} …${id.slice(-6)}`;
    return actor;
  };

  if (error) return <ErrorState error={error} onRetry={() => void load(null)} />;
  if (!events) return <Loading />;
  if (events.length === 0) return <EmptyState title={t('audit.empty')} icon={<ScrollText className="size-8" />} />;

  return (
    <section className="flex flex-col gap-4" aria-label={t('audit.title')}>
      <p className="max-w-prose text-sm text-text-secondary">{t('audit.subtitle')}</p>
      <ol className="panel flex flex-col divide-y divide-border-brand">
        {events.map((event) => {
          const changes = event.before && event.after ? changedFields(event.before, event.after) : [];
          return (
            <li key={event.id} className="flex flex-col gap-1 px-4 py-3 text-sm">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="tabular text-xs text-text-secondary">{formatDateTime(event.at, lang)}</span>
                <span className="font-medium">{t(`audit.entity.${event.entityType}` as MessageKey)}</span>
                <span className="rounded-full bg-surface-soft px-2 py-0.5 text-xs">{label(`audit.action.${event.action}`, event.action)}</span>
                <span className="text-xs text-text-secondary">
                  {actorLabel(event.actor)} · {t(`audit.source.${event.source}`)}
                  {event.mcpClient && ` · ${event.mcpClient}`}
                </span>
              </div>
              {subjectName(event) && <p>{subjectName(event)}</p>}
              {changes.length > 0 && (
                <p className="text-xs text-text-secondary">
                  {t('audit.changes')} {changes.map((field) => label(`field.${field}`, field)).join(', ')}
                </p>
              )}
              <details className="text-xs">
                <summary className="cursor-pointer text-brand-primary">{t('audit.details')}</summary>
                <pre className="mt-1 max-h-64 overflow-auto rounded-md bg-surface-soft p-3">
                  {JSON.stringify({ action: event.action, actor: event.actor, entityId: event.entityId, before: event.before, after: event.after }, null, 2)}
                </pre>
              </details>
            </li>
          );
        })}
      </ol>
      {cursor && (
        <div>
          <Button type="button" variant="outline" className="rounded-full" onClick={() => void load(cursor)} disabled={busy}>
            {busy ? t('common.loading') : t('common.loadMore')}
          </Button>
        </div>
      )}
    </section>
  );
}
