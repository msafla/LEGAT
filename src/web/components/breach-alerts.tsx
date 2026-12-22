import { FileDown, PackageOpen, Send, Upload } from 'lucide-react';
import { useEffect, useState } from 'react';
import { GenericStatusBadge } from '@/components/badges';
import { DateTimeField, NumberField, SelectField, TextAreaField, TextField } from '@/components/fields';
import { EmptyState, ErrorState, Loading, Notice } from '@/components/states';
import { asError } from '@/components/states';
import { Button } from '@/components/ui/button';
import { api, listAll, exportUrl, isApiError } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { useApp } from '@/lib/store';
import type { PartyDto, ProcessorAlertDto } from '@/lib/types';
import type { ProcessorAlertInput, ProcessorAlertPackage } from '../../shared/gdpr';
import { useAsync } from '@/lib/use-async';

const text = (value: string | undefined): string | undefined => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
};

function AlertForm({
  orgId,
  breachId,
  clients,
  existing,
  onSaved,
}: {
  orgId: string;
  breachId: string;
  clients: PartyDto[];
  existing: ProcessorAlertDto | null;
  onSaved: () => void;
}) {
  const { t, lang } = useI18n();
  const [form, setForm] = useState<ProcessorAlertInput>({
    clientId: existing?.clientId ?? clients[0]?.id ?? '',
    language: existing?.language,
    ...existing?.content,
  });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [sentAt, setSentAt] = useState<string | undefined>(undefined);
  const [sendMethod, setSendMethod] = useState<string | undefined>(undefined);
  const [pkg, setPkg] = useState<ProcessorAlertPackage | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a background refresh keeps the edits not saved yet
  useEffect(() => {
    setForm({ clientId: existing?.clientId ?? clients[0]?.id ?? '', language: existing?.language, ...existing?.content });
    setPkg(null);
  }, [existing?.id, existing?.revision, clients.length]);

  const set = <K extends keyof ProcessorAlertInput>(key: K, value: ProcessorAlertInput[K]) =>
    setForm((previous) => ({ ...previous, [key]: value }));

  const stored = { clientId: existing?.clientId ?? clients[0]?.id ?? '', language: existing?.language, ...existing?.content };
  // Only the stored version can be recorded as sent: never a text that exists on screen only.
  const dirty = existing !== null && JSON.stringify(form) !== JSON.stringify(stored);

  const save = async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      // No PATCH exists for alerts: each save creates a new versioned package
      // for the client (SPEC §10.4, compléments versionnés).
      await api.createAlert(orgId, breachId, {
        ...form,
        clientId: form.clientId,
        processorIdentity: text(form.processorIdentity),
        followUpContact: text(form.followUpContact),
      });
      setMessage(t('alerts.saved'));
      onSaved();
    } catch (cause) {
      setError(asError(cause));
    } finally {
      setBusy(false);
    }
  };

  const recordSent = async () => {
    if (!existing || !sentAt) return;
    setBusy(true);
    setError(null);
    try {
      await api.sendAlert(
        orgId,
        existing.id,
        { sentAt, sendMethod: text(sendMethod) },
        { revision: existing.revision },
      );
      setMessage(t('alerts.sent'));
      onSaved();
    } catch (cause) {
      setError(asError(cause));
    } finally {
      setBusy(false);
    }
  };

  const loadPackage = async () => {
    if (!existing) return;
    setError(null);
    try {
      setPkg(await api.getAlertPackage(orgId, existing.id));
    } catch (cause) {
      setError(asError(cause));
    }
  };

  return (
    <div className="flex flex-col gap-4 rounded-lg border border-border-brand p-4">
      <div className="flex flex-wrap items-center gap-2">
        {existing && <GenericStatusBadge status={existing.status} />}
        {existing && (
          <span className="text-xs text-text-secondary">
            {t('alerts.version')} {existing.version} · {t('common.revision')} {existing.revision}
          </span>
        )}
        {existing && (
          <a
            href={exportUrl(`/orgs/${orgId}/alerts/${existing.id}/export`)}
            className="ml-auto inline-flex items-center gap-1 text-sm font-medium text-brand-primary hover:underline"
          >
            <FileDown className="size-4" aria-hidden="true" />
            PDF
          </a>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          id="alert-client"
          label={t('alerts.client')}
          required
          value={form.clientId}
          onChange={(v) => set('clientId', v ?? '')}
          options={clients.map((client) => ({ value: client.id, label: client.name }))}
          allowEmpty={false}
        />
        <SelectField
          id="alert-language"
          label={t('alerts.language')}
          value={form.language}
          onChange={(v) => set('language', v as ProcessorAlertInput['language'])}
          options={[
            { value: 'fr', label: t('lang.fr') },
            { value: 'en', label: t('lang.en') },
          ]}
        />
        <TextField id="alert-processor" label={t('alerts.field.processorIdentity')} value={form.processorIdentity} onChange={(v) => set('processorIdentity', v)} />
        <TextField id="alert-contact" label={t('alerts.field.followUpContact')} value={form.followUpContact} onChange={(v) => set('followUpContact', v)} />
        <DateTimeField id="alert-awareness" label={t('alerts.field.awarenessAt')} value={form.awarenessAt} onChange={(v) => set('awarenessAt', v)} />
        <DateTimeField id="alert-next" label={t('alerts.field.nextComplementAt')} value={form.nextComplementAt} onChange={(v) => set('nextComplementAt', v)} />
        <NumberField id="alert-people" label={t('alerts.field.peopleCount')} value={form.peopleCount} onChange={(v) => set('peopleCount', v)} min={0} />
        <NumberField id="alert-records" label={t('alerts.field.recordCount')} value={form.recordCount} onChange={(v) => set('recordCount', v)} min={0} />
      </div>

      <div className="grid gap-4">
        {(
          [
            ['processingAndContract', 'alerts.field.processingAndContract'],
            ['description', 'alerts.field.description'],
            ['nature', 'alerts.field.nature'],
            ['circumstances', 'alerts.field.circumstances'],
            ['dataCategories', 'alerts.field.dataCategories'],
            ['peopleCategories', 'alerts.field.peopleCategories'],
            ['likelyConsequences', 'alerts.field.likelyConsequences'],
            ['measuresTaken', 'alerts.field.measuresTaken'],
            ['subprocessors', 'alerts.field.subprocessors'],
            ['unknownElements', 'alerts.field.unknownElements'],
          ] as const
        ).map(([key, labelKey]) => (
          <TextAreaField
            key={key}
            id={`alert-${key}`}
            label={t(labelKey)}
            value={form[key] as string | undefined}
            onChange={(v) => set(key, v as never)}
            rows={2}
          />
        ))}
      </div>

      {dirty && <Notice tone="warning">{t('alerts.unsaved')}</Notice>}
      {error && <ErrorState error={error} />}
      {message && <Notice tone="success">{message}</Notice>}

      <div className="flex flex-wrap items-center gap-2 border-t border-border-brand pt-4">
        <Button type="button" className="rounded-full" onClick={save} disabled={busy || !form.clientId}>
          {busy ? t('common.saving') : t('alerts.save')}
        </Button>
        {existing && (
          <Button type="button" variant="outline" className="rounded-full" onClick={loadPackage} disabled={busy}>
            <PackageOpen className="size-4" aria-hidden="true" />
            {t('alerts.package')}
          </Button>
        )}
      </div>

      {pkg && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-medium">{t('alerts.package')}</h3>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="rounded-full"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(JSON.stringify(pkg, null, 2));
                  } catch {
                    /* ignore */
                  }
                }}
              >
                {t('alerts.copyPackage')}
              </Button>
              <a
                href={exportUrl(`/orgs/${orgId}/alerts/${existing?.id}/export`, { format: 'json' })}
                className="inline-flex items-center gap-1 text-xs font-medium text-brand-primary hover:underline"
              >
                <FileDown className="size-3.5" aria-hidden="true" />
                JSON
              </a>
            </div>
          </div>
          <pre className="max-h-72 overflow-auto rounded-md bg-surface-soft p-3 text-xs">{JSON.stringify(pkg, null, 2)}</pre>
        </div>
      )}

      {existing && existing.status !== 'sent' && (
        <div className="flex flex-wrap items-end gap-2 border-t border-border-brand pt-4">
          <DateTimeField id="alert-sent-at" label={t('alerts.field.sentAt')} value={sentAt} onChange={setSentAt} />
          <TextField id="alert-send-method" label={t('alerts.field.sendMethod')} value={sendMethod} onChange={setSendMethod} />
          <Button type="button" variant="outline" className="rounded-full" onClick={recordSent} disabled={busy || !sentAt || dirty}>
            <Send className="size-4" aria-hidden="true" />
            {t('alerts.recordSent')}
          </Button>
        </div>
      )}
      {existing?.status === 'sent' && (
        <p className="text-sm text-text-secondary">
          {t('alerts.field.sentAt')} : {formatDateTime(existing.sentAt, lang)} · {existing.sendMethod ?? '—'}
          {existing.acknowledgementAt && ` · ${t('alerts.field.acknowledgementAt')} : ${formatDateTime(existing.acknowledgementAt, lang)}`}
        </p>
      )}
    </div>
  );
}

export function AlertsPanel({ orgId, breachId }: { orgId: string; breachId: string }) {
  const { t } = useI18n();
  const { currentOrg } = useApp();
  const { data, error, loading, reload } = useAsync(() => api.listAlerts(orgId, breachId), [orgId, breachId]);
  const partiesQuery = useAsync(() => listAll((query) => api.listParties(orgId, query)), [orgId]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  const alerts = data ?? [];
  const clients = (partiesQuery.data ?? []).filter((party) => party.types.includes('client'));
  const selected = alerts.find((item) => item.id === selectedId) ?? null;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-medium">{t('alerts.title')}</h2>
          <p className="text-sm text-text-secondary">{t('alerts.subtitle')}</p>
        </div>
        <Button type="button" className="rounded-full" onClick={() => { setSelectedId(null); setCreating(true); }} disabled={clients.length === 0}>
          {t('alerts.create')}
        </Button>
      </div>

      {currentOrg && clients.length === 0 && <Notice tone="warning">{t('parties.empty')}</Notice>}

      {alerts.length === 0 && !creating ? (
        <EmptyState title={t('alerts.empty')} />
      ) : (
        <div className="flex flex-col gap-4">
          {alerts.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {alerts.map((alert) => (
                <Button
                  key={alert.id}
                  type="button"
                  size="sm"
                  variant={selected?.id === alert.id ? 'default' : 'outline'}
                  className="rounded-full"
                  onClick={() => {
                    setSelectedId(alert.id);
                    setCreating(false);
                  }}
                >
                  {clients.find((client) => client.id === alert.clientId)?.name ?? alert.clientId} · v{alert.version}
                </Button>
              ))}
            </div>
          )}
          {selected && (
            <AlertForm orgId={orgId} breachId={breachId} clients={clients} existing={selected} onSaved={reload} />
          )}
          {creating && (
            <AlertForm orgId={orgId} breachId={breachId} clients={clients} existing={null} onSaved={reload} />
          )}
        </div>
      )}
    </div>
  );
}

/** Import a processor alert package on the controller side (SPEC §10.5). */
export function ImportAlertPanel({ orgId, onImported }: { orgId: string; onImported: (breachId: string) => void }) {
  const { t } = useI18n();
  const [text2, setText2] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const importPackage = async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const parsed = JSON.parse(text2) as ProcessorAlertPackage;
      const imported = await api.importProcessorAlert(orgId, parsed);
      setMessage(t('breaches.created'));
      setText2('');
      onImported(imported.breach.id);
    } catch (cause) {
      setError(isApiError(cause) ? cause.title : t('common.invalidJson'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <details className="panel p-5">
      <summary className="flex cursor-pointer items-center gap-2 text-sm font-medium">
        <Upload className="size-4 text-brand-primary" aria-hidden="true" />
        {t('alerts.import')}
      </summary>
      <div className="mt-3 flex flex-col gap-3">
        <p className="text-xs text-text-secondary">{t('breach.deadlines.imported')}</p>
        <TextAreaField
          id="import-alert-package"
          label={t('alerts.importLabel')}
          value={text2}
          onChange={(v) => setText2(v ?? '')}
          rows={6}
        />
        {error && <Notice tone="warning">{error}</Notice>}
        {message && <Notice tone="success">{message}</Notice>}
        <div>
          <Button type="button" variant="outline" className="rounded-full" onClick={importPackage} disabled={busy || text2.trim().length < 2}>
            {busy ? t('common.saving') : t('common.create')}
          </Button>
        </div>
      </div>
    </details>
  );
}
