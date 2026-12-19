import { RotateCcw, Search, ShieldCheck, UserCheck, Users, UserX } from 'lucide-react';
import { useState } from 'react';
import { StatusBadge } from '@/components/badges';
import { EmptyState, ErrorState, Loading, Notice, PageHeader, asError } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { isInstanceAdmin, useApp } from '@/lib/store';
import type { AccountPage as AccountPageDto } from '@/lib/types';
import { useAsync } from '@/lib/use-async';
import type { AccountDto } from '../../shared/gdpr';

type PendingAction = { account: AccountDto; kind: 'disable' | 'revoke' };

/** Instance-account administration (SPEC §4.2, §16.2; MCP forbidden). */
export function AccountsPage() {
  const { t } = useI18n();
  const { me } = useApp();
  const allowed = isInstanceAdmin(me);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [cursors, setCursors] = useState<Array<string | undefined>>([undefined]);
  const [pageIndex, setPageIndex] = useState(0);
  const cursor = cursors[pageIndex];
  const { data, error, loading, reload } = useAsync<AccountPageDto | null>(
    () => (allowed ? api.listAccounts({ limit: 50, cursor, search: search || undefined }) : Promise.resolve(null)),
    [allowed, cursor, search],
  );
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [actionError, setActionError] = useState<Error | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const updateDisabled = async (account: AccountDto, disabled: boolean) => {
    setBusyId(account.id);
    setActionError(null);
    setMessage(null);
    try {
      await api.updateAccount(account.id, { disabled }, { revision: account.revision });
      setMessage(t(disabled ? 'accounts.disabled' : 'accounts.enabled'));
      setPending(null);
      reload();
    } catch (cause) {
      setActionError(asError(cause));
    } finally {
      setBusyId(null);
    }
  };

  const revoke = async (account: AccountDto) => {
    setBusyId(account.id);
    setActionError(null);
    setMessage(null);
    try {
      await api.revokeAccountSessions(account.id, { revision: account.revision });
      setMessage(t('accounts.sessionsRevoked'));
      setPending(null);
      reload();
    } catch (cause) {
      setActionError(asError(cause));
    } finally {
      setBusyId(null);
    }
  };

  if (!allowed) {
    return (
      <div className="flex flex-col gap-6" data-testid="accounts-page">
        <PageHeader title={t('accounts.title')} description={t('accounts.subtitle')} />
        <Notice tone="warning">{t('accounts.forbidden')}</Notice>
      </div>
    );
  }
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;

  return (
    <div className="flex flex-col gap-6" data-testid="accounts-page">
      <PageHeader title={t('accounts.title')} description={t('accounts.subtitle')} />

      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          setCursors([undefined]);
          setPageIndex(0);
          setSearch(searchInput.trim());
          setPending(null);
        }}
      >
        <label htmlFor="account-search" className="flex min-w-64 flex-1 flex-col gap-1.5 text-sm font-medium">
          {t('accounts.search')}
          <Input id="account-search" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} />
        </label>
        <Button type="submit" variant="outline" className="rounded-full">
          <Search className="mr-2 size-4" aria-hidden="true" />
          {t('common.search')}
        </Button>
      </form>

      {message && <Notice tone="success">{message}</Notice>}
      {actionError && <ErrorState error={actionError} />}

      {data.items.length === 0 ? (
        <EmptyState title={t('accounts.empty')} icon={<Users className="size-8" />} />
      ) : (
        <div className="panel table-scroll">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border-brand text-left text-text-secondary">
                <th className="px-4 py-3 font-medium">{t('common.name')}</th>
                <th className="px-4 py-3 font-medium">{t('accounts.provider')}</th>
                <th className="px-4 py-3 font-medium">{t('common.status')}</th>
                <th className="px-4 py-3 font-medium">{t('accounts.sessions')}</th>
                <th className="px-4 py-3 font-medium">{t('common.revision')}</th>
                <th className="px-4 py-3 font-medium">{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((account) => {
                const self = me?.user?.id === account.id || me?.actor === `user:${account.id}`;
                const busy = busyId === account.id;
                return (
                  <tr key={account.id} className="border-b border-border-brand last:border-0" data-account-id={account.id}>
                    <td className="max-w-72 px-4 py-3">
                      <div className="flex flex-col gap-1">
                        <span className="font-medium">{account.displayName}</span>
                        <code className="break-all text-xs text-text-secondary">{account.subject}</code>
                        {account.email && <span className="text-xs text-text-secondary">{account.email}</span>}
                        {account.instanceAdmin && (
                          <StatusBadge
                            tone="violet"
                            icon={<ShieldCheck />}
                            label={t('accounts.instanceAdmin')}
                          />
                        )}
                        {self && <span className="text-xs text-text-secondary">{t('accounts.selfDisableHint')}</span>}
                      </div>
                    </td>
                    <td className="px-4 py-3 uppercase">{account.provider}</td>
                    <td className="px-4 py-3">
                      <StatusBadge
                        tone={account.disabled ? 'slate' : 'emerald'}
                        icon={account.disabled ? <UserX /> : <UserCheck />}
                        label={t(account.disabled ? 'status.disabled' : 'status.active')}
                      />
                    </td>
                    <td className="tabular px-4 py-3">{account.activeSessions}</td>
                    <td className="tabular px-4 py-3">{account.revision}</td>
                    <td className="px-4 py-3">
                      <div className="flex min-w-52 flex-wrap gap-2">
                        {account.disabled ? (
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            className="rounded-full"
                            disabled={busy}
                            onClick={() => void updateDisabled(account, false)}
                          >
                            <UserCheck className="mr-1 size-3.5" aria-hidden="true" />
                            {t('accounts.enable')}
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            className="rounded-full"
                            disabled={busy || self}
                            onClick={() => setPending({ account, kind: 'disable' })}
                          >
                            <UserX className="mr-1 size-3.5" aria-hidden="true" />
                            {t('accounts.disable')}
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          className="rounded-full"
                          disabled={busy || account.activeSessions === 0}
                          onClick={() => setPending({ account, kind: 'revoke' })}
                        >
                          <RotateCcw className="mr-1 size-3.5" aria-hidden="true" />
                          {t('accounts.revokeSessions')}
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <span className="table-scroll-hint px-4 pb-2" aria-hidden="true">← →</span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-text-secondary">
        <span className="tabular">
          {data.total} · {t('nav.accounts')} · {pageIndex + 1}
        </span>
        <div className="flex gap-2">
          <Button
            type="button"
            size="xs"
            variant="outline"
            className="rounded-full"
            disabled={pageIndex === 0}
            onClick={() => setPageIndex((value) => Math.max(0, value - 1))}
          >
            {t('common.back')}
          </Button>
          <Button
            type="button"
            size="xs"
            variant="outline"
            className="rounded-full"
            disabled={!data.nextCursor}
            onClick={() => {
              if (!data.nextCursor) return;
              const next = data.nextCursor;
              setCursors((value) => [...value.slice(0, pageIndex + 1), next]);
              setPageIndex((value) => value + 1);
            }}
          >
            {t('common.loadMore')}
          </Button>
        </div>
      </div>

      {pending && (
        <section className="panel flex flex-col gap-4 border-amber-300 p-5" aria-labelledby="account-action-title">
          <h2 id="account-action-title" className="font-medium text-amber-900">
            {t(pending.kind === 'disable' ? 'accounts.disableTitle' : 'accounts.revokeTitle')}
          </h2>
          <p className="text-sm font-medium">
            {pending.account.displayName} · <code>{pending.account.subject}</code>
          </p>
          <Notice tone="warning">
            {t(pending.kind === 'disable' ? 'accounts.disableNotice' : 'accounts.revokeNotice')}
          </Notice>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="destructive"
              className="rounded-full"
              disabled={busyId === pending.account.id}
              onClick={() =>
                pending.kind === 'disable'
                  ? void updateDisabled(pending.account, true)
                  : void revoke(pending.account)
              }
            >
              {t(pending.kind === 'disable' ? 'accounts.disable' : 'accounts.revokeSessions')}
            </Button>
            <Button type="button" variant="ghost" className="rounded-full" onClick={() => setPending(null)}>
              {t('common.cancel')}
            </Button>
          </div>
        </section>
      )}

      <Notice>{t('accounts.lastAdminHint')}</Notice>
    </div>
  );
}
