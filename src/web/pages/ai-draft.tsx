import { Sparkles } from 'lucide-react';
import { useState } from 'react';
import { AiPastePanel, PrepareForAiButton, type AiTargetType } from '@/components/ai';
import { EmptyState, ErrorState, Loading, Notice, PageHeader } from '@/components/states';
import { Button } from '@/components/ui/button';
import { api, listAll } from '@/lib/api';
import { shortId } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { useApp } from '@/lib/store';
import type { BreachDto, RecordDto, RecordKind } from '@/lib/types';
import { useAsync } from '@/lib/use-async';
import { cn } from '@/lib/utils';

type Target = { id: string; label: string; dto: RecordDto | BreachDto };

/**
 * Standalone AI copy/paste area (SPEC §18.6): pick a target type and a target
 * (or create a new draft), prepare the prompt for your AI, paste its JSON
 * answer — strictly validated and saved as a draft only.
 */
export function AiDraftPage() {
  const { t } = useI18n();
  const { currentOrg } = useApp();
  const orgId = currentOrg?.id;

  const [targetType, setTargetType] = useState<AiTargetType>('controller_record');
  const [targetId, setTargetId] = useState<string>('');
  const [reloadNonce, setReloadNonce] = useState(0);

  const kind: RecordKind = targetType === 'processor_record' ? 'processor' : 'controller';
  const targetsQuery = useAsync(async () => {
    if (!orgId) return [] as Target[];
    if (targetType === 'breach') {
      const breaches = await listAll((query) => api.listBreaches(orgId, query));
      return breaches.map((breach) => ({
        id: breach.id,
        label: breach.data.description ?? shortId(breach.id),
        dto: breach,
      }));
    }
    const records = await listAll((query) => api.listRecords(orgId, kind, query));
    return records.map((record) => ({
      id: record.id,
      label: record.data.name ?? shortId(record.id),
      dto: record,
    }));
  }, [orgId, targetType, kind, reloadNonce]);

  if (!orgId) {
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title={t('ai.title')} />
        <EmptyState title={t('org.none')} />
      </div>
    );
  }

  const targets = targetsQuery.data ?? [];
  const selected = targets.find((target) => target.id === targetId) ?? null;
  const isNew = targetId === '__new__';

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('ai.title')} description={t('ai.subtitle')} />

      <Notice tone="warning">{t('ai.disclaimer')}</Notice>

      <div className="panel flex flex-col gap-4 p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex min-w-0 flex-col gap-1.5">
            <span className="text-sm font-medium">{t('ai.targetType')}</span>
            <select
              className="border-input bg-surface h-9 w-full rounded-md border px-3 text-sm shadow-xs"
              value={targetType}
              onChange={(event) => {
                setTargetType(event.target.value as AiTargetType);
                setTargetId('');
              }}
            >
              {(['controller_record', 'processor_record', 'breach'] as const).map((value) => (
                <option key={value} value={value}>
                  {t(`ai.targetType.${value}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1.5">
            <span className="text-sm font-medium">{t('ai.target')}</span>
            <select
              className="border-input bg-surface h-9 w-full rounded-md border px-3 text-sm shadow-xs"
              value={targetId}
              onChange={(event) => setTargetId(event.target.value)}
            >
              <option value="">{t('ai.selectTarget')}</option>
              <option value="__new__">＋ {t('common.create')}</option>
              {targets.map((target) => (
                <option key={target.id} value={target.id}>
                  {target.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        {targetsQuery.loading && <Loading />}
        {targetsQuery.error && <ErrorState error={targetsQuery.error} onRetry={targetsQuery.reload} />}
        {!targetsQuery.loading && !targetsQuery.error && targets.length === 0 && targetId !== '__new__' && (
          <p className="text-sm text-text-secondary">{t('ai.noTarget')}</p>
        )}
        {selected && (
          <div className="flex flex-wrap items-center gap-2">
            <PrepareForAiButton orgId={orgId} targetType={targetType} targetId={selected.id} currentData={selected.dto.data} />
            <Button type="button" variant="ghost" size="sm" className="rounded-full" onClick={() => setReloadNonce((n) => n + 1)}>
              {t('ai.loadTargets')}
            </Button>
          </div>
        )}
      </div>

      {(selected || isNew) && (
        <AiPastePanel
          key={`${targetType}-${targetId}`}
          orgId={orgId}
          targetType={targetType}
          target={selected?.dto}
          onApplied={() => setReloadNonce((n) => n + 1)}
        />
      )}

      {!selected && !isNew && (
        <EmptyState
          title={t('ai.selectTarget')}
          icon={<Sparkles className={cn('size-8 text-brand-primary')} />}
        />
      )}
    </div>
  );
}
