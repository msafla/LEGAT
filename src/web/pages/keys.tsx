import { Check, Copy, KeyRound, Plus, ShieldCheck, ShieldX } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { GenericStatusBadge } from '@/components/badges';
import { ProposalChanges } from '@/components/proposal-changes';
import { CheckboxField, DateTimeField, TextField } from '@/components/fields';
import { EmptyState, ErrorState, Loading, Notice, PageHeader } from '@/components/states';
import { asError } from '@/components/states';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api, getServerNow } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import type { MessageKey } from '@/lib/i18n';
import { useApp } from '@/lib/store';
import type { ApiKeyCreated, ApiKeyDto, ApiScope, ProposalDto } from '@/lib/types';
import { ApiScopeSchema, type ApiKeyCreate } from '../../shared/gdpr';
import { useAsync } from '@/lib/use-async';
import { cn } from '@/lib/utils';

const ALL_SCOPES = ApiScopeSchema.options as ApiScope[];
const WRITE_SCOPES = ALL_SCOPES.filter((scope) => !scope.endsWith(':read') && !scope.startsWith('exports:'));

function ScopeCheckboxes({
  selected,
  onChange,
  assistantAi = false,
}: {
  selected: ApiScope[];
  onChange: (scopes: ApiScope[]) => void;
  assistantAi?: boolean;
}) {
  const { t } = useI18n();
  const groups = new Map<string, ApiScope[]>();
  for (const scope of ALL_SCOPES) {
    if (assistantAi && scope.startsWith('accounts:')) continue;
    const domain = scope.split(':')[0] ?? scope;
    groups.set(domain, [...(groups.get(domain) ?? []), scope]);
  }
  const toggle = (scope: ApiScope, checked: boolean) => {
    const next = new Set(selected);
    if (checked) next.add(scope);
    else next.delete(scope);
    onChange([...next]);
  };
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-sm font-medium">{t('keys.scopes')}</legend>
      <p className="text-xs text-text-secondary">{t('keys.scopesHint')}</p>
      <div className="grid max-h-72 gap-3 overflow-y-auto rounded-md border border-border-brand p-3 sm:grid-cols-2">
        {[...groups.entries()].map(([domain, scopes]) => (
          <div key={domain}>
            <p className="mb-1 text-xs font-semibold tracking-wide text-text-secondary uppercase">{domain}</p>
            <div className="flex flex-col gap-1">
              {scopes.map((scope) => (
                <CheckboxField
                  key={scope}
                  id={`scope-${scope}`}
                  label={scope}
                  checked={selected.includes(scope)}
                  onChange={(checked) => toggle(scope, checked)}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    </fieldset>
  );
}

function CreateKeyDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: () => void;
}) {
  const { t } = useI18n();
  const { orgs } = useApp();
  const [label, setLabel] = useState('');
  const [type, setType] = useState<'integration' | 'assistant_ai'>('integration');
  const [scopes, setScopes] = useState<ApiScope[]>(['definitions:read']);
  const [orgIds, setOrgIds] = useState<string[]>(orgs.map((org) => org.id));
  const [expiresAt, setExpiresAt] = useState<string | undefined>(undefined);
  const [modes, setModes] = useState<Record<string, 'direct' | 'approval'>>({});
  const [locations, setLocations] = useState<Record<string, 'assistant_or_astree' | 'astree_only'>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [created, setCreated] = useState<ApiKeyCreated | null>(null);
  const [copied, setCopied] = useState(false);

  const selectedWriteScopes = scopes.filter((scope) => WRITE_SCOPES.includes(scope));

  const changeType = (nextType: 'integration' | 'assistant_ai') => {
    setType(nextType);
    if (nextType === 'assistant_ai') {
      setScopes((previous) => previous.filter((scope) => !scope.startsWith('accounts:')));
    }
  };

  const submit = async () => {
    setBusy(true);
    setError(null);
    const body: ApiKeyCreate = {
      label: label.trim(),
      type,
      scopes,
      orgIds,
      expiresAt,
      modes:
        type === 'assistant_ai'
          ? selectedWriteScopes.map((scope) => ({
              scope,
              mode: modes[scope] ?? 'approval',
              location: locations[scope] ?? 'assistant_or_astree',
            }))
          : undefined,
    };
    try {
      const result = await api.createKey(body);
      setCreated(result);
      onCreated();
    } catch (cause) {
      setError(asError(cause));
    } finally {
      setBusy(false);
    }
  };

  const closeAll = (open: boolean) => {
    onOpenChange(open);
    if (!open) {
      setCreated(null);
      setLabel('');
      setScopes(['definitions:read']);
      setModes({});
      setLocations({});
      setError(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={closeAll}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        {created ? (
          <>
            <DialogHeader>
              <DialogTitle>{t('keys.secretTitle')}</DialogTitle>
              <DialogDescription>{t('keys.secretWarning')}</DialogDescription>
            </DialogHeader>
            <div className="flex items-center gap-2 rounded-md border border-brand-primary/40 bg-surface-soft p-3">
              <code className="flex-1 break-all text-sm font-semibold text-brand-primary">{created.secret}</code>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="rounded-full"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(created.secret);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2000);
                  } catch {
                    /* ignore */
                  }
                }}
              >
                {copied ? <Check className="size-4 text-emerald-700" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
                {copied ? t('common.copied') : t('keys.copySecret')}
              </Button>
            </div>
            <p className="text-xs text-text-secondary">
              {created.key.prefix}…{created.key.lastFour}
            </p>
            <DialogFooter>
              <Button type="button" className="rounded-full" onClick={() => closeAll(false)}>
                {t('common.close')}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>{t('keys.create')}</DialogTitle>
              <DialogDescription>{t('keys.subtitle')}</DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-4">
              <TextField id="key-label" label={t('keys.label')} required value={label} onChange={(v) => setLabel(v ?? "")} />
              <fieldset className="flex flex-col gap-2">
                <legend className="text-sm font-medium">{t('keys.type')}</legend>
                <div className="flex flex-wrap gap-4">
                  {(['integration', 'assistant_ai'] as const).map((value) => (
                    <label key={value} className="flex cursor-pointer items-center gap-2 text-sm">
                      <input
                        type="radio"
                        name="key-type"
                        value={value}
                        checked={type === value}
                        onChange={() => changeType(value)}
                        className="size-4"
                      />
                      {t(`keys.type.${value}`)}
                    </label>
                  ))}
                </div>
              </fieldset>
              {type === 'assistant_ai' && (
                <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">{t('keys.aiWarning')}</p>
              )}
              <ScopeCheckboxes
                selected={scopes}
                onChange={setScopes}
                assistantAi={type === 'assistant_ai'}
              />
              {type === 'assistant_ai' && scopes.includes('organisations:write') && (
                <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
                  {t('keys.orgWriteGlobalWarning')}
                </p>
              )}
              <fieldset className="flex flex-col gap-2">
                <legend className="text-sm font-medium">{t('keys.orgs')}</legend>
                <div className="flex flex-wrap gap-3">
                  {orgs.map((org) => (
                    <CheckboxField
                      key={org.id}
                      id={`key-org-${org.id}`}
                      label={org.name}
                      checked={orgIds.includes(org.id)}
                      onChange={(checked) =>
                        setOrgIds((previous) =>
                          checked ? [...previous, org.id] : previous.filter((id) => id !== org.id),
                        )
                      }
                    />
                  ))}
                </div>
              </fieldset>
              <DateTimeField id="key-expires" label={t('keys.expiresAt')} value={expiresAt} onChange={setExpiresAt} />
              {type === 'assistant_ai' && selectedWriteScopes.length > 0 && (
                <fieldset className="flex flex-col gap-2">
                  <legend className="text-sm font-medium">{t('keys.modes')}</legend>
                  <div className="flex flex-col gap-2">
                    {selectedWriteScopes.map((scope) => (
                      <div key={scope} className="flex flex-wrap items-center gap-2 rounded-md border border-border-brand p-2">
                        <code className="flex-1 text-xs">{scope}</code>
                        <label className="flex items-center gap-1 text-xs">
                          <input
                            type="radio"
                            name={`mode-${scope}`}
                            checked={(modes[scope] ?? 'approval') === 'direct'}
                            onChange={() => setModes((previous) => ({ ...previous, [scope]: 'direct' }))}
                          />
                          {t('keys.mode.direct')}
                        </label>
                        <label className="flex items-center gap-1 text-xs">
                          <input
                            type="radio"
                            name={`mode-${scope}`}
                            checked={(modes[scope] ?? 'approval') === 'approval'}
                            onChange={() => setModes((previous) => ({ ...previous, [scope]: 'approval' }))}
                          />
                          {t('keys.mode.approval')}
                        </label>
                        <label className="flex items-center gap-1 text-xs">
                          <input
                            type="radio"
                            name={`location-${scope}`}
                            checked={(locations[scope] ?? 'assistant_or_astree') === 'assistant_or_astree'}
                            onChange={() => setLocations((previous) => ({ ...previous, [scope]: 'assistant_or_astree' }))}
                          />
                          {t('keys.location.assistant_or_astree')}
                        </label>
                        <label className="flex items-center gap-1 text-xs">
                          <input
                            type="radio"
                            name={`location-${scope}`}
                            checked={locations[scope] === 'astree_only'}
                            onChange={() => setLocations((previous) => ({ ...previous, [scope]: 'astree_only' }))}
                          />
                          {t('keys.location.astree_only')}
                        </label>
                      </div>
                    ))}
                  </div>
                </fieldset>
              )}
              {error && <ErrorState error={error} />}
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" className="rounded-full" onClick={() => closeAll(false)}>
                {t('common.cancel')}
              </Button>
              <Button
                type="button"
                className="rounded-full"
                onClick={submit}
                disabled={busy || !label.trim() || scopes.length === 0 || orgIds.length === 0}
              >
                {busy ? t('common.saving') : t('common.create')}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function KeysPanel() {
  const { t, lang } = useI18n();
  const { data, error, loading, reload } = useAsync(() => api.listKeys(), []);
  const [createOpen, setCreateOpen] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<ApiKeyDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<Error | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  const keys = data ?? [];
  const now = getServerNow();

  const revoke = async () => {
    if (!revokeTarget) return;
    setBusy(true);
    setActionError(null);
    try {
      await api.revokeKey(revokeTarget.id);
      setRevokeTarget(null);
      setNotice(t('keys.revoked'));
      reload();
    } catch (cause) {
      setActionError(asError(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-end">
        <Button type="button" className="rounded-full" onClick={() => setCreateOpen(true)}>
          <Plus className="size-4" aria-hidden="true" />
          {t('keys.create')}
        </Button>
      </div>
      {notice && <Notice tone="success">{notice}</Notice>}
      {actionError && <ErrorState error={actionError} />}
      {keys.length === 0 ? (
        <EmptyState title={t('keys.empty')} icon={<KeyRound className="size-8" />} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {keys.map((key) => {
            const expiringSoon =
              !key.revokedAt && Date.parse(key.expiresAt) > now && Date.parse(key.expiresAt) - now <= 30 * 86400000;
            return (
              <article key={key.id} className="panel flex flex-col gap-2 p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="flex items-center gap-2 font-medium">
                    <KeyRound className="size-4 text-brand-primary" aria-hidden="true" />
                    {key.label}
                  </h3>
                  <GenericStatusBadge status={key.revokedAt ? 'revoked' : 'active'} />
                </div>
                <p className="text-sm text-text-secondary">{t(`keys.type.${key.type}`)}</p>
                <p className="font-mono text-sm">
                  {key.prefix}…{key.lastFour}
                </p>
                <p className="text-xs text-text-secondary">
                  {t('keys.scopes')} : {key.scopes.length} · {t('keys.orgs')} : {key.orgIds.length}
                </p>
                <p className={cn('text-xs', expiringSoon ? 'font-medium text-amber-800' : 'text-text-secondary')}>
                  {t('keys.expiry')} {formatDateTime(key.expiresAt, lang)}
                  {expiringSoon && ` ⚠ ${t('keys.expiringSoon')}`}
                </p>
                <p className="text-xs text-text-secondary">
                  {t('keys.lastUsed')} : {key.lastUsedAt ? formatDateTime(key.lastUsedAt, lang) : t('keys.neverUsed')}
                </p>
                {!key.revokedAt && (
                  <div className="mt-auto pt-2">
                    <Button type="button" variant="ghost" size="sm" className="rounded-full text-red-800" onClick={() => setRevokeTarget(key)}>
                      <ShieldX className="size-4" aria-hidden="true" />
                      {t('keys.revoke')}
                    </Button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      <CreateKeyDialog open={createOpen} onOpenChange={setCreateOpen} onCreated={reload} />

      <Dialog open={revokeTarget !== null} onOpenChange={(open) => !open && setRevokeTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('keys.revoke')}</DialogTitle>
            <DialogDescription>
              {revokeTarget?.label} ({revokeTarget?.prefix}…{revokeTarget?.lastFour}) — {t('keys.revokeConfirm')}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" className="rounded-full" onClick={() => setRevokeTarget(null)}>
              {t('common.cancel')}
            </Button>
            <Button type="button" variant="destructive" className="rounded-full" onClick={revoke} disabled={busy}>
              {t('keys.revoke')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ProposalsPanel() {
  const { t, lang } = useI18n();
  const { currentOrg } = useApp();
  const orgId = currentOrg?.id;
  const { data, error, loading, reload } = useAsync(() => api.listProposals(orgId), [orgId]);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<Error | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  const proposals = data ?? [];

  const proposalTitle = (proposal: ProposalDto) => {
    const key = `operation.${proposal.operation}`;
    const text = t(key as MessageKey);
    return !text || text === key ? proposal.summary : text;
  };
  const proposalTarget = (proposal: ProposalDto) => {
    const target = (proposal.diff as { target?: unknown } | null)?.target;
    return typeof target === 'string' ? target : null;
  };

  const decide = async (proposal: ProposalDto, decision: 'approve' | 'reject') => {
    setBusy(proposal.id);
    setActionError(null);
    setNotice(null);
    try {
      if (decision === 'approve') await api.approveProposal(proposal.id);
      else await api.rejectProposal(proposal.id);
      setNotice(t(decision === 'approve' ? 'proposals.approved' : 'proposals.rejected'));
      reload();
    } catch (cause) {
      setActionError(asError(cause));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {notice && <Notice tone="success">{notice}</Notice>}
      {actionError && <ErrorState error={actionError} />}
      {proposals.length === 0 ? (
        <EmptyState title={t('proposals.empty')} icon={<ShieldCheck className="size-8" />} />
      ) : (
        <div className="flex flex-col gap-4">
          {proposals.map((proposal) => (
            <article key={proposal.id} className="panel flex flex-col gap-3 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-medium">
                  {proposalTitle(proposal)}
                  {proposalTarget(proposal) && <span className="block text-sm font-normal text-text-secondary">{proposalTarget(proposal)}</span>}
                </h3>
                <GenericStatusBadge status={proposal.state} />
              </div>
              <p className="text-xs text-text-secondary">
                {t('proposals.expiresAt')} {formatDateTime(proposal.expiresAt, lang)}
              </p>
              <ProposalChanges diff={proposal.diff} />
              {proposal.warnings.length > 0 && (
                <ul className="flex flex-col gap-1">
                  {proposal.warnings.map((warning) => (
                    <li key={warning} className="rounded-md border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs text-amber-900">
                      {warning}
                    </li>
                  ))}
                </ul>
              )}
              <details>
                <summary className="cursor-pointer text-xs text-brand-primary">{t('proposals.technical')}</summary>
                <p className="mt-2 text-xs text-text-secondary">
                  <code>{proposal.scope}</code> · <code>{proposal.operation}</code> · {t('proposals.baseRevision')} {proposal.baseRevision} · {t('proposals.location')} : {t(`proposals.location.${proposal.location}`)}
                </p>
                <pre className="mt-2 max-h-64 overflow-auto rounded-md bg-surface-soft p-3 text-xs">
                  {JSON.stringify(proposal.diff, null, 2)}
                </pre>
              </details>
              {proposal.state === 'pending' && (
                <div className="flex gap-2">
                  <Button type="button" size="sm" className="rounded-full" onClick={() => decide(proposal, 'approve')} disabled={busy !== null}>
                    <ShieldCheck className="size-4" aria-hidden="true" />
                    {t('proposals.approve')}
                  </Button>
                  <Button type="button" size="sm" variant="outline" className="rounded-full" onClick={() => decide(proposal, 'reject')} disabled={busy !== null}>
                    <ShieldX className="size-4" aria-hidden="true" />
                    {t('proposals.reject')}
                  </Button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

export function KeysPage() {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'proposals' ? 'proposals' : 'keys';
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('keys.title')} description={t('keys.subtitle')} />
      <Tabs value={tab} onValueChange={(value) => setParams(value === 'keys' ? {} : { tab: value }, { replace: true })}>
        <TabsList className="h-auto flex-wrap justify-start rounded-full">
          <TabsTrigger value="keys" className="rounded-full">
            {t('keys.title')}
          </TabsTrigger>
          <TabsTrigger value="proposals" className="rounded-full">
            {t('proposals.title')}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="keys" className="mt-4">
          <KeysPanel />
        </TabsContent>
        <TabsContent value="proposals" className="mt-4">
          <p className="mb-4 text-sm text-text-secondary">{t('proposals.subtitle')}</p>
          <ProposalsPanel />
        </TabsContent>
      </Tabs>
    </div>
  );
}
