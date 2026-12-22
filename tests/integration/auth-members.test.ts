import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/server/app';
import { fixedClock, type Clock } from '../../src/server/clock';
import { loadConfig, type Config } from '../../src/server/config';
import { SESSION_COOKIE } from '../../src/server/auth/cookies';
import {
  escapeLdapFilter,
  parseLdapUrl,
  type OidcProviderBoundary,
  type PasswordProvider,
  type ProviderRegistry,
} from '../../src/server/auth/providers';
import { hashSessionToken } from '../../src/server/auth/sessions';
import { createAuthService, type AuthService } from '../../src/server/auth/service';
import { createApiKey } from '../../src/server/core/api-keys';
import { ALL_SCOPES, hasScope, localIdentity, scopesForRole } from '../../src/server/core/authz';
import {
  addMember,
  listMembers,
  removeMember,
  updateMemberRole,
} from '../../src/server/core/members';
import { createOrganisation } from '../../src/server/core/organisations';
import type { IdentityContext } from '../../src/server/context';
import { AppError } from '../../src/server/http/errors';
import { createRuntime, type Runtime } from '../../src/server/runtime';
import { createRecord } from '../../src/server/modules/gdpr/records';
import { registerAuthRoutes } from '../../src/server/routes/auth';
import {
  createOrganisation as createOrganisationHttp,
  createTestContext,
  HEADERS,
  TEST_NOW,
  VALID_CONTROLLER_DATA,
  type TestContext,
} from '../helpers';

/**
 * Integration tests for the team authentication and membership domain.
 * All identities, subjects and organisations are fictive.
 *
 * `createWiredContext` uses the real `buildApp` wiring (session-cookie identity
 * hook, AUTH_PUBLIC_PATHS, registerAuthRoutes/registerMemberRoutes) with the
 * `AppDeps.authService` injection point so fictive providers replace LDAP/OIDC.
 */

const LDAP_SUBJECT = 'uid=jdoe,dc=example,dc=test';
const LDAP_PASSWORD = 'correct-horse-battery';
const SECOND_SUBJECT = 'uid=kdoe,dc=example,dc=test';
const SECOND_PASSWORD = 'fictive-pass-2';

const LDAP_ENV = {
  ASTREE_AUTH_PROVIDERS: 'ldap',
  ASTREE_LDAP_URL: 'ldaps://ldap.example.test:636/dc=example,dc=test?uid',
  ASTREE_SESSION_IDLE_MS: '3600000',
};

const OIDC_ENV = {
  ASTREE_AUTH_PROVIDERS: 'oidc',
  ASTREE_OIDC_ISSUER: 'https://idp.example.test',
  ASTREE_OIDC_CLIENT_ID: 'astree-fictive-client',
  ASTREE_OIDC_CLIENT_SECRET: 'fictive-secret',
  ASTREE_SESSION_IDLE_MS: '3600000',
};

type MutableClock = Clock & { advance(ms: number): void };

function mutableClock(start: string): MutableClock {
  let current = Date.parse(start);
  const paris = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Paris',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return {
    nowUtc: () => new Date(current).toISOString(),
    todayParis: () => {
      const parts = paris.formatToParts(new Date(current));
      const value = (type: Intl.DateTimeFormatPartTypes) =>
        parts.find((part) => part.type === type)?.value ?? '';
      return `${value('year')}-${value('month')}-${value('day')}`;
    },
    monotonicMs: () => current,
    advance(ms: number) {
      current += ms;
    },
  };
}

function fakeProviders(options: { ldap?: boolean; oidc?: boolean } = {}): ProviderRegistry {
  const { ldap = true, oidc = true } = options;
  const registry: ProviderRegistry = { password: {} };
  if (ldap) {
    const boundary: PasswordProvider = {
      async authenticate(username, password) {
        if (username === 'jdoe' && password === LDAP_PASSWORD) {
          return {
            subject: LDAP_SUBJECT,
            displayName: 'John Doe (fictive)',
            email: 'jdoe@example.test',
          };
        }
        if (username === 'kdoe' && password === SECOND_PASSWORD) {
          return {
            subject: SECOND_SUBJECT,
            displayName: 'Kim Doe (fictive)',
            email: 'kdoe@example.test',
          };
        }
        throw new AppError(401, 'invalid_credentials', 'Invalid username or password');
      },
    };
    registry.password.ldap = boundary;
  }
  if (oidc) {
    let counter = 0;
    const boundary: OidcProviderBoundary = {
      async beginAuthorization(redirectUri) {
        counter += 1;
        const state = `fictive-state-${counter}`;
        return {
          authorizationUrl: `https://idp.example.test/authorize?redirect_uri=${encodeURIComponent(redirectUri)}&state=${state}&scope=openid`,
          transaction: {
            state,
            nonce: `fictive-nonce-${counter}`,
            codeVerifier: `fictive-verifier-${counter}`,
          },
        };
      },
      async completeAuthorization(_callbackUrl, transaction, expectedState) {
        const suffix = expectedState.replace('fictive-state-', '');
        if (
          transaction.nonce !== `fictive-nonce-${suffix}` ||
          transaction.codeVerifier !== `fictive-verifier-${suffix}`
        ) {
          throw new AppError(401, 'oidc_exchange_failed', 'OIDC exchange failed');
        }
        return {
          subject: 'fictive-oidc-sub-1',
          displayName: 'Oidc User (fictive)',
          email: 'oidc.user@example.test',
        };
      },
    };
    registry.oidc = boundary;
  }
  return registry;
}

type WiredContext = {
  app: FastifyInstance;
  runtime: Runtime;
  service: AuthService;
  config: Config;
  clock: MutableClock;
  dir: string;
  close(): Promise<void>;
};

async function createWiredContext(
  env: Record<string, string>,
  options: { providers?: ProviderRegistry; instanceAdmins?: string[] } = {},
): Promise<WiredContext> {
  const dir = mkdtempSync(join(tmpdir(), 'astree-auth-test-'));
  const clock = mutableClock(TEST_NOW);
  const config = loadConfig({ ASTREE_DATA_DIR: dir, ...env });
  const runtime = createRuntime(config, clock);
  const service = createAuthService(runtime, options);
  // Real production wiring: buildApp resolves the session cookie through the
  // injected service (AppDeps.authService) and registers the auth/member routes.
  const app = await buildApp({ config, runtime, authService: service });
  return {
    app,
    runtime,
    service,
    config,
    clock,
    dir,
    async close() {
      await app.close();
      runtime.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

async function createLocalMemberContext(): Promise<TestContext> {
  return createTestContext();
}

async function createEnabledKeyContext(): Promise<TestContext> {
  const dir = mkdtempSync(join(tmpdir(), 'astree-test-'));
  const config = loadConfig({ ASTREE_DATA_DIR: dir, ...LDAP_ENV });
  const runtime = createRuntime(config, fixedClock(TEST_NOW));
  const app = await buildApp({ config, runtime });
  return {
    app,
    runtime,
    dir,
    async close() {
      await app.close();
      runtime.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

const closables: Array<{ close(): Promise<void> }> = [];
function track<T extends { close(): Promise<void> }>(context: T): T {
  closables.push(context);
  return context;
}

/**
 * DELETE carries no body. The shared JSON parser in http/guards.ts maps an
 * empty JSON body to {} so the request reaches the If-Match/domain checks;
 * these headers simply omit the content-type, which is equally valid.
 */
const DELETE_HEADERS = {
  host: HEADERS.host,
  origin: HEADERS.origin,
  'x-astree-request': '1',
};

afterEach(async () => {
  while (closables.length > 0) {
    await closables.pop()?.close();
  }
});

function cookiePair(response: { headers: Record<string, unknown> }): string {
  const header = response.headers['set-cookie'];
  const raw = Array.isArray(header) ? header.join(';') : String(header ?? '');
  const match = new RegExp(`(?:^|;\\s*)(${SESSION_COOKIE}=[^;]*)`).exec(raw);
  if (!match?.[1]) throw new Error(`no session cookie in: ${raw}`);
  return match[1];
}

function oidcStateCookie(response: { headers: Record<string, unknown> }): string {
  return String(response.headers['set-cookie']).split(';')[0] ?? '';
}

function cookieToken(pair: string): string {
  return pair.slice(`${SESSION_COOKIE}=`.length);
}

async function expectAppError(
  promise: Promise<unknown>,
  statusCode: number,
  code: string,
): Promise<void> {
  try {
    await promise;
    expect.unreachable(`expected AppError ${statusCode}/${code}`);
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).statusCode).toBe(statusCode);
    expect((error as AppError).code).toBe(code);
  }
}

function expectAppErrorSync(fn: () => unknown, statusCode: number, code: string): void {
  try {
    fn();
    expect.unreachable(`expected AppError ${statusCode}/${code}`);
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).statusCode).toBe(statusCode);
    expect((error as AppError).code).toBe(code);
  }
}

describe('LDAP provider boundary', () => {
  it('escapes RFC 4515 filter specials', () => {
    expect(escapeLdapFilter('a*(b)\\c\0d')).toBe('a\\2a\\28b\\29\\5cc\\00d');
    expect(escapeLdapFilter('plain-user')).toBe('plain-user');
  });

  it('parses LDAP URLs strictly', () => {
    expect(parseLdapUrl('ldaps://ldap.example.test:636/dc=example,dc=test?uid?one')).toEqual({
      origin: 'ldaps://ldap.example.test:636',
      baseDn: 'dc=example,dc=test',
      attribute: 'uid',
      scope: 'one',
    });
    expect(parseLdapUrl('ldaps://ldap.example.test/dc=example,dc=test')).toEqual({
      origin: 'ldaps://ldap.example.test',
      baseDn: 'dc=example,dc=test',
      attribute: 'uid',
      scope: 'sub',
    });
    expect(parseLdapUrl('ldap://127.0.0.1:389/dc=example,dc=test?sAMAccountName?base')).toEqual({
      origin: 'ldap://127.0.0.1:389',
      baseDn: 'dc=example,dc=test',
      attribute: 'sAMAccountName',
      scope: 'base',
    });
    expect(() => parseLdapUrl('ldap://ldap.example.test/dc=example,dc=test')).toThrow(/ldaps/);
    expect(() => parseLdapUrl('https://ldap.example.test/dc=example,dc=test')).toThrow(
      /ldap:\/\/|ldaps/,
    );
    expect(() => parseLdapUrl('ldaps://ldap.example.test/')).toThrow(/base DN/);
    expect(() => parseLdapUrl('ldaps://ldap.example.test/dc=x?uid?subtree')).toThrow(/scope/);
    expect(() => parseLdapUrl('ldaps://user:pass@ldap.example.test/dc=x')).toThrow(/credentials/);
  });
});

describe('auth routes in local no-auth mode', () => {
  it('keeps local mode usable and refuses logins', async () => {
    const context = track(await createWiredContext({}));
    const { app } = context;

    const config = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/config',
      headers: HEADERS,
    });
    expect(config.statusCode).toBe(200);
    expect(config.json()).toEqual({
      mode: 'none',
      providers: [],
      loginUrl: null,
      oidcStartUrl: null,
    });

    const me = await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: HEADERS });
    expect(me.statusCode).toBe(200);
    expect(me.json().authenticated).toBe(true);
    expect(me.json().kind).toBe('local');
    expect(me.json().role).toBe('instance_admin');

    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: HEADERS,
      payload: { provider: 'ldap', username: 'jdoe', password: 'x' },
    });
    expect(login.statusCode).toBe(409);
    expect(login.json().code).toBe('auth_disabled');

    const oidcLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: HEADERS,
      payload: { provider: 'oidc', username: 'jdoe', password: 'x' },
    });
    expect(oidcLogin.statusCode).toBe(422);
    expect(oidcLogin.json().code).toBe('oidc_use_redirect');

    const start = await app.inject({ method: 'GET', url: '/auth/oidc/start', headers: HEADERS });
    expect(start.statusCode).toBe(409);
    expect(start.json().code).toBe('auth_disabled');

    const logout = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: HEADERS,
      payload: {},
    });
    expect(logout.statusCode).toBe(200);
    expect(logout.json().ok).toBe(true);
    expect(String(logout.headers['set-cookie'])).toContain('Max-Age=0');
  });

  it('validates login input strictly and keeps the HTTP guards', async () => {
    const context = track(await createWiredContext({}));
    const { app } = context;

    const unknown = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: HEADERS,
      payload: { provider: 'ldap', username: 'jdoe', password: 'x', actor: 'spoofed' },
    });
    expect(unknown.statusCode).toBe(422);
    expect(unknown.json().code).toBe('validation_error');

    const emptyPassword = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: HEADERS,
      payload: { provider: 'ldap', username: 'jdoe', password: '' },
    });
    expect(emptyPassword.statusCode).toBe(422);

    const noOrigin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { host: HEADERS.host, 'content-type': 'application/json' },
      payload: { provider: 'ldap', username: 'jdoe', password: 'x' },
    });
    expect(noOrigin.statusCode).toBe(403);
    expect(noOrigin.json().code).toBe('origin_required');

    const noRequestHeader = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { host: HEADERS.host, origin: HEADERS.origin, 'content-type': 'application/json' },
      payload: { provider: 'ldap', username: 'jdoe', password: 'x' },
    });
    expect(noRequestHeader.statusCode).toBe(403);
    expect(noRequestHeader.json().code).toBe('request_header_required');

    const crossSite = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { ...HEADERS, 'sec-fetch-site': 'cross-site' },
      payload: { provider: 'ldap', username: 'jdoe', password: 'x' },
    });
    expect(crossSite.statusCode).toBe(403);
    expect(crossSite.json().code).toBe('cross_site_forbidden');
  });

  it('refuses to register the auth routes twice on the same app', async () => {
    const context = track(await createTestContext());
    // buildApp already registered them once; a second call must fail loudly
    // rather than silently shadowing handlers.
    expect(() => registerAuthRoutes(context.app, context.runtime)).toThrow(/already registered/);
  });
});

describe('LDAP login and session lifecycle', () => {
  it('logs in, stores only a hashed token and enforces idle expiry', async () => {
    const context = track(
      await createWiredContext(LDAP_ENV, { providers: fakeProviders({ oidc: false }) }),
    );
    const { app, runtime, clock } = context;

    const config = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/config',
      headers: HEADERS,
    });
    expect(config.json()).toEqual({
      mode: 'enabled',
      providers: ['ldap'],
      loginUrl: '/api/auth/login',
      oidcStartUrl: null,
    });

    const anonymous = await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: HEADERS });
    expect(anonymous.json().authenticated).toBe(false);

    const protectedRoute = await app.inject({
      method: 'GET',
      url: '/api/v1/orgs',
      headers: HEADERS,
    });
    expect(protectedRoute.statusCode).toBe(401);
    expect(protectedRoute.json().code).toBe('authentication_required');

    const wrongPassword = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: HEADERS,
      payload: { provider: 'ldap', username: 'jdoe', password: 'wrong' },
    });
    expect(wrongPassword.statusCode).toBe(401);
    expect(wrongPassword.json().code).toBe('invalid_credentials');

    const unknownUser = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: HEADERS,
      payload: { provider: 'ldap', username: 'nobody', password: 'wrong' },
    });
    expect(unknownUser.statusCode).toBe(401);
    expect(unknownUser.json().code).toBe('invalid_credentials');

    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: HEADERS,
      payload: { provider: 'ldap', username: 'jdoe', password: LDAP_PASSWORD },
    });
    expect(login.statusCode).toBe(200);
    expect(login.json().user.subject).toBe(`ldap:${LDAP_SUBJECT}`);
    expect(login.json().user.displayName).toBe('John Doe (fictive)');
    expect(login.json().identity.kind).toBe('session');
    const setCookie = String(login.headers['set-cookie']);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');
    expect(setCookie).toContain('Path=/');
    expect(setCookie).toContain('Max-Age=3600');
    expect(setCookie).not.toContain('Secure');
    const pair = cookiePair(login);
    const token = cookieToken(pair);
    expect(token.length).toBeGreaterThanOrEqual(40);

    const stored = runtime.db.db.prepare('SELECT id_hash FROM auth_sessions').all() as Array<{
      id_hash: string;
    }>;
    expect(stored).toHaveLength(1);
    expect(stored[0]?.id_hash).toBe(hashSessionToken(token));
    expect(stored[0]?.id_hash).not.toBe(token);
    expect(stored[0]?.id_hash).toMatch(/^[0-9a-f]{64}$/);

    const me = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { ...HEADERS, cookie: pair },
    });
    expect(me.json().authenticated).toBe(true);
    expect(me.json().user.displayName).toBe('John Doe (fictive)');
    expect(me.json().role).toBe('reader');
    expect(me.json().orgIds).toEqual([]);

    // Sliding idle expiry: active at +30min renews the lease, expired at +95min.
    clock.advance(30 * 60 * 1000);
    const active = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { ...HEADERS, cookie: pair },
    });
    expect(active.json().authenticated).toBe(true);
    clock.advance(65 * 60 * 1000);
    const expired = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { ...HEADERS, cookie: pair },
    });
    expect(expired.json().authenticated).toBe(false);
    const remaining = runtime.db.db
      .prepare('SELECT COUNT(*) AS count FROM auth_sessions')
      .get() as {
      count: number;
    };
    expect(remaining.count).toBe(0);
  });

  it('destroys sessions on logout and rejects disabled users', async () => {
    const context = track(
      await createWiredContext(LDAP_ENV, { providers: fakeProviders({ oidc: false }) }),
    );
    const { app, runtime } = context;

    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: HEADERS,
      payload: { provider: 'ldap', username: 'jdoe', password: LDAP_PASSWORD },
    });
    const pair = cookiePair(login);
    const userId = (login.json().user as { id: string }).id;

    const logout = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: { ...HEADERS, cookie: pair },
      payload: {},
    });
    expect(logout.statusCode).toBe(200);
    expect(String(logout.headers['set-cookie'])).toContain('Max-Age=0');
    const afterLogout = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { ...HEADERS, cookie: pair },
    });
    expect(afterLogout.json().authenticated).toBe(false);
    const logoutAudit = runtime.db.db
      .prepare(
        "SELECT COUNT(*) AS count FROM audit_events WHERE entity_type = 'session' AND action = 'logout'",
      )
      .get() as { count: number };
    expect(logoutAudit.count).toBe(1);

    const secondLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: HEADERS,
      payload: { provider: 'ldap', username: 'jdoe', password: LDAP_PASSWORD },
    });
    const secondPair = cookiePair(secondLogin);
    runtime.db.db.prepare('UPDATE users SET disabled = 1 WHERE id = ?').run(userId);
    const disabledMe = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { ...HEADERS, cookie: secondPair },
    });
    expect(disabledMe.json().authenticated).toBe(false);
    const disabledLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: HEADERS,
      payload: { provider: 'ldap', username: 'jdoe', password: LDAP_PASSWORD },
    });
    expect(disabledLogin.statusCode).toBe(403);
    expect(disabledLogin.json().code).toBe('account_disabled');
  });

  it('grants instance admin only to allowlisted subjects', async () => {
    const context = track(
      await createWiredContext(LDAP_ENV, {
        providers: fakeProviders({ oidc: false }),
        instanceAdmins: [`ldap:${LDAP_SUBJECT}`],
      }),
    );
    const { app } = context;
    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: HEADERS,
      payload: { provider: 'ldap', username: 'jdoe', password: LDAP_PASSWORD },
    });
    expect(login.json().identity.role).toBe('instance_admin');
    expect(login.json().identity.scopes).toHaveLength(ALL_SCOPES.length);
    const pair = cookiePair(login);
    // Instance admins are unrestricted: they can read any organisation,
    // including ones where they hold no membership.
    const org = createOrganisation(context.runtime, { name: 'Fictive Admin Org' });
    const members = await app.inject({
      method: 'GET',
      url: `/api/v1/orgs/${org.id}/members`,
      headers: { ...HEADERS, cookie: pair },
    });
    expect(members.statusCode).toBe(200);
  });

  it('rate limits password logins', async () => {
    const context = track(
      await createWiredContext(LDAP_ENV, { providers: fakeProviders({ oidc: false }) }),
    );
    const { app } = context;
    const statuses: number[] = [];
    for (let index = 0; index < 11; index += 1) {
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        headers: HEADERS,
        payload: { provider: 'ldap', username: 'jdoe', password: 'wrong' },
      });
      statuses.push(response.statusCode);
    }
    expect(statuses.slice(0, 10)).toEqual(Array(10).fill(401));
    expect(statuses[10]).toBe(429);
  });

  it('rejects unknown providers and missing OIDC configuration', async () => {
    const context = track(
      await createWiredContext(LDAP_ENV, { providers: fakeProviders({ oidc: false }) }),
    );
    const { service } = context;
    await expectAppError(
      service.loginWithPassword('oidc', 'jdoe', 'x'),
      422,
      'provider_not_enabled',
    );
    await expectAppError(service.beginOidcLogin(), 409, 'oidc_not_enabled');
    await expectAppError(
      service.completeOidcLogin(new URL('http://127.0.0.1:4318/auth/oidc/callback?code=x&state=y')),
      409,
      'oidc_not_enabled',
    );
  });
});

describe('OIDC login flow', () => {
  it('redirects, stores hashed state, completes once and rejects replays', async () => {
    const context = track(
      await createWiredContext(OIDC_ENV, { providers: fakeProviders({ ldap: false }) }),
    );
    const { app, runtime, clock, config } = context;

    const configResponse = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/config',
      headers: HEADERS,
    });
    expect(configResponse.json()).toEqual({
      mode: 'enabled',
      providers: ['oidc'],
      loginUrl: null,
      oidcStartUrl: '/auth/oidc/start',
    });

    const passwordLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: HEADERS,
      payload: { provider: 'oidc', username: 'jdoe', password: 'x' },
    });
    expect(passwordLogin.statusCode).toBe(422);
    expect(passwordLogin.json().code).toBe('oidc_use_redirect');

    const start = await app.inject({ method: 'GET', url: '/auth/oidc/start', headers: HEADERS });
    expect(start.statusCode).toBe(302);
    const location = String(start.headers.location);
    expect(location).toContain('https://idp.example.test/authorize');
    expect(location).toContain('state=fictive-state-1');
    expect(location).toContain(encodeURIComponent(`${config.canonicalOrigin}/auth/oidc/callback`));

    const stored = runtime.db.db
      .prepare('SELECT state_hash FROM auth_oidc_transactions')
      .all() as Array<{
      state_hash: string;
    }>;
    expect(stored).toHaveLength(1);
    expect(stored[0]?.state_hash).toBe(hashSessionToken('fictive-state-1'));
    expect(stored[0]?.state_hash).not.toBe('fictive-state-1');

    // The IdP redirect is a cross-site top-level navigation: the existing
    // guards must allow exactly this shape without being weakened.
    // A callback URL opened in a browser that did not start the login is
    // refused, and it does not consume the transaction (login CSRF).
    const stateCookie = oidcStateCookie(start);
    expect(String(start.headers['set-cookie'])).toMatch(/HttpOnly; SameSite=Lax/);
    expect(stateCookie).not.toContain('fictive-state-1');
    const foreign = await app.inject({
      method: 'GET',
      url: '/auth/oidc/callback?code=fictive-code&state=fictive-state-1',
      headers: { host: HEADERS.host },
    });
    expect(foreign.headers.location).toBe('/login?error=oidc_failed');

    // Providers add their own parameters (Keycloak, Google): they are ignored.
    const callback = await app.inject({
      method: 'GET',
      url: '/auth/oidc/callback?code=fictive-code&state=fictive-state-1&session_state=abc&authuser=0&scope=openid',
      headers: {
        host: HEADERS.host,
        cookie: stateCookie,
        'sec-fetch-site': 'cross-site',
        'sec-fetch-mode': 'navigate',
        'sec-fetch-dest': 'document',
      },
    });
    expect(callback.statusCode).toBe(303);
    expect(callback.headers.location).toBe('/');
    const pair = cookiePair(callback);

    const me = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { ...HEADERS, cookie: pair },
    });
    expect(me.json().authenticated).toBe(true);
    expect(me.json().user.subject).toBe('oidc:fictive-oidc-sub-1');
    expect(me.json().user.displayName).toBe('Oidc User (fictive)');

    const replay = await app.inject({
      method: 'GET',
      url: '/auth/oidc/callback?code=fictive-code&state=fictive-state-1',
      headers: { host: HEADERS.host, cookie: stateCookie },
    });
    expect(replay.statusCode).toBe(303);
    expect(replay.headers.location).toBe('/login?error=oidc_failed');

    const unknownState = await app.inject({
      method: 'GET',
      url: '/auth/oidc/callback?code=fictive-code&state=fictive-state-99',
      headers: { host: HEADERS.host },
    });
    expect(unknownState.statusCode).toBe(303);
    expect(unknownState.headers.location).toBe('/login?error=oidc_failed');

    const providerError = await app.inject({
      method: 'GET',
      url: '/auth/oidc/callback?error=access_denied&state=fictive-state-2',
      headers: { host: HEADERS.host },
    });
    expect(providerError.statusCode).toBe(303);
    expect(providerError.headers.location).toBe('/login?error=oidc_failed');

    // Transactions expire after ten minutes.
    const secondStart = await app.inject({
      method: 'GET',
      url: '/auth/oidc/start',
      headers: HEADERS,
    });
    expect(secondStart.statusCode).toBe(302);
    expect(String(secondStart.headers.location)).toContain('state=fictive-state-2');
    clock.advance(11 * 60 * 1000);
    const expired = await app.inject({
      method: 'GET',
      url: '/auth/oidc/callback?code=fictive-code&state=fictive-state-2',
      headers: { host: HEADERS.host, cookie: oidcStateCookie(secondStart) },
    });
    expect(expired.statusCode).toBe(303);
    expect(expired.headers.location).toBe('/login?error=oidc_failed');
  });

  it('shows the login page when the provider is down, then recovers without a restart', async () => {
    const context = track(await createWiredContext(OIDC_ENV));
    const original = globalThis.fetch;
    let attempts = 0;
    globalThis.fetch = (async () => {
      attempts += 1;
      if (attempts === 1) throw new TypeError('fetch failed');
      const issuer = 'https://idp.example.test';
      return Response.json({
        issuer,
        authorization_endpoint: `${issuer}/authorize`,
        token_endpoint: `${issuer}/token`,
        jwks_uri: `${issuer}/jwks`,
      });
    }) as typeof fetch;
    try {
      const start = () =>
        context.app.inject({ method: 'GET', url: '/auth/oidc/start', headers: HEADERS });
      const down = await start();
      expect(down.statusCode).toBe(303);
      expect(down.headers.location).toBe('/login?error=oidc_failed');
      const up = await start();
      expect(up.statusCode).toBe(302);
      expect(String(up.headers.location)).toContain('https://idp.example.test/authorize');
    } finally {
      globalThis.fetch = original;
    }
  });

  it('requires a state parameter', async () => {
    const context = track(
      await createWiredContext(OIDC_ENV, { providers: fakeProviders({ ldap: false }) }),
    );
    await expectAppError(
      context.service.completeOidcLogin(new URL('http://127.0.0.1:4318/auth/oidc/callback?code=x')),
      401,
      'oidc_state_missing',
    );
  });
});

describe('membership routes in local mode', () => {
  const memberPayload = {
    subject: 'jdoe-fictive',
    provider: 'ldap',
    displayName: 'John Doe (fictive)',
    email: 'jdoe@example.test',
    role: 'writer',
  };

  it('creates, lists, updates and removes members with optimistic concurrency', async () => {
    const context = track(await createLocalMemberContext());
    const { app, runtime } = context;
    const org = await createOrganisationHttp(app, 'Fictive Org A');

    const created = await app.inject({
      method: 'POST',
      url: `/api/v1/orgs/${org.id}/members`,
      headers: { ...HEADERS, 'idempotency-key': 'member-key-0001' },
      payload: memberPayload,
    });
    expect(created.statusCode).toBe(201);
    const member = created.json();
    expect(member.orgId).toBe(org.id);
    expect(member.subject).toBe('ldap:jdoe-fictive');
    expect(member.displayName).toBe('John Doe (fictive)');
    expect(member.email).toBe('jdoe@example.test');
    expect(member.provider).toBe('ldap');
    expect(member.role).toBe('writer');
    expect(member.revision).toBe(1);
    expect(created.headers.etag).toBe('"1"');

    const replay = await app.inject({
      method: 'POST',
      url: `/api/v1/orgs/${org.id}/members`,
      headers: { ...HEADERS, 'idempotency-key': 'member-key-0001' },
      payload: memberPayload,
    });
    expect(replay.statusCode).toBe(200);
    expect(replay.headers['idempotency-replayed']).toBe('true');
    expect(replay.json().id).toBe(member.id);

    const duplicate = await app.inject({
      method: 'POST',
      url: `/api/v1/orgs/${org.id}/members`,
      headers: HEADERS,
      payload: memberPayload,
    });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json().code).toBe('member_exists');

    const list = await app.inject({
      method: 'GET',
      url: `/api/v1/orgs/${org.id}/members`,
      headers: HEADERS,
    });
    expect(list.statusCode).toBe(200);
    expect(list.json().items).toHaveLength(1);

    const noMatch = await app.inject({
      method: 'PATCH',
      url: `/api/v1/orgs/${org.id}/members/${member.id}`,
      headers: HEADERS,
      payload: { role: 'validator' },
    });
    expect(noMatch.statusCode).toBe(428);

    const stale = await app.inject({
      method: 'PATCH',
      url: `/api/v1/orgs/${org.id}/members/${member.id}`,
      headers: { ...HEADERS, 'if-match': '"99"' },
      payload: { role: 'validator' },
    });
    expect(stale.statusCode).toBe(412);

    const updated = await app.inject({
      method: 'PATCH',
      url: `/api/v1/orgs/${org.id}/members/${member.id}`,
      headers: { ...HEADERS, 'if-match': '"1"' },
      payload: { role: 'validator' },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().role).toBe('validator');
    expect(updated.json().revision).toBe(2);
    expect(updated.headers.etag).toBe('"2"');

    const noOp = await app.inject({
      method: 'PATCH',
      url: `/api/v1/orgs/${org.id}/members/${member.id}`,
      headers: { ...HEADERS, 'if-match': '"2"' },
      payload: { role: 'validator' },
    });
    expect(noOp.statusCode).toBe(200);
    expect(noOp.json().revision).toBe(2);

    const deleteNoMatch = await app.inject({
      method: 'DELETE',
      url: `/api/v1/orgs/${org.id}/members/${member.id}`,
      headers: DELETE_HEADERS,
    });
    expect(deleteNoMatch.statusCode).toBe(428);

    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/v1/orgs/${org.id}/members/${member.id}`,
      headers: { ...DELETE_HEADERS, 'if-match': '"2"' },
    });
    expect(deleted.statusCode).toBe(200);
    expect(deleted.json()).toEqual({ deleted: true, id: member.id });

    const afterDelete = await app.inject({
      method: 'GET',
      url: `/api/v1/orgs/${org.id}/members`,
      headers: HEADERS,
    });
    expect(afterDelete.json().items).toHaveLength(0);

    const deleteAgain = await app.inject({
      method: 'DELETE',
      url: `/api/v1/orgs/${org.id}/members/${member.id}`,
      headers: { ...DELETE_HEADERS, 'if-match': '"2"' },
    });
    expect(deleteAgain.statusCode).toBe(404);
    expect(deleteAgain.json().code).toBe('member_not_found');

    const actions = runtime.db.db
      .prepare(
        "SELECT DISTINCT action FROM audit_events WHERE entity_type = 'member' ORDER BY action",
      )
      .all() as Array<{ action: string }>;
    expect(actions.map((row) => row.action)).toEqual(['create', 'delete', 'update']);
    const events = runtime.db.db
      .prepare("SELECT DISTINCT type FROM events WHERE type LIKE 'member.%' ORDER BY type")
      .all() as Array<{ type: string }>;
    expect(events.map((row) => row.type)).toEqual([
      'member.added',
      'member.removed',
      'member.updated',
    ]);
  });

  it('validates member input strictly', async () => {
    const context = track(await createLocalMemberContext());
    const { app } = context;
    const org = await createOrganisationHttp(app, 'Fictive Org Strict');
    const url = `/api/v1/orgs/${org.id}/members`;

    const cases: Array<{ payload: unknown; name: string }> = [
      { payload: {}, name: 'empty' },
      { payload: { subject: 'x', role: 'reader' }, name: 'missing provider' },
      { payload: { subject: 'x', provider: 'ldap', role: 'reader' }, name: 'missing displayName' },
      {
        payload: {
          userId: 'abc',
          subject: 'x',
          provider: 'ldap',
          displayName: 'X',
          role: 'reader',
        },
        name: 'both userId and subject',
      },
      {
        payload: { userId: 'abc', displayName: 'X', role: 'reader' },
        name: 'displayName with userId',
      },
      { payload: { ...memberPayload, role: 'superuser' }, name: 'unknown role' },
      { payload: { ...memberPayload, email: 'not-an-email' }, name: 'bad email' },
      { payload: { ...memberPayload, extra: true }, name: 'unknown field' },
    ];
    for (const testCase of cases) {
      const response = await app.inject({
        method: 'POST',
        url,
        headers: HEADERS,
        payload: testCase.payload as Record<string, unknown>,
      });
      expect(response.statusCode, testCase.name).toBe(422);
      expect(response.json().code, testCase.name).toBe('validation_error');
    }

    const badPatch = await app.inject({
      method: 'PATCH',
      url: `${url}/whatever`,
      headers: { ...HEADERS, 'if-match': '"1"' },
      payload: { role: 'reader', extra: 1 },
    });
    expect(badPatch.statusCode).toBe(422);
  });

  it('adds an existing user by userId and protects the last org admin', async () => {
    const context = track(await createLocalMemberContext());
    const { app } = context;
    const org = await createOrganisationHttp(app, 'Fictive Org Admins');
    const otherOrg = await createOrganisationHttp(app, 'Fictive Org Elsewhere');

    const first = await app.inject({
      method: 'POST',
      url: `/api/v1/orgs/${org.id}/members`,
      headers: HEADERS,
      payload: {
        subject: 'admin-one',
        provider: 'ldap',
        displayName: 'Admin One (fictive)',
        role: 'org_admin',
      },
    });
    expect(first.statusCode).toBe(201);
    const firstMember = first.json();

    const byUserId = await app.inject({
      method: 'POST',
      url: `/api/v1/orgs/${otherOrg.id}/members`,
      headers: HEADERS,
      payload: { userId: firstMember.userId, role: 'reader' },
    });
    expect(byUserId.statusCode).toBe(201);
    expect(byUserId.json().subject).toBe('ldap:admin-one');

    const missingUser = await app.inject({
      method: 'POST',
      url: `/api/v1/orgs/${org.id}/members`,
      headers: HEADERS,
      payload: { userId: 'no-such-user', role: 'reader' },
    });
    expect(missingUser.statusCode).toBe(404);
    expect(missingUser.json().code).toBe('user_not_found');

    const second = await app.inject({
      method: 'POST',
      url: `/api/v1/orgs/${org.id}/members`,
      headers: HEADERS,
      payload: {
        subject: 'admin-two',
        provider: 'ldap',
        displayName: 'Admin Two (fictive)',
        role: 'org_admin',
      },
    });
    const secondMember = second.json();

    const demoteFirst = await app.inject({
      method: 'PATCH',
      url: `/api/v1/orgs/${org.id}/members/${firstMember.id}`,
      headers: { ...HEADERS, 'if-match': '"1"' },
      payload: { role: 'reader' },
    });
    expect(demoteFirst.statusCode).toBe(200);

    const demoteLast = await app.inject({
      method: 'PATCH',
      url: `/api/v1/orgs/${org.id}/members/${secondMember.id}`,
      headers: { ...HEADERS, 'if-match': '"1"' },
      payload: { role: 'reader' },
    });
    expect(demoteLast.statusCode).toBe(422);
    expect(demoteLast.json().code).toBe('last_org_admin');

    const removeLast = await app.inject({
      method: 'DELETE',
      url: `/api/v1/orgs/${org.id}/members/${secondMember.id}`,
      headers: { ...DELETE_HEADERS, 'if-match': '"1"' },
    });
    expect(removeLast.statusCode).toBe(422);
    expect(removeLast.json().code).toBe('last_org_admin');

    const removeFirst = await app.inject({
      method: 'DELETE',
      url: `/api/v1/orgs/${org.id}/members/${firstMember.id}`,
      headers: { ...DELETE_HEADERS, 'if-match': '"2"' },
    });
    expect(removeFirst.statusCode).toBe(200);

    const removeNowLast = await app.inject({
      method: 'DELETE',
      url: `/api/v1/orgs/${org.id}/members/${secondMember.id}`,
      headers: { ...DELETE_HEADERS, 'if-match': '"1"' },
    });
    expect(removeNowLast.statusCode).toBe(422);
    expect(removeNowLast.json().code).toBe('last_org_admin');
  });

  it('returns 404 for unknown organisations and keeps guards on member writes', async () => {
    const context = track(await createLocalMemberContext());
    const { app } = context;

    const missing = await app.inject({
      method: 'GET',
      url: '/api/v1/orgs/org-does-not-exist/members',
      headers: HEADERS,
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().code).toBe('organisation_not_found');

    const noOrigin = await app.inject({
      method: 'POST',
      url: '/api/v1/orgs/org-does-not-exist/members',
      headers: { host: HEADERS.host, 'content-type': 'application/json' },
      payload: memberPayload,
    });
    expect(noOrigin.statusCode).toBe(403);
    expect(noOrigin.json().code).toBe('origin_required');

    // Body-parsing contract (shared parser in http/guards.ts, see
    // INTEGRATION.md decision 2): an empty JSON body is parsed as {} so a
    // DELETE reaches the If-Match check (428 here, not a parser 400), while
    // genuinely malformed JSON stays a 400 problem+json.
    const org = await createOrganisationHttp(app, 'Fictive Org Delete Contract');
    const created = await app.inject({
      method: 'POST',
      url: `/api/v1/orgs/${org.id}/members`,
      headers: HEADERS,
      payload: memberPayload,
    });
    const memberId = (created.json() as { id: string }).id;

    const emptyJsonDelete = await app.inject({
      method: 'DELETE',
      url: `/api/v1/orgs/${org.id}/members/${memberId}`,
      headers: HEADERS,
    });
    expect(emptyJsonDelete.statusCode).toBe(428);
    expect(emptyJsonDelete.json().code).toBe('precondition_required');

    const malformedDelete = await app.inject({
      method: 'DELETE',
      url: `/api/v1/orgs/${org.id}/members/${memberId}`,
      headers: { ...HEADERS, 'if-match': '"1"' },
      payload: '{not valid json',
    });
    expect(malformedDelete.statusCode).toBe(400);
    expect(malformedDelete.json().code).toBe('invalid_json');

    // The membership is untouched by both rejected requests.
    const stillThere = await app.inject({
      method: 'GET',
      url: `/api/v1/orgs/${org.id}/members`,
      headers: HEADERS,
    });
    expect(stillThere.json().items).toHaveLength(1);
  });
});

describe('membership authorization with API keys (auth enabled)', () => {
  it('enforces scopes and organisation restriction end to end', async () => {
    const context = track(await createEnabledKeyContext());
    const { app, runtime } = context;
    const org = createOrganisation(runtime, { name: 'Fictive Key Org' });
    const otherOrg = createOrganisation(runtime, { name: 'Fictive Other Org' });
    const adminIdentity: IdentityContext = {
      kind: 'session',
      actor: 'user:seed-admin',
      role: 'instance_admin',
      orgIds: [],
      scopes: scopesForRole('instance_admin'),
    };
    const readKey = createApiKey(
      runtime,
      {
        label: 'Fictive read key',
        type: 'integration',
        scopes: ['members:read'],
        orgIds: [org.id],
      },
      adminIdentity,
    ).secret;
    const writeKey = createApiKey(
      runtime,
      {
        label: 'Fictive write key',
        type: 'integration',
        scopes: ['members:read', 'members:write'],
        orgIds: [org.id],
      },
      adminIdentity,
    ).secret;
    const foreignKey = createApiKey(
      runtime,
      {
        label: 'Fictive foreign key',
        type: 'integration',
        scopes: ['members:read', 'members:write'],
        orgIds: [otherOrg.id],
      },
      adminIdentity,
    ).secret;

    const url = `/api/v1/orgs/${org.id}/members`;
    const bearer = (secret: string) => ({ host: HEADERS.host, authorization: `Bearer ${secret}` });

    const anonymous = await app.inject({ method: 'GET', url, headers: HEADERS });
    expect(anonymous.statusCode).toBe(401);
    expect(anonymous.json().code).toBe('authentication_required');

    const badKey = await app.inject({ method: 'GET', url, headers: bearer('astree_k1_wrong') });
    expect(badKey.statusCode).toBe(401);
    expect(badKey.json().code).toBe('invalid_api_key');

    const readList = await app.inject({ method: 'GET', url, headers: bearer(readKey) });
    expect(readList.statusCode).toBe(200);
    expect(readList.json().items).toEqual([]);

    const readWrite = await app.inject({
      method: 'POST',
      url,
      headers: { ...bearer(readKey), ...HEADERS },
      payload: {
        subject: 'kdoe',
        provider: 'ldap',
        displayName: 'Kim Doe (fictive)',
        role: 'reader',
      },
    });
    expect(readWrite.statusCode).toBe(403);
    expect(readWrite.json().code).toBe('insufficient_scope');

    const write = await app.inject({
      method: 'POST',
      url,
      headers: { ...bearer(writeKey), ...HEADERS },
      payload: {
        subject: 'kdoe',
        provider: 'ldap',
        displayName: 'Kim Doe (fictive)',
        role: 'reader',
      },
    });
    expect(write.statusCode).toBe(201);

    const foreign = await app.inject({
      method: 'POST',
      url,
      headers: { ...bearer(foreignKey), ...HEADERS },
      payload: {
        subject: 'kdoe',
        provider: 'ldap',
        displayName: 'Kim Doe (fictive)',
        role: 'reader',
      },
    });
    expect(foreign.statusCode).toBe(403);

    const foreignList = await app.inject({ method: 'GET', url, headers: bearer(foreignKey) });
    expect(foreignList.statusCode).toBe(403);

    const memberId = (write.json() as { id: string }).id;
    const readPatch = await app.inject({
      method: 'PATCH',
      url: `${url}/${memberId}`,
      headers: { ...bearer(readKey), ...HEADERS, 'if-match': '"1"' },
      payload: { role: 'writer' },
    });
    expect(readPatch.statusCode).toBe(403);

    const writeDelete = await app.inject({
      method: 'DELETE',
      url: `${url}/${memberId}`,
      headers: { ...DELETE_HEADERS, authorization: `Bearer ${writeKey}`, 'if-match': '"1"' },
    });
    expect(writeDelete.statusCode).toBe(200);
  });
});

describe('membership service permission matrix', () => {
  it('enforces per-organisation roles for sessions and scopes for keys', async () => {
    const context = track(
      await createWiredContext(LDAP_ENV, { providers: fakeProviders({ oidc: false }) }),
    );
    const { runtime } = context;
    const local = localIdentity();
    const org = createOrganisation(runtime, { name: 'Matrix Org A' });
    const otherOrg = createOrganisation(runtime, { name: 'Matrix Org B' });

    const readerB = addMember(
      runtime,
      otherOrg.id,
      { subject: 'reader-b', provider: 'ldap', displayName: 'Reader B (fictive)', role: 'reader' },
      local,
    );
    const cross = addMember(
      runtime,
      org.id,
      { subject: 'cross', provider: 'ldap', displayName: 'Cross (fictive)', role: 'org_admin' },
      local,
    );
    addMember(runtime, otherOrg.id, { userId: cross.userId, role: 'reader' }, local);

    const readerIdentity: IdentityContext = {
      kind: 'session',
      actor: `user:${readerB.userId}`,
      role: 'reader',
      orgIds: [otherOrg.id],
      scopes: scopesForRole('reader'),
    };
    const crossIdentity: IdentityContext = {
      kind: 'session',
      actor: `user:${cross.userId}`,
      role: 'org_admin',
      orgIds: [org.id, otherOrg.id],
      scopes: scopesForRole('org_admin'),
    };
    const keyIdentity: IdentityContext = {
      kind: 'api_key',
      actor: 'api-key:fictive',
      role: 'org_admin',
      orgIds: [org.id],
      scopes: ['members:read', 'members:write'],
      apiKeyId: 'fictive-key',
    };
    const instanceAdminIdentity: IdentityContext = {
      kind: 'session',
      actor: 'user:someone',
      role: 'instance_admin',
      orgIds: [],
      scopes: [...ALL_SCOPES],
    };
    const newMember = {
      subject: 'newbie',
      provider: 'ldap' as const,
      displayName: 'Newbie (fictive)',
      role: 'reader' as const,
    };

    // Readers can list the member list of their own organisation only.
    expect(listMembers(runtime, otherOrg.id, readerIdentity)).toHaveLength(2);
    expectAppErrorSync(
      () => listMembers(runtime, org.id, readerIdentity),
      403,
      'insufficient_scope',
    );
    expectAppErrorSync(
      () => addMember(runtime, otherOrg.id, newMember, readerIdentity),
      403,
      'insufficient_scope',
    );

    // The critical case: org_admin in A but only reader in B must not manage B.
    expectAppErrorSync(
      () => addMember(runtime, otherOrg.id, newMember, crossIdentity),
      403,
      'insufficient_role',
    );
    expectAppErrorSync(
      () => updateMemberRole(runtime, otherOrg.id, readerB.id, 'writer', 1, crossIdentity),
      403,
      'insufficient_role',
    );
    expectAppErrorSync(
      () => removeMember(runtime, otherOrg.id, readerB.id, 1, crossIdentity),
      403,
      'insufficient_role',
    );
    expect(listMembers(runtime, otherOrg.id, crossIdentity)).toHaveLength(2);
    expect(addMember(runtime, org.id, newMember, crossIdentity).role).toBe('reader');

    // API keys are authorised by scope + organisation restriction only.
    expect(
      addMember(runtime, org.id, { ...newMember, subject: 'key-added' }, keyIdentity).subject,
    ).toBe('ldap:key-added');
    expectAppErrorSync(
      () => addMember(runtime, otherOrg.id, { ...newMember, subject: 'key-foreign' }, keyIdentity),
      403,
      'insufficient_scope',
    );

    // Instance admins are unrestricted.
    expect(
      addMember(
        runtime,
        otherOrg.id,
        { ...newMember, subject: 'admin-added' },
        instanceAdminIdentity,
      ).subject,
    ).toBe('ldap:admin-added');
  });
});

describe('session identity reflects membership changes', () => {
  it('applies grants and revocations without re-login', async () => {
    const context = track(
      await createWiredContext(LDAP_ENV, { providers: fakeProviders({ oidc: false }) }),
    );
    const { runtime, service } = context;
    const local = localIdentity();

    const login = await service.loginWithPassword('ldap', 'jdoe', LDAP_PASSWORD);
    const token = login.token;
    expect(service.resolveSessionIdentity(token)?.orgIds).toEqual([]);
    expect(service.resolveSessionIdentity(token)?.scopes).toEqual([]);

    const org = createOrganisation(runtime, { name: 'Session Org' });
    const membership = addMember(
      runtime,
      org.id,
      { userId: login.user.id, role: 'org_admin' },
      local,
    );

    // Same lockout rule as the HTTP routes, pinned at service level: the sole
    // org_admin can be neither demoted nor removed (SPEC §4.2/§4.3 decision,
    // see assertNotLastOrgAdmin and INTEGRATION.md).
    expectAppErrorSync(
      () => removeMember(runtime, org.id, membership.id, membership.revision, local),
      422,
      'last_org_admin',
    );
    expectAppErrorSync(
      () => updateMemberRole(runtime, org.id, membership.id, 'reader', membership.revision, local),
      422,
      'last_org_admin',
    );

    // A second administrator so removing the first is allowed by the
    // last-org-admin guard.
    addMember(
      runtime,
      org.id,
      {
        subject: 'second-admin',
        provider: 'ldap',
        displayName: 'Second Admin (fictive)',
        role: 'org_admin',
      },
      local,
    );

    const granted = service.resolveSessionIdentity(token);
    expect(granted?.role).toBe('org_admin');
    expect(granted?.orgIds).toEqual([org.id]);
    expect(granted?.scopes).toContain('members:write');

    removeMember(runtime, org.id, membership.id, membership.revision, local);
    const revoked = service.resolveSessionIdentity(token);
    expect(revoked?.orgIds).toEqual([]);
    expect(revoked?.scopes).toEqual([]);
  });

  it('serves membership routes to session users over HTTP with per-org enforcement', async () => {
    const context = track(
      await createWiredContext(LDAP_ENV, { providers: fakeProviders({ oidc: false }) }),
    );
    const { app, runtime, service } = context;
    const local = localIdentity();
    const org = createOrganisation(runtime, { name: 'Http Session Org' });

    const adminLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: HEADERS,
      payload: { provider: 'ldap', username: 'jdoe', password: LDAP_PASSWORD },
    });
    const adminPair = cookiePair(adminLogin);
    const adminUserId = (adminLogin.json().user as { id: string }).id;
    addMember(runtime, org.id, { userId: adminUserId, role: 'org_admin' }, local);

    const list = await app.inject({
      method: 'GET',
      url: `/api/v1/orgs/${org.id}/members`,
      headers: { ...HEADERS, cookie: adminPair },
    });
    expect(list.statusCode).toBe(200);
    expect(list.json().items).toHaveLength(1);

    const created = await app.inject({
      method: 'POST',
      url: `/api/v1/orgs/${org.id}/members`,
      headers: { ...HEADERS, cookie: adminPair },
      payload: {
        subject: 'http-member',
        provider: 'ldap',
        displayName: 'Http Member (fictive)',
        role: 'reader',
      },
    });
    expect(created.statusCode).toBe(201);

    const me = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { ...HEADERS, cookie: adminPair },
    });
    expect(me.json().user.memberships).toHaveLength(1);
    expect(me.json().user.memberships[0].orgName).toBe('Http Session Org');
    expect(me.json().user.memberships[0].role).toBe('org_admin');

    // A reader session can read the list but cannot write.
    const readerLogin = await service.loginWithPassword('ldap', 'kdoe', SECOND_PASSWORD);
    addMember(runtime, org.id, { userId: readerLogin.user.id, role: 'reader' }, local);
    const readerPair = `${SESSION_COOKIE}=${readerLogin.token}`;

    const readerList = await app.inject({
      method: 'GET',
      url: `/api/v1/orgs/${org.id}/members`,
      headers: { ...HEADERS, cookie: readerPair },
    });
    expect(readerList.statusCode).toBe(200);

    const readerWrite = await app.inject({
      method: 'POST',
      url: `/api/v1/orgs/${org.id}/members`,
      headers: { ...HEADERS, cookie: readerPair },
      payload: { subject: 'nope', provider: 'ldap', displayName: 'Nope (fictive)', role: 'reader' },
    });
    expect(readerWrite.statusCode).toBe(403);
    expect(readerWrite.json().code).toBe('insufficient_scope');

    const readerPatch = await app.inject({
      method: 'PATCH',
      url: `/api/v1/orgs/${org.id}/members/${(created.json() as { id: string }).id}`,
      headers: { ...HEADERS, cookie: readerPair, 'if-match': '"1"' },
      payload: { role: 'writer' },
    });
    expect(readerPatch.statusCode).toBe(403);
  });
});

describe('cross-organisation escalation regression', () => {
  it('org_admin in A + reader in B cannot write, validate or admin in B', async () => {
    const context = track(
      await createWiredContext(LDAP_ENV, {
        providers: fakeProviders({ oidc: false }),
      }),
    );
    const { app, runtime, service } = context;
    const local = localIdentity();
    const orgA = createOrganisation(runtime, { name: 'Regression Org A' });
    const orgB = createOrganisation(runtime, { name: 'Regression Org B' });

    const login = await service.loginWithPassword('ldap', 'jdoe', LDAP_PASSWORD);
    addMember(runtime, orgA.id, { userId: login.user.id, role: 'org_admin' }, local);
    addMember(runtime, orgB.id, { userId: login.user.id, role: 'reader' }, local);

    const identity = service.resolveSessionIdentity(login.token);
    expect(identity).not.toBeNull();
    const session = identity as IdentityContext;

    // Per-organisation maps are populated from each membership row; the flat
    // role/scopes remain only for transverse display, never for org-scoped
    // authorisation (hasScope/assertRole use orgScopes/orgRoles when orgId is
    // given — see core/authz.ts).
    expect(session.orgRoles?.[orgA.id]).toBe('org_admin');
    expect(session.orgRoles?.[orgB.id]).toBe('reader');
    expect(session.orgScopes?.[orgA.id]).toContain('parties:write');
    expect(session.orgScopes?.[orgA.id]).toContain('controller_records:validate');
    expect(session.orgScopes?.[orgB.id]).toContain('parties:read');
    expect(session.orgScopes?.[orgB.id]).not.toContain('parties:write');
    expect(session.orgScopes?.[orgB.id]).not.toContain('controller_records:validate');
    expect(session.orgScopes?.[orgB.id]).not.toContain('members:write');
    expect(session.role).toBe('org_admin');

    expect(hasScope(session, 'parties:write', orgA.id)).toBe(true);
    expect(hasScope(session, 'parties:write', orgB.id)).toBe(false);
    expect(hasScope(session, 'controller_records:validate', orgB.id)).toBe(false);
    expect(hasScope(session, 'members:write', orgB.id)).toBe(false);

    const pair = `${SESSION_COOKIE}=${login.token}`;
    const partyPayload = { name: 'Fictive Processor', types: ['processor'], alertHours: 24 };

    // Write in B is refused; the identical write in A succeeds.
    const writeB = await app.inject({
      method: 'POST',
      url: `/api/v1/orgs/${orgB.id}/parties`,
      headers: { ...HEADERS, cookie: pair },
      payload: partyPayload,
    });
    expect(writeB.statusCode).toBe(403);
    expect(writeB.json().code).toBe('insufficient_scope');

    const writeA = await app.inject({
      method: 'POST',
      url: `/api/v1/orgs/${orgA.id}/parties`,
      headers: { ...HEADERS, cookie: pair },
      payload: partyPayload,
    });
    expect(writeA.statusCode).toBe(201);

    // Validate in B is refused even though the flat role is org_admin.
    const recordB = createRecord(runtime, 'controller', orgB.id, VALID_CONTROLLER_DATA, local);
    const validateB = await app.inject({
      method: 'POST',
      url: `/api/v1/orgs/${orgB.id}/controller-records/${recordB.id}/validate`,
      headers: { ...HEADERS, cookie: pair, 'if-match': '"1"' },
      payload: {},
    });
    expect(validateB.statusCode).toBe(403);
    expect(validateB.json().code).toBe('insufficient_scope');

    // Role-gated routes use the per-organisation role too.
    const auditB = await app.inject({
      method: 'GET',
      url: `/api/v1/orgs/${orgB.id}/audit-events`,
      headers: { ...HEADERS, cookie: pair },
    });
    expect(auditB.statusCode).toBe(403);
    expect(auditB.json().code).toBe('insufficient_role');

    const auditA = await app.inject({
      method: 'GET',
      url: `/api/v1/orgs/${orgA.id}/audit-events`,
      headers: { ...HEADERS, cookie: pair },
    });
    expect(auditA.statusCode).toBe(200);
  });
});
