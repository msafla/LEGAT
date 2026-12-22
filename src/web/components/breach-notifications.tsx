import { Check, Copy, FileDown, Send } from 'lucide-react';
import { useEffect, useState } from 'react';
import { GenericStatusBadge } from '@/components/badges';
import { DateTimeField, NumberField, SelectField, TextAreaField, TextField } from '@/components/fields';
import { GuidancePanel } from '@/components/guidance';
import { EmptyState, ErrorState, Loading, Notice } from '@/components/states';
import { asError } from '@/components/states';
import { Button } from '@/components/ui/button';
import { api, exportUrl } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import type { CnilNotificationDto } from '@/lib/types';
import type { CnilNotificationInput } from '../../shared/gdpr';
import { useAsync } from '@/lib/use-async';

function CopyButton({ value, label }: { value: string; label: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      className="rounded-full"
      aria-label={`${t('notifications.copyBlock')} : ${label}`}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(`${label}\n${value}`);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          /* clipboard unavailable */
        }
      }}
    >
      {copied ? <Check className="size-3.5 text-emerald-700" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
      {copied ? t('common.copied') : t('common.copy')}
    </Button>
  );
}

const text = (value: string | undefined): string | undefined => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
};

function NotificationForm({
  orgId,
  notification,
  onSaved,
}: {
  orgId: string;
  notification: CnilNotificationDto;
  onSaved: () => void;
}) {
  const { t, lang } = useI18n();
  const [form, setForm] = useState<CnilNotificationInput>(notification.data);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [sentAt, setSentAt] = useState<string | undefined>(undefined);
  const [cnilNumber, setCnilNumber] = useState<string | undefined>(undefined);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a background refresh keeps the edits not saved yet
  useEffect(() => setForm(notification.data), [notification.id, notification.revision]);

  const set = <K extends keyof CnilNotificationInput>(key: K, value: CnilNotificationInput[K]) =>
    setForm((previous) => ({ ...previous, [key]: value }));

  const save = async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await api.updateNotification(orgId, notification.id, form, { revision: notification.revision });
      setMessage(t('notifications.saved'));
      onSaved();
    } catch (cause) {
      setError(asError(cause));
    } finally {
      setBusy(false);
    }
  };

  const recordSent = async () => {
    if (!sentAt) return;
    setBusy(true);
    setError(null);
    try {
      // What is recorded as sent is what is on screen.
      const dirty = JSON.stringify(form) !== JSON.stringify(notification.data);
      const revision = dirty
        ? (await api.updateNotification(orgId, notification.id, form, { revision: notification.revision })).revision
        : notification.revision;
      await api.sendNotification(
        orgId,
        notification.id,
        { sentAt, cnilNumber: text(cnilNumber), type: form.type },
        { revision },
      );
      setMessage(t('notifications.sent'));
      onSaved();
    } catch (cause) {
      setError(asError(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <GenericStatusBadge status={notification.status} />
        <span className="text-xs text-text-secondary">
          {t('notifications.type')}: {t(`notifications.type.${notification.type}`)} · v{notification.revision}
        </span>
        {notification.ready ? (
          <span className="rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-900">
            ✓ {t('notifications.ready')}
          </span>
        ) : (
          <span className="rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-900">
            {t('notifications.notReady')} ({notification.guidance.missing.length})
          </span>
        )}
        <a
          href={exportUrl(`/orgs/${orgId}/notifications/${notification.id}/export`)}
          className="ml-auto inline-flex items-center gap-1 text-sm font-medium text-brand-primary hover:underline"
        >
          <FileDown className="size-4" aria-hidden="true" />
          PDF
        </a>
      </div>

      <p className="rounded-md border border-border-brand bg-surface-soft p-3 text-xs text-text-secondary">
        {t('notifications.legalBasis')} — {t('notifications.subtitle')}
      </p>

      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          id="notif-type"
          label={t('notifications.type')}
          value={form.type}
          onChange={(v) => set('type', v as CnilNotificationInput['type'])}
          options={(['initial', 'complementary', 'complete'] as const).map((value) => ({
            value,
            label: t(`notifications.type.${value}`),
          }))}
          allowEmpty={false}
        />
        <TextField id="notif-org" label={t('notifications.field.organizationIdentity')} value={form.organizationIdentity} onChange={(v) => set('organizationIdentity', v)} />
        <TextField id="notif-sector" label={t('notifications.field.sector')} value={form.sector} onChange={(v) => set('sector', v)} />
        <TextField id="notif-contact-name" label={t('notifications.field.contactName')} value={form.contactName} onChange={(v) => set('contactName', v)} />
        <TextField id="notif-contact-details" label={t('notifications.field.contactDetails')} value={form.contactDetails} onChange={(v) => set('contactDetails', v)} />
        <SelectField
          id="notif-comm-status"
          label={t('notifications.field.communicationStatus')}
          value={form.communicationStatus}
          onChange={(v) => set('communicationStatus', v as CnilNotificationInput['communicationStatus'])}
          options={(['done', 'planned', 'not_done'] as const).map((value) => ({
            value,
            label: t(`notifications.communicationStatus.${value}`),
          }))}
        />
        <DateTimeField id="notif-started" label={t('notifications.field.startedAt')} value={form.startedAt} onChange={(v) => set('startedAt', v)} />
        <DateTimeField id="notif-ended" label={t('notifications.field.endedAt')} value={form.endedAt} onChange={(v) => set('endedAt', v)} />
        <DateTimeField id="notif-awareness" label={t('notifications.field.awarenessAt')} value={form.awarenessAt} onChange={(v) => set('awarenessAt', v)} />
        <NumberField id="notif-people-count" label={t('notifications.field.peopleCount')} value={form.peopleCount} onChange={(v) => set('peopleCount', v)} min={0} />
        <NumberField id="notif-record-count" label={t('notifications.field.recordCount')} value={form.recordCount} onChange={(v) => set('recordCount', v)} min={0} />
      </div>

      <div className="grid gap-4">
        {(
          [
            ['nature', 'notifications.field.nature'],
            ['peopleCategories', 'notifications.field.peopleCategories'],
            ['recordCategories', 'notifications.field.recordCategories'],
            ['likelyConsequences', 'notifications.field.likelyConsequences'],
            ['measures', 'notifications.field.measures'],
            ['circumstances', 'notifications.field.circumstances'],
            ['origin', 'notifications.field.origin'],
            ['processorInvolved', 'notifications.field.processorInvolved'],
            ['otherMemberStatesExplanation', 'notifications.field.otherMemberStatesExplanation'],
            ['communicationJustification', 'notifications.field.communicationJustification'],
            ['lateReason', 'notifications.field.lateReason'],
          ] as const
        ).map(([key, labelKey]) => (
          <div key={key} className="flex flex-col gap-1">
            <TextAreaField
              id={`notif-${key}`}
              label={t(labelKey)}
              value={form[key] as string | undefined}
              onChange={(v) => set(key, v as never)}
              rows={2}
            />
            <div className="self-end">
              <CopyButton value={String(form[key] ?? '')} label={t(labelKey)} />
            </div>
          </div>
        ))}
      </div>

      <GuidancePanel guidance={notification.guidance} title={t('notifications.notReady')} />

      {error && <ErrorState error={error} />}
      {message && <Notice tone="success">{message}</Notice>}

      <div className="flex flex-wrap items-end gap-2 border-t border-border-brand pt-4">
        <Button type="button" className="rounded-full" onClick={save} disabled={busy}>
          {busy ? t('common.saving') : t('notifications.save')}
        </Button>
        {notification.status !== 'sent' && (
          <div className="ml-auto flex flex-wrap items-end gap-2">
            <DateTimeField id="notif-sent-at" label={t('notifications.field.sentAt')} value={sentAt} onChange={setSentAt} />
            <TextField id="notif-cnil-number" label={t('notifications.field.cnilNumber')} value={cnilNumber} onChange={setCnilNumber} />
            <Button type="button" variant="outline" className="rounded-full" onClick={recordSent} disabled={busy || !sentAt}>
              <Send className="size-4" aria-hidden="true" />
              {t('notifications.recordSent')}
            </Button>
          </div>
        )}
        {notification.status === 'sent' && (
          <p className="ml-auto text-sm text-text-secondary">
            {t('notifications.field.sentAt')} : {formatDateTime(notification.sentAt, lang)} · {notification.cnilNumber ?? '—'}
          </p>
        )}
      </div>
    </div>
  );
}

export function NotificationsPanel({ orgId, breachId }: { orgId: string; breachId: string }) {
  const { t } = useI18n();
  const { data, error, loading, reload } = useAsync(() => api.listNotifications(orgId, breachId), [orgId, breachId]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [createError, setCreateError] = useState<Error | null>(null);

  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  const notifications = data ?? [];
  const selected = notifications.find((item) => item.id === selectedId) ?? notifications[0] ?? null;

  const create = async () => {
    setBusy(true);
    setCreateError(null);
    try {
      // The server pre-fills the dossier from the breach, the profile and the
      // touched records (SPEC §9); an empty body is enough to start.
      const created = await api.createNotification(orgId, breachId, {});
      setSelectedId(created.id);
      reload();
    } catch (cause) {
      setCreateError(asError(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-medium">{t('notifications.title')}</h2>
          <p className="text-sm text-text-secondary">{t('notifications.subtitle')}</p>
        </div>
        <Button type="button" className="rounded-full" onClick={create} disabled={busy}>
          {t('notifications.create')}
        </Button>
      </div>
      {createError && <ErrorState error={createError} />}

      {notifications.length === 0 ? (
        <EmptyState title={t('notifications.empty')} />
      ) : (
        <div className="flex flex-col gap-4">
          {notifications.length > 1 && (
            <div className="flex flex-wrap gap-2" role="tablist" aria-label={t('notifications.title')}>
              {notifications.map((item) => (
                <Button
                  key={item.id}
                  type="button"
                  size="sm"
                  variant={selected?.id === item.id ? 'default' : 'outline'}
                  className="rounded-full"
                  onClick={() => setSelectedId(item.id)}
                >
                  {t(`notifications.type.${item.type}`)} · v{item.revision}
                  {item.parentId ? ' ↳' : ''}
                </Button>
              ))}
            </div>
          )}
          {selected && <NotificationForm orgId={orgId} notification={selected} onSaved={reload} />}
        </div>
      )}
    </div>
  );
}
