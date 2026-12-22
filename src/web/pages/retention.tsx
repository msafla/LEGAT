import { AlertTriangle, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { EmptyState, ErrorState, Loading, Notice, PageHeader } from '@/components/states';
import { asError } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api } from '@/lib/api';
import { formatDateTime, shortId } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { useApp } from '@/lib/store';
import type { RetentionCandidate } from '@/lib/types';
import { useAsync } from '@/lib/use-async';

/**
 * Retention candidates (SPEC §20). Erasure is never automatic and happens only
 * here, in the interface, with double confirmation — the browser-only
 * /internal/ui route (SPEC §16.2), never the public API or MCP.
 */
export function RetentionPage() {
  const { t, lang } = useI18n();
  const { currentOrg } = useApp();
  const orgId = currentOrg?.id;
  const { data, error, loading, reload } = useAsync(
    () => (orgId ? api.retentionCandidates(orgId) : Promise.resolve(null)),
    [orgId],
  );

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmation, setConfirmation] = useState('');
  const [adminConfirmed, setAdminConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<Error | null>(null);
  const [result, setResult] = useState<{ erased: RetentionCandidate[]; pvSha256: string } | null>(null);

  if (!orgId) {
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title={t('retention.title')} />
        <EmptyState title={t('org.none')} />
      </div>
    );
  }
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  const candidates = data ?? [];

  const toggle = (candidate: RetentionCandidate) => {
    const key = `${candidate.entityType}:${candidate.entityId}`;
    const next = new Set(selected);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setSelected(next);
  };

  const purge = async () => {
    setBusy(true);
    setActionError(null);
    setResult(null);
    try {
      const entityIds = candidates
        .filter((candidate) => selected.has(`${candidate.entityType}:${candidate.entityId}`))
        .map((candidate) => candidate.entityId);
      const value = await api.purgeRetention(orgId, {
        entityIds,
        confirmation: 'EFFACER',
        adminConfirmation: 'CONFIRMED',
      });
      setResult(value);
      setSelected(new Set());
      setConfirmation('');
      setAdminConfirmed(false);
      reload();
    } catch (cause) {
      setActionError(asError(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('retention.title')} description={t('retention.subtitle')} />

      <Notice tone="warning">
        <span className="flex items-start gap-2">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {t('retention.notice')}
        </span>
      </Notice>

      {result && (
        <Notice tone="success">
          {result.erased.length} {t('retention.erased')} SHA-256 <code className="text-xs">{result.pvSha256}</code>
        </Notice>
      )}
      {actionError && <ErrorState error={actionError} />}

      {candidates.length === 0 ? (
        <EmptyState title={t('retention.empty')} icon={<Trash2 className="size-8" />} />
      ) : (
        <div className="panel table-scroll">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border-brand text-left text-text-secondary">
                <th className="px-4 py-3 font-medium">
                  <span className="sr-only">{t('common.actions')}</span>
                </th>
                <th className="px-4 py-3 font-medium">{t('retention.entityType')}</th>
                <th className="px-4 py-3 font-medium">{t('audit.entity')}</th>
                <th className="px-4 py-3 font-medium">{t('retention.closedAt')}</th>
                <th className="px-4 py-3 font-medium">{t('retention.eraseAfter')}</th>
              </tr>
            </thead>
            <tbody>
              {candidates.map((candidate) => {
                const key = `${candidate.entityType}:${candidate.entityId}`;
                return (
                  <tr key={key} className="border-b border-border-brand last:border-0 hover:bg-surface-soft">
                    <td className="px-4 py-3">
                      <input
                        type="checkbox"
                        className="size-4"
                        checked={selected.has(key)}
                        onChange={() => toggle(candidate)}
                        aria-label={`${t('retention.select')} ${candidate.label ?? ''} (${candidate.entityId})`}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-full border border-border-brand bg-surface-soft px-2.5 py-0.5 text-xs">
                        {t(`retention.entityType.${candidate.entityType}`)}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {candidate.label ? <span className="font-medium">{candidate.label}</span> : <code className="text-xs">{shortId(candidate.entityId, 12)}</code>}
                    </td>
                    <td className="tabular px-4 py-3">{formatDateTime(candidate.closedAt, lang)}</td>
                    <td className="tabular px-4 py-3">{formatDateTime(candidate.eraseAfter, lang)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <span className="table-scroll-hint px-4 pb-2" aria-hidden="true">
            ← →
          </span>
        </div>
      )}

      {candidates.length > 0 && (
        <div className="panel flex flex-col gap-4 border-red-300 p-5">
          <h2 className="flex items-center gap-2 font-medium text-red-900">
            <Trash2 className="size-5" aria-hidden="true" />
            {t('retention.eraseSelected')} ({selected.size})
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="purge-confirmation">{t('retention.typeToConfirm')}</Label>
              <Input
                id="purge-confirmation"
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
                autoComplete="off"
              />
            </div>
            <label className="flex items-center gap-2 self-end text-sm">
              <input
                type="checkbox"
                className="size-4"
                checked={adminConfirmed}
                onChange={(event) => setAdminConfirmed(event.target.checked)}
              />
              {t('retention.adminConfirm')}
            </label>
          </div>
          <div>
            <Button
              type="button"
              variant="destructive"
              className="rounded-full"
              disabled={busy || selected.size === 0 || confirmation !== 'EFFACER' || !adminConfirmed}
              onClick={purge}
            >
              {busy ? t('retention.erasing') : t('retention.erase')}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
