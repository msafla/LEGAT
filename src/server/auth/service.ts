import type { FastifyRequest } from 'fastify';
import { runWithRequestContext, type IdentityContext } from '../context';
import { ALL_SCOPES, scopesForRole } from '../core/authz';
import { getUserById, getUserBySubject, insertUser, type UserRow } from '../core/members';
import { insertAudit } from '../db/audit';
import type { MutationDeps } from '../db/database';
import { newId } from '../db/ids';
import { AppError } from '../http/errors';
import type { Runtime } from '../runtime';
import { parseCookies, SESSION_COOKIE } from './cookies';
import { createProviderRegistry, type ProviderIdentity, type ProviderRegistry } from './providers';
import {
  consumeOidcTransaction,
  createOidcTransaction,
  createSession,
  destroySession,
  ensureAuthSchema,
  hashSessionToken,
  resolveSessionRow,
} from './sessions';

/**
 * Team authentication service (SPEC §4.2 « mode équipe »).
 *
 * - Local no-auth mode is untouched: `app.ts` keeps assigning
 *   `localIdentity()` and this service refuses logins with `auth_disabled`.
 * - Sessions are opaque 256-bit tokens; only their SHA-256 hash is stored.
 *   They expire at min(sliding idle expiry (`Config.auth.sessionIdleMs`),
 *   absolute expiry (`Config.auth.sessionAbsoluteMs` after creation)).
 * - A session identity is rebuilt from the `memberships` table on every
 *   resolution, so membership changes and user disabling apply immediately,
 *   without waiting for logout.
 * - Instance administrators are designated by subject allowlist
 *   (`ASTREE_INSTANCE_ADMINS`, comma-separated `<provider>:<subject>` values,
 *   e.g. `oidc:01H...` or `ldap:uid=admin,dc=example,dc=org`), loaded into
 *   `AuthConfig.instanceAdmins`.
 */

export type AuthUserDto = {
  id: string;
  subject: string;
  displayName: string;
  email: string | null;
  provider: string;
  disabled: boolean;
  createdAt: string;
  updatedAt: string;
};

export type AuthResult = {
  token: string;
  identity: IdentityContext;
  user: AuthUserDto;
  /** Effective session lifetime at creation (min of idle and absolute TTL), for the cookie Max-Age. */
  cookieMaxAgeMs: number;
};

export type PublicAuthConfig = {
  mode: 'none' | 'enabled';
  providers: string[];
  loginUrl: string | null;
  oidcStartUrl: string | null;
};

export type MeDto = {
  authenticated: boolean;
  kind?: IdentityContext['kind'];
  actor?: string;
  role?: IdentityContext['role'];
  orgIds?: string[];
  scopes?: string[];
  user?:
    | (AuthUserDto & { memberships: Array<{ orgId: string; orgName: string; role: string }> })
    | null;
};

export type AuthServiceOptions = {
  /** Test doubles; defaults to the production registry built from config. */
  providers?: ProviderRegistry;
  /** Subject allowlist (`<provider>:<subject>`); defaults to ASTREE_INSTANCE_ADMINS. */
  instanceAdmins?: string[];
};

export type AuthService = {
  publicConfig(): PublicAuthConfig;
  loginWithPassword(
    provider: string,
    username: string,
    password: string,
    userAgent?: string,
  ): Promise<AuthResult>;
  beginOidcLogin(): Promise<{ authorizationUrl: string; stateHash: string }>;
  completeOidcLogin(callbackUrl: URL, userAgent?: string): Promise<AuthResult>;
  resolveSessionIdentity(token: string | undefined): IdentityContext | null;
  sessionIdentityFromRequest(request: FastifyRequest): IdentityContext | null;
  /**
   * Returns the session renewal stashed during this request's identity
   * resolution (token + remaining effective lifetime for the cookie Max-Age),
   * or null when the session was not slid. Consumes the stash. Lets the
   * routes re-issue the cookie when the server slides the idle expiry so the
   * browser lifetime stays consistent with the server, bounded by the
   * remaining absolute lifetime.
   */
  consumeRenewedSession(request: FastifyRequest): { token: string; maxAgeMs: number } | null;
  logout(token: string | undefined): void;
  me(identity: IdentityContext): MeDto;
  identityForUser(user: UserRow): IdentityContext;
};

const ROLE_RANK: Record<string, number> = { reader: 0, writer: 1, validator: 2, org_admin: 3 };

function toUserDto(row: UserRow): AuthUserDto {
  return {
    id: row.id,
    subject: row.subject,
    displayName: row.display_name,
    email: row.email,
    provider: row.provider,
    disabled: Boolean(row.disabled),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function normalizeProviderIdentity(input: ProviderIdentity): ProviderIdentity {
  const subject = input.subject.trim().slice(0, 320);
  if (!subject) {
    throw new AppError(401, 'invalid_provider_identity', 'Provider returned an empty subject');
  }
  const displayName = (input.displayName ?? '').trim().slice(0, 160) || subject.slice(0, 160);
  const email = input.email?.trim().slice(0, 320) || undefined;
  return { subject, displayName, email };
}

export function createAuthService(runtime: Runtime, options: AuthServiceOptions = {}): AuthService {
  ensureAuthSchema(runtime.db.db);
  const config = runtime.config;
  const deps: MutationDeps = { db: runtime.db, clock: runtime.clock };
  const registry = options.providers ?? createProviderRegistry(config);
  const instanceAdmins = new Set(options.instanceAdmins ?? config.auth.instanceAdmins);
  const idleMs = config.auth.sessionIdleMs;
  const absoluteMs = config.auth.sessionAbsoluteMs;
  // Per-request record of sessions whose idle lease was slid during identity
  // resolution, so the routes can re-issue the cookie (see consumeRenewedSession).
  const renewals = new WeakMap<FastifyRequest, { token: string; maxAgeMs: number }>();

  function identityForUser(user: UserRow): IdentityContext {
    const actor = `user:${user.id}`;
    if (instanceAdmins.has(user.subject)) {
      return {
        kind: 'session',
        actor,
        role: 'instance_admin',
        orgIds: [],
        scopes: [...ALL_SCOPES],
      };
    }
    const rows = deps.db.db
      .prepare('SELECT org_id, role FROM memberships WHERE user_id = ?')
      .all(user.id) as Array<{ org_id: string; role: string }>;
    let highest: IdentityContext['role'] = 'reader';
    const orgRoles: Record<string, IdentityContext['role']> = {};
    const orgScopes: Record<string, string[]> = {};
    for (const row of rows) {
      const role = row.role as IdentityContext['role'];
      orgRoles[row.org_id] = role;
      orgScopes[row.org_id] = scopesForRole(role);
      if ((ROLE_RANK[row.role] ?? 0) > (ROLE_RANK[highest] ?? 0)) {
        highest = role;
      }
    }
    return {
      kind: 'session',
      actor,
      role: highest,
      orgIds: rows.map((row) => row.org_id),
      scopes: rows.length > 0 ? scopesForRole(highest) : [],
      orgRoles,
      orgScopes,
    };
  }

  function establishSession(
    provider: string,
    rawIdentity: ProviderIdentity,
    userAgent = '',
  ): AuthResult {
    const providerIdentity = normalizeProviderIdentity(rawIdentity);
    const subject = `${provider}:${providerIdentity.subject}`;
    const result = deps.db.db.transaction(() => {
      const now = deps.clock.nowUtc();
      let user = getUserBySubject(deps, subject);
      let created = false;
      let updated = false;
      if (!user) {
        const userId = newId(deps.clock);
        insertUser(deps.db.db, {
          id: userId,
          subject,
          displayName: providerIdentity.displayName,
          email: providerIdentity.email ?? null,
          provider,
          nowUtc: now,
        });
        user = getUserById(deps, userId);
        created = true;
      } else {
        if (user.disabled) {
          throw new AppError(403, 'account_disabled', 'This account is disabled');
        }
        const email = providerIdentity.email ?? null;
        if (
          user.display_name !== providerIdentity.displayName ||
          user.email !== email ||
          user.provider !== provider
        ) {
          deps.db.db
            .prepare(
              `UPDATE users SET display_name = ?, email = ?, provider = ?,
                 revision = revision + 1, updated_at = ? WHERE id = ?`,
            )
            .run(providerIdentity.displayName, email, provider, now, user.id);
          user = getUserById(deps, user.id);
          updated = true;
        }
      }
      if (!user) throw new AppError(500, 'internal_error', 'User provisioning failed');
      const identity = identityForUser(user);
      const session = createSession(deps, user.id, idleMs, absoluteMs, userAgent);
      return { user, identity, session, created, updated };
    })();
    // Attribute the audit trail to the authenticated user, not to the
    // anonymous pre-login request context.
    runWithRequestContext({ source: 'ui', identity: result.identity }, () => {
      deps.db.db.transaction(() => {
        const now = deps.clock.nowUtc();
        if (result.created || result.updated) {
          insertAudit(
            deps.db.db,
            {
              entityType: 'user',
              entityId: result.user.id,
              action: result.created ? 'create' : 'update',
              after: toUserDto(result.user),
            },
            now,
          );
        }
        insertAudit(
          deps.db.db,
          {
            entityType: 'session',
            entityId: result.user.id,
            action: 'login',
            after: { provider, userAgent: userAgent.slice(0, 255) },
          },
          now,
        );
      })();
    });
    const expiresAtMs = Math.min(
      Date.parse(result.session.row.idle_expires_at),
      Date.parse(result.session.row.absolute_expires_at),
    );
    return {
      token: result.session.token,
      identity: result.identity,
      user: toUserDto(result.user),
      cookieMaxAgeMs: expiresAtMs - Date.parse(deps.clock.nowUtc()),
    };
  }

  function resolveSession(
    token: string | undefined,
  ): { identity: IdentityContext; renewed: boolean; expiresAtMs: number } | null {
    const resolved = resolveSessionRow(deps, token, idleMs);
    if (!resolved) return null;
    const user = getUserById(deps, resolved.row.user_id);
    if (!user || user.disabled) {
      destroySession(deps, token);
      return null;
    }
    return {
      identity: identityForUser(user),
      renewed: resolved.renewed,
      expiresAtMs: Date.parse(resolved.expiresAt),
    };
  }

  function resolveSessionIdentity(token: string | undefined): IdentityContext | null {
    return resolveSession(token)?.identity ?? null;
  }

  return {
    publicConfig(): PublicAuthConfig {
      return {
        mode: config.auth.mode,
        providers: [...config.auth.providers],
        loginUrl: config.auth.providers.includes('ldap') ? '/api/auth/login' : null,
        oidcStartUrl: config.auth.providers.includes('oidc') ? '/auth/oidc/start' : null,
      };
    },

    async loginWithPassword(
      provider: string,
      username: string,
      password: string,
      userAgent = '',
    ): Promise<AuthResult> {
      if (config.auth.mode !== 'enabled') {
        throw new AppError(409, 'auth_disabled', 'Authentication is disabled in local mode');
      }
      const boundary = registry.password[provider];
      if (!boundary) {
        throw new AppError(422, 'provider_not_enabled', `Provider ${provider} is not enabled`);
      }
      const providerIdentity = await boundary.authenticate(username, password);
      return establishSession(provider, providerIdentity, userAgent);
    },

    async beginOidcLogin(): Promise<{ authorizationUrl: string; stateHash: string }> {
      if (config.auth.mode !== 'enabled') {
        throw new AppError(409, 'auth_disabled', 'Authentication is disabled in local mode');
      }
      const oidc = registry.oidc;
      if (!oidc) throw new AppError(409, 'oidc_not_enabled', 'OIDC provider is not enabled');
      // Derived from configuration, never from the request Host header.
      const redirectUri = `${config.canonicalOrigin}/auth/oidc/callback`;
      const { authorizationUrl, transaction } = await oidc.beginAuthorization(redirectUri);
      createOidcTransaction(deps, transaction.state, {
        nonce: transaction.nonce,
        codeVerifier: transaction.codeVerifier,
        redirectUri,
      });
      return { authorizationUrl, stateHash: hashSessionToken(transaction.state) };
    },

    async completeOidcLogin(callbackUrl: URL, userAgent = ''): Promise<AuthResult> {
      if (config.auth.mode !== 'enabled') {
        throw new AppError(409, 'auth_disabled', 'Authentication is disabled in local mode');
      }
      const oidc = registry.oidc;
      if (!oidc) throw new AppError(409, 'oidc_not_enabled', 'OIDC provider is not enabled');
      if (callbackUrl.searchParams.get('error')) {
        throw new AppError(401, 'oidc_provider_error', 'The identity provider rejected the login');
      }
      const state = callbackUrl.searchParams.get('state');
      if (!state) throw new AppError(401, 'oidc_state_missing', 'Missing OIDC state parameter');
      const transaction = consumeOidcTransaction(deps, state);
      if (!transaction) {
        throw new AppError(
          401,
          'oidc_state_invalid',
          'OIDC state is invalid, expired or already used',
        );
      }
      const providerIdentity = await oidc.completeAuthorization(callbackUrl, transaction, state);
      return establishSession('oidc', providerIdentity, userAgent);
    },

    resolveSessionIdentity,

    sessionIdentityFromRequest(request: FastifyRequest): IdentityContext | null {
      const token = parseCookies(request.headers.cookie)[SESSION_COOKIE];
      const resolved = resolveSession(token);
      if (resolved?.renewed && token) {
        // The server slid the idle expiry: remember the renewal so the routes
        // re-issue the cookie with a Max-Age bounded by the remaining
        // effective (idle vs absolute) lifetime.
        renewals.set(request, {
          token,
          maxAgeMs: resolved.expiresAtMs - Date.parse(deps.clock.nowUtc()),
        });
      }
      return resolved?.identity ?? null;
    },

    consumeRenewedSession(request: FastifyRequest): { token: string; maxAgeMs: number } | null {
      const renewal = renewals.get(request) ?? null;
      renewals.delete(request);
      return renewal;
    },

    logout(token: string | undefined): void {
      if (!token) return;
      const hash = hashSessionToken(token);
      const row = deps.db.db
        .prepare('SELECT user_id FROM auth_sessions WHERE id_hash = ?')
        .get(hash) as { user_id: string } | undefined;
      if (!row) return;
      const user = getUserById(deps, row.user_id);
      destroySession(deps, token);
      if (user) {
        const identity = identityForUser(user);
        runWithRequestContext({ source: 'ui', identity }, () => {
          insertAudit(
            deps.db.db,
            { entityType: 'session', entityId: user.id, action: 'logout' },
            deps.clock.nowUtc(),
          );
        });
      }
    },

    me(identity: IdentityContext): MeDto {
      if (identity.actor === 'anonymous') return { authenticated: false };
      const base: MeDto = {
        authenticated: true,
        kind: identity.kind,
        actor: identity.actor,
        role: identity.role,
        orgIds: identity.orgIds,
        scopes: identity.scopes,
      };
      if (identity.kind !== 'session') return { ...base, user: null };
      const userId = identity.actor.startsWith('user:') ? identity.actor.slice('user:'.length) : '';
      const user = userId ? getUserById(deps, userId) : undefined;
      if (!user) return { authenticated: false };
      const memberships = deps.db.db
        .prepare(
          `SELECT m.org_id, m.role, o.name FROM memberships m
           JOIN organisations o ON o.id = m.org_id
           WHERE m.user_id = ? ORDER BY o.name COLLATE NOCASE, m.org_id`,
        )
        .all(user.id) as Array<{ org_id: string; role: string; name: string }>;
      return {
        ...base,
        user: {
          ...toUserDto(user),
          memberships: memberships.map((row) => ({
            orgId: row.org_id,
            orgName: row.name,
            role: row.role,
          })),
        },
      };
    },

    identityForUser,
  };
}
