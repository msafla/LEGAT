import type BetterSqlite3 from 'better-sqlite3';
import {
  MemberCreateSchema,
  MemberUpdateSchema,
  MembershipRoleSchema,
  type MemberCreate,
  type MemberDto,
  type MemberUpdate,
  type MembershipRole,
} from '../../shared/gdpr';
import type { IdentityContext } from '../context';
import { getOrgRevision, withOrgMutation, type MutationDeps } from '../db/database';
import { newId } from '../db/ids';
import { AppError } from '../http/errors';
import { hasScope, isUnrestrictedInstanceAdmin } from './authz';

/**
 * Organisation membership domain (SPEC §4.2, §17.3 `members:*`).
 *
 * Roles are per organisation. Because `IdentityContext` carries a single flat
 * role/scope set, session identities are additionally checked against the
 * caller's actual membership row in the target organisation
 * (`membershipRoleForIdentity`), which prevents a user who is org_admin in one
 * organisation from managing members in another where they are only a reader.
 * API keys and MCP clients are authorised by scope + organisation restriction
 * only, as elsewhere in the server.
 *
 * User provisioning helpers live here because memberships reference users and
 * no separate users module exists yet.
 */

export { MemberCreateSchema, MemberUpdateSchema, MembershipRoleSchema };
export type { MemberCreate, MemberDto, MemberUpdate, MembershipRole };

export type UserRow = {
  id: string;
  subject: string;
  display_name: string;
  email: string | null;
  provider: string;
  disabled: number;
  revision: number;
  created_at: string;
  updated_at: string;
};

export function getUserById(deps: MutationDeps, id: string): UserRow | undefined {
  return deps.db.db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
}

export function getUserBySubject(deps: MutationDeps, subject: string): UserRow | undefined {
  return deps.db.db.prepare('SELECT * FROM users WHERE subject = ?').get(subject) as
    | UserRow
    | undefined;
}

export function insertUser(
  db: BetterSqlite3.Database,
  input: {
    id: string;
    subject: string;
    displayName: string;
    email: string | null;
    provider: string;
    nowUtc: string;
  },
): void {
  db.prepare(
    `INSERT INTO users (id, subject, display_name, email, provider, disabled, revision, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 0, 1, ?, ?)`,
  ).run(
    input.id,
    input.subject,
    input.displayName,
    input.email,
    input.provider,
    input.nowUtc,
    input.nowUtc,
  );
}

type MemberRow = {
  id: string;
  org_id: string;
  user_id: string;
  role: MembershipRole;
  revision: number;
  created_at: string;
  updated_at: string;
  subject: string;
  display_name: string;
  email: string | null;
  provider: string;
};

const MEMBER_SELECT = `
  SELECT m.id, m.org_id, m.user_id, m.role, m.revision, m.created_at, m.updated_at,
         u.subject, u.display_name, u.email, u.provider
  FROM memberships m JOIN users u ON u.id = m.user_id`;

function toMemberDto(row: MemberRow): MemberDto {
  return {
    id: row.id,
    orgId: row.org_id,
    userId: row.user_id,
    subject: row.subject,
    displayName: row.display_name,
    email: row.email,
    provider: row.provider,
    role: row.role,
    revision: row.revision,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function getMemberRow(
  deps: MutationDeps,
  orgId: string,
  membershipId: string,
): MemberRow | undefined {
  return deps.db.db
    .prepare(`${MEMBER_SELECT} WHERE m.id = ? AND m.org_id = ?`)
    .get(membershipId, orgId) as MemberRow | undefined;
}

/**
 * The caller's effective role in one organisation: their membership role, or
 * 'instance_admin' for unrestricted identities. Returns null for API keys /
 * MCP clients (authorised by scopes instead) and for session users without a
 * membership in this organisation.
 */
export function membershipRoleForIdentity(
  deps: MutationDeps,
  identity: IdentityContext,
  orgId: string,
): MembershipRole | 'instance_admin' | null {
  if (isUnrestrictedInstanceAdmin(identity)) return 'instance_admin';
  if (identity.kind !== 'session') return null;
  if (!identity.actor.startsWith('user:')) return null;
  const userId = identity.actor.slice('user:'.length);
  const row = deps.db.db
    .prepare('SELECT role FROM memberships WHERE org_id = ? AND user_id = ?')
    .get(orgId, userId) as { role: MembershipRole } | undefined;
  return row?.role ?? null;
}

export function assertMembershipReadAccess(
  deps: MutationDeps,
  identity: IdentityContext,
  orgId: string,
): void {
  if (!hasScope(identity, 'members:read', orgId)) {
    throw new AppError(403, 'insufficient_scope', 'Scope members:read is required', {
      scope: ['members:read'],
    });
  }
  if (identity.kind === 'api_key' || identity.kind === 'mcp') return;
  if (!membershipRoleForIdentity(deps, identity, orgId)) {
    throw new AppError(403, 'organisation_forbidden', 'Organisation access forbidden');
  }
}

export function assertMembershipWriteAccess(
  deps: MutationDeps,
  identity: IdentityContext,
  orgId: string,
): void {
  if (!hasScope(identity, 'members:write', orgId)) {
    throw new AppError(403, 'insufficient_scope', 'Scope members:write is required', {
      scope: ['members:write'],
    });
  }
  if (identity.kind === 'api_key' || identity.kind === 'mcp') return;
  const role = membershipRoleForIdentity(deps, identity, orgId);
  if (role !== 'org_admin' && role !== 'instance_admin') {
    throw new AppError(403, 'insufficient_role', 'Organisation administrator role required');
  }
}

export function listMembers(
  deps: MutationDeps,
  orgId: string,
  identity: IdentityContext,
): MemberDto[] {
  assertMembershipReadAccess(deps, identity, orgId);
  getOrgRevision(deps.db.db, orgId);
  const rows = deps.db.db
    .prepare(`${MEMBER_SELECT} WHERE m.org_id = ? ORDER BY u.display_name COLLATE NOCASE, m.id`)
    .all(orgId) as MemberRow[];
  return rows.map(toMemberDto);
}

/**
 * Lockout guard (SPEC §4.2, §4.3, §30.5): an organisation must always keep at
 * least one `org_admin`. Demoting or removing the last one is refused with
 * 422 `last_org_admin`, for every actor including instance admins, so the rule
 * is uniform and predictable. This blocks only accidental orphaning: an
 * instance admin stays unrestricted and can add a successor administrator
 * first (the intended two-step flow), and SPEC §4.3 organisation deletion
 * (export + double confirmation, UI only) remains the sanctioned way to remove
 * everybody. Recorded as a minor-ambiguity decision per §30.5.
 */
function assertNotLastOrgAdmin(db: BetterSqlite3.Database, orgId: string): void {
  const row = db
    .prepare("SELECT COUNT(*) AS count FROM memberships WHERE org_id = ? AND role = 'org_admin'")
    .get(orgId) as { count: number };
  if (row.count <= 1) {
    throw new AppError(
      422,
      'last_org_admin',
      'The last organisation administrator cannot be demoted or removed',
    );
  }
}

export function addMember(
  deps: MutationDeps,
  orgId: string,
  input: MemberCreate,
  identity: IdentityContext,
): MemberDto {
  assertMembershipWriteAccess(deps, identity, orgId);
  return withOrgMutation(deps, orgId, (tx) => {
    let user: UserRow | undefined;
    if (input.userId) {
      user = getUserById(deps, input.userId);
      if (!user) throw new AppError(404, 'user_not_found', 'User not found');
    } else {
      const subject = `${input.provider as string}:${input.subject as string}`;
      user = getUserBySubject(deps, subject);
      if (!user) {
        const userId = newId(deps.clock);
        insertUser(tx.db, {
          id: userId,
          subject,
          displayName: input.displayName as string,
          email: input.email ?? null,
          provider: input.provider as string,
          nowUtc: tx.nowUtc,
        });
        user = getUserById(deps, userId);
        tx.audit({
          entityType: 'user',
          entityId: userId,
          action: 'create',
          after: {
            subject,
            displayName: input.displayName,
            email: input.email ?? null,
            provider: input.provider,
          },
        });
      }
    }
    if (!user) throw new AppError(404, 'user_not_found', 'User not found');
    if (user.disabled) throw new AppError(422, 'user_disabled', 'A disabled user cannot be added');
    const existing = tx.db
      .prepare('SELECT id FROM memberships WHERE org_id = ? AND user_id = ?')
      .get(orgId, user.id) as { id: string } | undefined;
    if (existing) {
      throw new AppError(409, 'member_exists', 'User is already a member of this organisation');
    }
    const membershipId = newId(deps.clock);
    tx.db
      .prepare(
        `INSERT INTO memberships (id, org_id, user_id, role, revision, created_at, updated_at)
         VALUES (?, ?, ?, ?, 1, ?, ?)`,
      )
      .run(membershipId, orgId, user.id, input.role, tx.nowUtc, tx.nowUtc);
    const dto = toMemberDto(getMemberRow(deps, orgId, membershipId) as MemberRow);
    tx.audit({ entityType: 'member', entityId: membershipId, action: 'create', after: dto });
    tx.event('member.added', membershipId, { userId: user.id, role: input.role });
    tx.markChanged();
    return dto;
  });
}

export function updateMemberRole(
  deps: MutationDeps,
  orgId: string,
  membershipId: string,
  role: MembershipRole,
  expectedRevision: number,
  identity: IdentityContext,
): MemberDto {
  assertMembershipWriteAccess(deps, identity, orgId);
  return withOrgMutation(deps, orgId, (tx) => {
    const row = getMemberRow(deps, orgId, membershipId);
    if (!row) throw new AppError(404, 'member_not_found', 'Membership not found');
    if (row.revision !== expectedRevision) {
      throw new AppError(412, 'precondition_failed', 'Membership revision does not match If-Match');
    }
    const before = toMemberDto(row);
    if (before.role === role) return before;
    if (before.role === 'org_admin' && role !== 'org_admin') {
      assertNotLastOrgAdmin(tx.db, orgId);
    }
    tx.db
      .prepare(
        'UPDATE memberships SET role = ?, revision = revision + 1, updated_at = ? WHERE id = ?',
      )
      .run(role, tx.nowUtc, membershipId);
    const after = toMemberDto(getMemberRow(deps, orgId, membershipId) as MemberRow);
    tx.audit({ entityType: 'member', entityId: membershipId, action: 'update', before, after });
    tx.event('member.updated', membershipId, { userId: row.user_id, role });
    tx.markChanged();
    return after;
  });
}

export function removeMember(
  deps: MutationDeps,
  orgId: string,
  membershipId: string,
  expectedRevision: number,
  identity: IdentityContext,
): { deleted: true; id: string } {
  assertMembershipWriteAccess(deps, identity, orgId);
  return withOrgMutation(deps, orgId, (tx) => {
    const row = getMemberRow(deps, orgId, membershipId);
    if (!row) throw new AppError(404, 'member_not_found', 'Membership not found');
    if (row.revision !== expectedRevision) {
      throw new AppError(412, 'precondition_failed', 'Membership revision does not match If-Match');
    }
    if (row.role === 'org_admin') {
      assertNotLastOrgAdmin(tx.db, orgId);
    }
    const before = toMemberDto(row);
    tx.db.prepare('DELETE FROM memberships WHERE id = ?').run(membershipId);
    tx.audit({
      entityType: 'member',
      entityId: membershipId,
      action: 'delete',
      before,
      after: null,
    });
    tx.event('member.removed', membershipId, { userId: row.user_id, role: row.role });
    tx.markChanged();
    return { deleted: true, id: membershipId };
  });
}
