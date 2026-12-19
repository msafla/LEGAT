import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { SESSION_COOKIE, sessionCookieHeader } from '../../src/server/auth/cookies';
import type { ProviderRegistry } from '../../src/server/auth/providers';
import { createAuthService, type AuthService } from '../../src/server/auth/service';
import {
  destroyUserSessions,
  hashSessionToken,
  resolveSessionRow,
} from '../../src/server/auth/sessions';
import { buildApp } from '../../src/server/app';
import type { Clock } from '../../src/server/clock';
import { loadConfig, type Config } from '../../src/server/config';
import { openDatabase, type MutationDeps } from '../../src/server/db/database';
import { CURRENT_SCHEMA_VERSION } from '../../src/server/db/migrate';
import { AppError } from '../../src/server/http/errors';
import { createRuntime, type Runtime } from '../../src/server/runtime';
import { HEADERS, TEST_NOW } from '../helpers';

/**
 * Focused coverage for the absolute session lifetime (ASTREE_SESSION_ABSOLUTE_MS,
 * migration 005) and the cookie/server lifetime consistency fix.
 * All identities, subjects and tokens are fictive; clocks are injectable.
 */

const LDAP_SUBJECT = 'uid=jdoe,dc=example,dc=test';
const LDAP_PASSWORD = 'fictive-password-1';
const SECOND_SUBJECT = 'uid=kdoe,dc=example,dc=test';
const SECOND_PASSWORD = 'fictive-password-2';

/** Idle 1 h, absolute 2 h unless overridden per test. */
const ABSOLUTE_ENV = {
  ASTREE_AUTH_PROVIDERS: 'ldap',
  ASTREE_LDAP_URL: 'ldaps://ldap.example.test:636/dc=example,dc=test?uid',
  ASTREE_SESSION_IDLE_MS: '3600000',
  ASTREE_SESSION_ABSOLUTE_MS: '7200000',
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

function fakeProviders(): ProviderRegistry {
  return {
    password: {
      ldap: {
        async authenticate(username, password) {
          if (username === 'jdoe' && password === LDAP_PASSWORD) {
            return { subject: LDAP_SUBJECT, displayName: 'John Doe (fictive)' };
          }
          if (username === 'kdoe' && password === SECOND_PASSWORD) {
            return { subject: SECOND_SUBJECT, displayName: 'Kim Doe (fictive)' };
          }
          throw new AppError(401, 'invalid_credentials', 'Invalid username or password');
        },
      },
    },
  };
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

async function createWiredContext(env: Record<string, string>): Promise<WiredContext> {
  const dir = mkdtempSync(join(tmpdir(), 'astree-abs-test-'));
  const clock = mutableClock(TEST_NOW);
  const config = loadConfig({ ASTREE_DATA_DIR: dir, ...env });
  const runtime = createRuntime(config, clock);
  const service = createAuthService(runtime, { providers: fakeProviders() });
  // Real production wiring, as in auth-members.test.ts.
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

const closables: Array<{ close(): Promise<void> }> = [];
function track<T extends { close(): Promise<void> }>(context: T): T {
  closables.push(context);
  return context;
}

afterEach(async () => {
  while (closables.length > 0) {
    await closables.pop()?.close();
  }
});

async function login(
  app: FastifyInstance,
  username = 'jdoe',
  password = LDAP_PASSWORD,
): Promise<{ statusCode: number; headers: Record<string, unknown>; json(): unknown }> {
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    headers: HEADERS,
    payload: { provider: 'ldap', username, password },
  });
  expect(response.statusCode).toBe(200);
  return response;
}

function cookiePair(response: { headers: Record<string, unknown> }): string {
  const header = response.headers['set-cookie'];
  const raw = Array.isArray(header) ? header.join(';') : String(header ?? '');
  const match = new RegExp(`(?:^|;\\s*)(${SESSION_COOKIE}=[^;]*)`).exec(raw);
  if (!match?.[1]) throw new Error(`no session cookie in: ${raw}`);
  return match[1];
}

function cookieToken(pair: string): string {
  return pair.slice(`${SESSION_COOKIE}=`.length);
}

function maxAgeOf(response: { headers: Record<string, unknown> }): number | null {
  const header = response.headers['set-cookie'];
  const raw = Array.isArray(header) ? header.join(';') : String(header ?? '');
  const match = /Max-Age=(\d+)/.exec(raw);
  return match?.[1] ? Number(match[1]) : null;
}

function me(app: FastifyInstance, pair: string) {
  return app.inject({
    method: 'GET',
    url: '/api/v1/auth/me',
    headers: { ...HEADERS, cookie: pair },
  });
}

function sessionCount(runtime: Runtime): number {
  const row = runtime.db.db.prepare('SELECT COUNT(*) AS count FROM auth_sessions').get() as {
    count: number;
  };
  return row.count;
}

describe('absolute session lifetime', () => {
  it('stores absolute_expires_at on new sessions and expires an active session at the absolute TTL', async () => {
    const context = track(await createWiredContext(ABSOLUTE_ENV));
    const { app, runtime, clock } = context;

    const loginResponse = await login(app);
    const pair = cookiePair(loginResponse);
    // Login cookie Max-Age = min(idle 1 h, absolute 2 h).
    expect(maxAgeOf(loginResponse)).toBe(3600);

    // New sessions store the absolute expiry (TEST_NOW + 2 h).
    const stored = runtime.db.db
      .prepare('SELECT created_at, absolute_expires_at FROM auth_sessions')
      .get() as { created_at: string; absolute_expires_at: string };
    expect(stored.created_at).toBe(TEST_NOW);
    expect(stored.absolute_expires_at).toBe('2028-04-15T12:00:00.000Z');

    // Active every 30 minutes: each request slides the idle lease.
    clock.advance(30 * 60 * 1000);
    expect((await me(app, pair)).json().authenticated).toBe(true); // idle → +1h30m
    clock.advance(30 * 60 * 1000);
    expect((await me(app, pair)).json().authenticated).toBe(true); // idle → +2h
    clock.advance(30 * 60 * 1000);
    const stillActive = await me(app, pair); // +1h30m: idle slides to +2h30m, absolute caps at +2h
    expect(stillActive.json().authenticated).toBe(true);
    // The renewal cookie is bounded by the remaining absolute lifetime: 30 min.
    expect(maxAgeOf(stillActive)).toBe(1800);

    // At +2h the absolute TTL hits even though the idle lease was slid to +2h30m.
    clock.advance(30 * 60 * 1000);
    const expired = await me(app, pair);
    expect(expired.json().authenticated).toBe(false);
    expect(sessionCount(runtime)).toBe(0);
  });

  it('still expires on idle timeout when the absolute TTL is later', async () => {
    const context = track(await createWiredContext(ABSOLUTE_ENV));
    const { app, runtime, clock } = context;
    const pair = cookiePair(await login(app));

    clock.advance(30 * 60 * 1000);
    expect((await me(app, pair)).json().authenticated).toBe(true); // slides idle to +1h30m

    // +1h31m: the idle lease (+1h30m) elapsed; the absolute TTL (+2h) is not reached.
    clock.advance(61 * 60 * 1000);
    const expired = await me(app, pair);
    expect(expired.json().authenticated).toBe(false);
    expect(sessionCount(runtime)).toBe(0);
  });

  it('lets the absolute TTL win when it is shorter than the idle TTL', async () => {
    const context = track(
      await createWiredContext({
        ...ABSOLUTE_ENV,
        ASTREE_SESSION_IDLE_MS: '14400000', // 4 h idle
        ASTREE_SESSION_ABSOLUTE_MS: '3600000', // 1 h absolute
      }),
    );
    const { app, runtime, clock } = context;

    const loginResponse = await login(app);
    const pair = cookiePair(loginResponse);
    expect(maxAgeOf(loginResponse)).toBe(3600); // min(4 h, 1 h)

    clock.advance(30 * 60 * 1000);
    const active = await me(app, pair);
    expect(active.json().authenticated).toBe(true);
    // Idle slid to +4h30m, but the renewal cookie is capped by the absolute TTL.
    expect(maxAgeOf(active)).toBe(1800);

    clock.advance(30 * 60 * 1000); // +1h: absolute TTL hits despite the slid idle lease
    const expired = await me(app, pair);
    expect(expired.json().authenticated).toBe(false);
    expect(sessionCount(runtime)).toBe(0);
  });

  it('re-issues the cookie only when the server slides the idle lease, keeping security attributes', async () => {
    const context = track(await createWiredContext(ABSOLUTE_ENV));
    const { app, runtime, clock } = context;

    const loginResponse = await login(app);
    const pair = cookiePair(loginResponse);
    const token = cookieToken(pair);
    const loginCookie = String(loginResponse.headers['set-cookie']);
    expect(loginCookie).toContain('HttpOnly');
    expect(loginCookie).toContain('SameSite=Lax');
    expect(loginCookie).toContain('Path=/');
    expect(loginCookie).not.toContain('Secure');

    // Within the 1/min touch throttle: no slide, hence no cookie re-issue.
    clock.advance(30 * 1000);
    const throttled = await me(app, pair);
    expect(throttled.json().authenticated).toBe(true);
    expect(throttled.headers['set-cookie']).toBeUndefined();

    // After the throttle: the slide re-issues the same token with a fresh Max-Age.
    clock.advance(30 * 60 * 1000); // +30m30s
    const renewed = await me(app, pair);
    expect(renewed.json().authenticated).toBe(true);
    const renewedCookie = String(renewed.headers['set-cookie']);
    expect(renewedCookie).toContain(`${SESSION_COOKIE}=${token}`);
    expect(renewedCookie).toContain('HttpOnly');
    expect(renewedCookie).toContain('SameSite=Lax');
    expect(renewedCookie).toContain('Path=/');
    // Idle slid to +1h30m30s, absolute is +2h: remaining effective lifetime = 1 h.
    expect(maxAgeOf(renewed)).toBe(3600);

    const row = runtime.db.db
      .prepare('SELECT idle_expires_at, absolute_expires_at FROM auth_sessions')
      .get() as { idle_expires_at: string; absolute_expires_at: string };
    expect(row.idle_expires_at).toBe('2028-04-15T11:30:30.000Z');
    expect(row.absolute_expires_at).toBe('2028-04-15T12:00:00.000Z');
  });

  it('keeps the Secure attribute on HTTPS origins and bounds the default Max-Age', () => {
    const base = {
      ASTREE_AUTH_PROVIDERS: 'ldap',
      ASTREE_LDAP_URL: 'ldaps://ldap.example.test/dc=example,dc=test?uid',
    };
    const secure = loadConfig({ ...base, ASTREE_PUBLIC_URL: 'https://astree.example.test' });
    expect(secure.secureCookies).toBe(true);
    const secureHeader = sessionCookieHeader('fictive-token', secure, 60_000);
    expect(secureHeader).toContain('Secure');
    expect(secureHeader).toContain('HttpOnly');
    expect(secureHeader).toContain('SameSite=Lax');
    expect(secureHeader).toContain('Max-Age=60');

    const plain = loadConfig(base);
    expect(plain.secureCookies).toBe(false);
    expect(sessionCookieHeader('fictive-token', plain, 60_000)).not.toContain('Secure');
    // Without an explicit lifetime, Max-Age defaults to min(idle, absolute).
    const expected = Math.min(plain.auth.sessionIdleMs, plain.auth.sessionAbsoluteMs) / 1000;
    expect(sessionCookieHeader('fictive-token', plain)).toContain(`Max-Age=${expected}`);
  });

  it('parses ASTREE_SESSION_ABSOLUTE_MS with a 12 h default and rejects invalid values', () => {
    const base = {
      ASTREE_AUTH_PROVIDERS: 'ldap',
      ASTREE_LDAP_URL: 'ldaps://ldap.example.test/dc=example,dc=test?uid',
    };
    expect(loadConfig(base).auth.sessionAbsoluteMs).toBe(43_200_000);
    expect(loadConfig(base).auth.sessionIdleMs).toBe(28_800_000);
    expect(
      loadConfig({ ...base, ASTREE_SESSION_ABSOLUTE_MS: '60000' }).auth.sessionAbsoluteMs,
    ).toBe(60_000);
    for (const invalid of ['0', '-1', 'abc', '1.5']) {
      expect(() => loadConfig({ ...base, ASTREE_SESSION_ABSOLUTE_MS: invalid })).toThrow(
        /ASTREE_SESSION_ABSOLUTE_MS must be a positive integer/,
      );
    }
  });

  it('destroyUserSessions revokes every session of the user and leaves other users untouched', async () => {
    const context = track(await createWiredContext(ABSOLUTE_ENV));
    const { app, runtime, service } = context;

    const first = cookiePair(await login(app, 'jdoe', LDAP_PASSWORD));
    const second = cookiePair(await login(app, 'jdoe', LDAP_PASSWORD));
    const other = cookiePair(await login(app, 'kdoe', SECOND_PASSWORD));
    const userId = (await me(app, first)).json().user.id as string;

    const deps: MutationDeps = { db: runtime.db, clock: runtime.clock };
    expect(destroyUserSessions(deps, userId)).toBe(2);

    expect(service.resolveSessionIdentity(cookieToken(first))).toBeNull();
    expect(service.resolveSessionIdentity(cookieToken(second))).toBeNull();
    expect(service.resolveSessionIdentity(cookieToken(other))).not.toBeNull();
    expect((await me(app, first)).json().authenticated).toBe(false);
    expect((await me(app, second)).json().authenticated).toBe(false);
    expect((await me(app, other)).json().authenticated).toBe(true);
  });

  it('migration 005 backfills absolute_expires_at = created_at + 12 h for existing sessions', () => {
    const dir = mkdtempSync(join(tmpdir(), 'astree-abs-migration-'));
    track({
      close: async () => {
        rmSync(dir, { recursive: true, force: true });
      },
    });
    const path = join(dir, 'v4.sqlite');
    const database = new Database(path);
    database.pragma('foreign_keys = ON');
    for (const file of [
      '001_initial.sql',
      '002_mcp_payload.sql',
      '003_auth.sql',
      '004_instance_proposals.sql',
    ]) {
      database.exec(
        readFileSync(join(process.cwd(), 'src/server/db/migrations', file), 'utf8'),
      );
    }
    database.pragma('user_version = 4');
    const created = '2028-04-15T10:00:00.000Z';
    database
      .prepare(
        'INSERT INTO users (id, subject, display_name, provider, created_at, updated_at) VALUES (?,?,?,?,?,?)',
      )
      .run('user_v4', 'ldap:uid=old,dc=example,dc=test', 'Old User (fictive)', 'ldap', created, created);
    const insertSession = database.prepare(
      'INSERT INTO auth_sessions (id_hash, user_id, created_at, last_seen_at, idle_expires_at, user_agent) VALUES (?,?,?,?,?,?)',
    );
    insertSession.run(
      hashSessionToken('fictive-token-valid'),
      'user_v4',
      created,
      created,
      '2028-04-15T18:00:00.000Z',
      '',
    );
    insertSession.run(
      hashSessionToken('fictive-token-stale'),
      'user_v4',
      '2028-04-14T20:00:00.000Z',
      '2028-04-14T20:00:00.000Z',
      '2028-04-15T04:00:00.000Z',
      '',
    );
    database.close();

    const handle = openDatabase(path); // applies migration 005
    track({
      close: async () => {
        handle.close();
      },
    });
    expect(handle.schemaVersion).toBe(6);
    expect(CURRENT_SCHEMA_VERSION).toBe(6);

    const rows = handle.db
      .prepare('SELECT id_hash, absolute_expires_at FROM auth_sessions ORDER BY created_at')
      .all() as Array<{ id_hash: string; absolute_expires_at: string }>;
    expect(rows).toHaveLength(2);
    // Deterministic backfill: created_at + 12 h.
    expect(rows[0]?.absolute_expires_at).toBe('2028-04-15T08:00:00.000Z'); // 2028-04-14T20:00 + 12 h
    expect(rows[1]?.absolute_expires_at).toBe('2028-04-15T22:00:00.000Z'); // 2028-04-15T10:00 + 12 h
    const columns = handle.db.pragma('table_info(auth_sessions)') as Array<{
      name: string;
      notnull: number;
    }>;
    expect(columns.find((column) => column.name === 'absolute_expires_at')?.notnull).toBe(1);
    expect(handle.db.pragma('foreign_key_check')).toEqual([]);

    // Resolution after migration: the stale session (backfilled absolute expiry
    // in the past) is refused and deleted; the valid one still resolves.
    const deps: MutationDeps = { db: handle, clock: mutableClock('2028-04-15T12:00:00.000Z') };
    expect(resolveSessionRow(deps, 'fictive-token-stale', 8 * 60 * 60 * 1000)).toBeNull();
    expect(resolveSessionRow(deps, 'fictive-token-valid', 8 * 60 * 60 * 1000)).not.toBeNull();
    const remaining = handle.db
      .prepare('SELECT COUNT(*) AS count FROM auth_sessions')
      .get() as { count: number };
    expect(remaining.count).toBe(1);
  });
});
