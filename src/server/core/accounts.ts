import type {
  AccountDto,
  AccountQuery,
  AccountRevokeSessionsResult,
  AccountUpdate,
} from '../../shared/gdpr';
import { destroyUserSessions } from '../auth/sessions';
import type { IdentityContext } from '../context';
import { withInstanceMutation } from '../db/database';
import { AppError } from '../http/errors';
import type { Runtime } from '../runtime';
import { assertAccountsAccess } from './authz';
import { getUserById, getUserBySubject, type UserRow } from './members';

function getAccountRow(runtime: Runtime, id: string): UserRow {
  const row = getUserById(runtime, id);
  if (!row) throw new AppError(404, 'user_not_found', 'User not found');
  return row;
}

function activeSessionCount(runtime: Runtime, userId: string, nowUtc: string): number {
  const row = runtime.db.db
    .prepare(
      `SELECT COUNT(*) AS count FROM auth_sessions
       WHERE user_id = ? AND idle_expires_at > ? AND absolute_expires_at > ?`,
    )
    .get(userId, nowUtc, nowUtc) as { count: number };
  return row.count;
}

export function toAccountDto(runtime: Runtime, row: UserRow, nowUtc = runtime.clock.nowUtc()): AccountDto {
  return {
    id: row.id,
    subject: row.subject,
    displayName: row.display_name,
    email: row.email,
    provider: row.provider,
    disabled: Boolean(row.disabled),
    instanceAdmin: runtime.config.auth.instanceAdmins.includes(row.subject),
    activeSessions: activeSessionCount(runtime, row.id, nowUtc),
    revision: row.revision,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export type AccountPage = {
  items: AccountDto[];
  nextCursor: string | null;
  total: number;
};

export function listAccounts(
  runtime: Runtime,
  query: AccountQuery,
  identity: IdentityContext,
): AccountPage {
  assertAccountsAccess(identity, 'accounts:read');
  const start = query.cursor === undefined ? 0 : Number(query.cursor);
  if (!Number.isInteger(start) || start < 0) {
    throw new AppError(422, 'invalid_cursor', 'Invalid cursor');
  }
  const search = query.search?.trim() ?? '';
  const where = search
    ? `WHERE instr(lower(u.display_name), lower(?)) > 0
        OR instr(lower(u.email), lower(?)) > 0
        OR instr(lower(u.subject), lower(?)) > 0`
    : '';
  const filterValues = search ? [search, search, search] : [];
  const total = (runtime.db.db
    .prepare(`SELECT COUNT(*) AS count FROM users u ${where}`)
    .get(...filterValues) as { count: number }).count;
  const rows = runtime.db.db
    .prepare(
      `SELECT u.* FROM users u ${where}
       ORDER BY u.display_name COLLATE NOCASE, u.id LIMIT ? OFFSET ?`,
    )
    .all(...filterValues, query.limit, start) as UserRow[];
  const nowUtc = runtime.clock.nowUtc();
  const next = start + rows.length;
  return {
    items: rows.map((row) => toAccountDto(runtime, row, nowUtc)),
    nextCursor: next < total ? String(next) : null,
    total,
  };
}

/**
 * Instance admins come from the env allowlist, not from a database role.
 * Only an already provisioned, enabled successor counts: editing the env alone
 * must not make an immediate disable look safe. Local mode has no allowlisted
 * user target and retains its unrestricted local identity.
 */
function assertNotLastInstanceAdmin(runtime: Runtime, target: UserRow): void {
  if (!runtime.config.auth.instanceAdmins.includes(target.subject)) return;
  const hasEnabledSuccessor = runtime.config.auth.instanceAdmins.some((subject) => {
    if (subject === target.subject) return false;
    const user = getUserBySubject(runtime, subject);
    return Boolean(user && !user.disabled);
  });
  if (!hasEnabledSuccessor) {
    throw new AppError(
      422,
      'last_instance_admin',
      'The last enabled instance administrator cannot be disabled; enable a successor first',
    );
  }
}

export function updateAccount(
  runtime: Runtime,
  id: string,
  input: AccountUpdate,
  expectedRevision: number,
  identity: IdentityContext,
): AccountDto {
  assertAccountsAccess(identity, 'accounts:write');
  return withInstanceMutation(runtime, (tx) => {
    const row = getAccountRow(runtime, id);
    if (row.revision !== expectedRevision) {
      throw new AppError(412, 'precondition_failed', 'Account revision does not match If-Match');
    }
    const before = toAccountDto(runtime, row, tx.nowUtc);
    if (before.disabled === input.disabled) return before;
    if (input.disabled && identity.actor === `user:${row.id}`) {
      throw new AppError(409, 'cannot_disable_self', 'You cannot disable your own account');
    }
    if (input.disabled) assertNotLastInstanceAdmin(runtime, row);

    tx.db
      .prepare('UPDATE users SET disabled = ?, revision = revision + 1, updated_at = ? WHERE id = ?')
      .run(input.disabled ? 1 : 0, tx.nowUtc, id);
    const revokedSessions = input.disabled ? destroyUserSessions(runtime, id) : 0;
    const after = toAccountDto(runtime, getAccountRow(runtime, id), tx.nowUtc);
    tx.audit({
      entityType: 'user',
      entityId: id,
      action: input.disabled ? 'disable' : 'enable',
      before,
      after,
    });
    tx.event(input.disabled ? 'account.disabled' : 'account.enabled', id, { revokedSessions });
    tx.markChanged();
    return after;
  });
}

export function revokeAccountSessions(
  runtime: Runtime,
  id: string,
  expectedRevision: number,
  identity: IdentityContext,
): AccountRevokeSessionsResult {
  assertAccountsAccess(identity, 'accounts:write');
  return withInstanceMutation(runtime, (tx) => {
    const row = getAccountRow(runtime, id);
    if (row.revision !== expectedRevision) {
      throw new AppError(412, 'precondition_failed', 'Account revision does not match If-Match');
    }
    const before = toAccountDto(runtime, row, tx.nowUtc);
    const revokedSessions = destroyUserSessions(runtime, id);
    if (revokedSessions === 0) return { account: before, revokedSessions };

    // The revision protects the account's session collection as well as its profile.
    tx.db
      .prepare('UPDATE users SET revision = revision + 1, updated_at = ? WHERE id = ?')
      .run(tx.nowUtc, id);
    const after = toAccountDto(runtime, getAccountRow(runtime, id), tx.nowUtc);
    tx.audit({
      entityType: 'user',
      entityId: id,
      action: 'revoke_sessions',
      before,
      after,
    });
    tx.event('account.sessions_revoked', id, { revokedSessions });
    tx.markChanged();
    return { account: after, revokedSessions };
  });
}
