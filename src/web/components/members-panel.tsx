import { Plus, Trash2, Users } from 'lucide-react';
import { useState } from 'react';
import { Field, TextField } from '@/components/fields';
import { EmptyState, ErrorState, Loading, Notice, asError } from '@/components/states';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useAsync } from '@/lib/use-async';
import type { MemberCreate, MemberDto, MembershipRole } from '../../shared/gdpr';

const ROLES: MembershipRole[] = ['reader', 'writer', 'validator', 'org_admin'];
const SELECT_CLASS = 'border-input bg-surface h-9 w-full rounded-md border px-3 text-sm';

/** Organisation-membership CRUD against the shared MemberDto contract. */
export function MembersPanel({ orgId, canManage }: { orgId: string; canManage: boolean }) {
  const { t } = useI18n();
  const { data, error, loading, reload } = useAsync(() => api.listMembers(orgId), [orgId]);
  const [addOpen, setAddOpen] = useState(false);
  const [subject, setSubject] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [provider, setProvider] = useState<'ldap' | 'oidc'>('ldap');
  const [role, setRole] = useState<MembershipRole>('reader');
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<Error | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pendingRemove, setPendingRemove] = useState<MemberDto | null>(null);

  const closeAdd = (open: boolean) => {
    setAddOpen(open);
    if (!open) {
      setSubject('');
      setDisplayName('');
      setEmail('');
      setProvider('ldap');
      setRole('reader');
      setActionError(null);
    }
  };

  const create = async () => {
    setBusy('new');
    setActionError(null);
    setMessage(null);
    const input: MemberCreate = {
      subject: subject.trim(),
      provider,
      displayName: displayName.trim(),
      email: email.trim() || undefined,
      role,
    };
    try {
      await api.createMember(orgId, input);
      setMessage(t('members.added'));
      closeAdd(false);
      reload();
    } catch (cause) {
      setActionError(asError(cause));
    } finally {
      setBusy(null);
    }
  };

  const changeRole = async (member: MemberDto, nextRole: MembershipRole) => {
    if (member.role === nextRole) return;
    setBusy(member.id);
    setActionError(null);
    setMessage(null);
    try {
      await api.updateMember(orgId, member.id, { role: nextRole }, { revision: member.revision });
      setMessage(t('members.updated'));
      reload();
    } catch (cause) {
      setActionError(asError(cause));
      reload();
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!pendingRemove) return;
    setBusy(pendingRemove.id);
    setActionError(null);
    setMessage(null);
    try {
      await api.deleteMember(orgId, pendingRemove.id, { revision: pendingRemove.revision });
      setMessage(t('members.removed'));
      setPendingRemove(null);
      reload();
    } catch (cause) {
      setActionError(asError(cause));
    } finally {
      setBusy(null);
    }
  };

  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  const members = data ?? [];

  return (
    <div className="flex flex-col gap-4" data-testid="members-panel">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-medium">{t('members.title')}</h2>
          <p className="text-sm text-text-secondary">{t('members.subtitle')}</p>
        </div>
        {canManage && (
          <Button type="button" className="rounded-full" onClick={() => setAddOpen(true)}>
            <Plus className="mr-2 size-4" aria-hidden="true" />
            {t('members.add')}
          </Button>
        )}
      </div>

      {!canManage && <Notice>{t('members.forbidden')}</Notice>}
      {message && <Notice tone="success">{message}</Notice>}
      {actionError && !addOpen && !pendingRemove && <ErrorState error={actionError} onRetry={reload} />}

      {members.length === 0 ? (
        <EmptyState title={t('members.empty')} icon={<Users className="size-8" />} />
      ) : (
        <div className="panel table-scroll">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border-brand text-left text-text-secondary">
                <th className="px-4 py-3 font-medium">{t('common.name')}</th>
                <th className="px-4 py-3 font-medium">{t('members.provider')}</th>
                <th className="px-4 py-3 font-medium">{t('members.role')}</th>
                <th className="px-4 py-3 font-medium">{t('common.revision')}</th>
                {canManage && <th className="px-4 py-3 font-medium">{t('common.actions')}</th>}
              </tr>
            </thead>
            <tbody>
              {members.map((member) => (
                <tr key={member.id} className="border-b border-border-brand last:border-0" data-member-id={member.id}>
                  <td className="max-w-72 px-4 py-3">
                    <div className="flex flex-col gap-1">
                      <span className="font-medium">{member.displayName}</span>
                      <code className="break-all text-xs text-text-secondary">{member.subject}</code>
                      {member.email && <span className="text-xs text-text-secondary">{member.email}</span>}
                    </div>
                  </td>
                  <td className="px-4 py-3 uppercase">{member.provider}</td>
                  <td className="px-4 py-3">
                    {canManage ? (
                      <select
                        aria-label={`${t('members.role')} — ${member.displayName}`}
                        className={SELECT_CLASS}
                        value={member.role}
                        disabled={busy === member.id}
                        onChange={(event) => void changeRole(member, event.target.value as MembershipRole)}
                      >
                        {ROLES.map((value) => (
                          <option key={value} value={value}>
                            {t(`members.role.${value}`)}
                          </option>
                        ))}
                      </select>
                    ) : (
                      t(`members.role.${member.role}`)
                    )}
                  </td>
                  <td className="tabular px-4 py-3">{member.revision}</td>
                  {canManage && (
                    <td className="px-4 py-3">
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        className="rounded-full text-red-800"
                        disabled={busy === member.id}
                        onClick={() => setPendingRemove(member)}
                      >
                        <Trash2 className="mr-1 size-3.5" aria-hidden="true" />
                        {t('members.remove')}
                      </Button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          <span className="table-scroll-hint px-4 pb-2" aria-hidden="true">← →</span>
        </div>
      )}

      <Notice>{t('members.lastAdminHint')}</Notice>

      <Dialog open={addOpen} onOpenChange={closeAdd}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{t('members.addTitle')}</DialogTitle>
            <DialogDescription>{t('members.addHint')}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            <TextField
              id="member-display-name"
              label={t('members.displayName')}
              value={displayName}
              onChange={(value) => setDisplayName(value ?? '')}
              required
            />
            <TextField
              id="member-subject"
              label={t('members.subject')}
              value={subject}
              onChange={(value) => setSubject(value ?? '')}
              hint={t('members.subjectHint')}
              required
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t('members.provider')} htmlFor="member-provider" required>
                <select
                  id="member-provider"
                  className={SELECT_CLASS}
                  value={provider}
                  onChange={(event) => setProvider(event.target.value as 'ldap' | 'oidc')}
                >
                  <option value="ldap">LDAP</option>
                  <option value="oidc">OIDC</option>
                </select>
              </Field>
              <Field label={t('members.role')} htmlFor="member-role" required>
                <select
                  id="member-role"
                  className={SELECT_CLASS}
                  value={role}
                  onChange={(event) => setRole(event.target.value as MembershipRole)}
                >
                  {ROLES.map((value) => (
                    <option key={value} value={value}>
                      {t(`members.role.${value}`)}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <TextField
              id="member-email"
              label={t('members.email')}
              type="email"
              value={email}
              onChange={(value) => setEmail(value ?? '')}
            />
          </div>
          {actionError && <ErrorState error={actionError} />}
          <DialogFooter>
            <Button type="button" variant="ghost" className="rounded-full" onClick={() => closeAdd(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              className="rounded-full"
              disabled={busy === 'new' || !subject.trim() || !displayName.trim()}
              onClick={() => void create()}
            >
              {t('common.add')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(pendingRemove)} onOpenChange={(open) => !open && setPendingRemove(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t('members.removeTitle')}</DialogTitle>
            <DialogDescription>{t('members.removeNotice')}</DialogDescription>
          </DialogHeader>
          {pendingRemove && (
            <p className="text-sm font-medium">
              {pendingRemove.displayName} · <code>{pendingRemove.subject}</code>
            </p>
          )}
          {actionError && <ErrorState error={actionError} />}
          <DialogFooter>
            <Button type="button" variant="ghost" className="rounded-full" onClick={() => setPendingRemove(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              className="rounded-full"
              disabled={busy === pendingRemove?.id}
              onClick={() => void remove()}
            >
              {t('members.remove')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
