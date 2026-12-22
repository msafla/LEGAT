import { createHash, randomBytes } from 'node:crypto';
import type BetterSqlite3 from 'better-sqlite3';
import type { MutationDeps } from '../db/database';
import type { StoredOidcTransaction } from './providers';

/**
 * Opaque session tokens and OIDC login transactions.
 *
 * Only SHA-256 hashes of tokens/states are stored; the raw values are returned
 * once to the caller (cookie or redirect) and never persisted. Sessions expire
 * at min(idle expiry, absolute expiry): the sliding idle expiry
 * (`sessionIdleMs`, touched at most once per minute) renews the lease on
 * activity, but never past `absolute_expires_at` (`sessionAbsoluteMs` after
 * creation). OIDC transactions are single-use and expire after ten minutes.
 *
 * The DDL below is an idempotent safety net matching migration 003 (as extended
 * by 005); numbered migrations in src/server/db/migrations own the schema.
 */

export const SESSION_TOKEN_BYTES = 32;
export const OIDC_TRANSACTION_TTL_MS = 10 * 60 * 1000;
const TOUCH_THROTTLE_MS = 60 * 1000;

export function ensureAuthSchema(db: BetterSqlite3.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS auth_sessions (
      id_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      idle_expires_at TEXT NOT NULL,
      absolute_expires_at TEXT NOT NULL,
      user_agent TEXT NOT NULL DEFAULT '',
      revision INTEGER NOT NULL DEFAULT 1
    ) STRICT;
    CREATE INDEX IF NOT EXISTS idx_auth_sessions_user ON auth_sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_auth_sessions_expiry ON auth_sessions(idle_expires_at);
    CREATE INDEX IF NOT EXISTS idx_auth_sessions_absolute_expiry ON auth_sessions(absolute_expires_at);
    CREATE TABLE IF NOT EXISTS auth_oidc_transactions (
      state_hash TEXT PRIMARY KEY,
      nonce TEXT NOT NULL,
      code_verifier TEXT NOT NULL,
      redirect_uri TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS idx_auth_oidc_expiry ON auth_oidc_transactions(expires_at);
  `);
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** 256-bit opaque token, base64url encoded (safe in cookies and URLs). */
export function generateSessionToken(): string {
  return randomBytes(SESSION_TOKEN_BYTES).toString('base64url');
}

export function hashSessionToken(token: string): string {
  return sha256Hex(token);
}

export type SessionRow = {
  id_hash: string;
  user_id: string;
  created_at: string;
  last_seen_at: string;
  idle_expires_at: string;
  absolute_expires_at: string;
  user_agent: string;
};

export type ResolvedSession = {
  row: SessionRow;
  /** True when this resolution slid the idle expiry (touch throttle elapsed). */
  renewed: boolean;
  /** Effective expiry: min(idle_expires_at, absolute_expires_at), ISO 8601 UTC. */
  expiresAt: string;
};

export function createSession(
  deps: MutationDeps,
  userId: string,
  idleMs: number,
  absoluteMs: number,
  userAgent = '',
): { token: string; row: SessionRow } {
  const token = generateSessionToken();
  const nowIso = deps.clock.nowUtc();
  const now = Date.parse(nowIso);
  // Sessions abandoned without a logout are never presented again: drop them here.
  deps.db.db
    .prepare('DELETE FROM auth_sessions WHERE idle_expires_at <= ? OR absolute_expires_at <= ?')
    .run(nowIso, nowIso);
  const row: SessionRow = {
    id_hash: hashSessionToken(token),
    user_id: userId,
    created_at: nowIso,
    last_seen_at: nowIso,
    idle_expires_at: new Date(now + idleMs).toISOString(),
    absolute_expires_at: new Date(now + absoluteMs).toISOString(),
    user_agent: userAgent.slice(0, 255),
  };
  deps.db.db
    .prepare(
      `INSERT INTO auth_sessions
         (id_hash, user_id, created_at, last_seen_at, idle_expires_at, absolute_expires_at, user_agent)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      row.id_hash,
      row.user_id,
      row.created_at,
      row.last_seen_at,
      row.idle_expires_at,
      row.absolute_expires_at,
      row.user_agent,
    );
  return { token, row };
}

/**
 * Resolves a session token, enforcing expiry at min(idle expiry, absolute
 * expiry) and sliding the idle lease on activity (throttled). The absolute
 * expiry is a hard cap: an active session still dies at absolute_expires_at.
 * Expired sessions are deleted. Returns null when the token is unknown or
 * expired.
 */
export function resolveSessionRow(
  deps: MutationDeps,
  token: string | undefined,
  idleMs: number,
): ResolvedSession | null {
  if (!token) return null;
  const hash = hashSessionToken(token);
  const row = deps.db.db.prepare('SELECT * FROM auth_sessions WHERE id_hash = ?').get(hash) as
    | SessionRow
    | undefined;
  if (!row) return null;
  const nowIso = deps.clock.nowUtc();
  const now = Date.parse(nowIso);
  const effectiveExpiry = Math.min(
    Date.parse(row.idle_expires_at),
    Date.parse(row.absolute_expires_at),
  );
  if (now >= effectiveExpiry) {
    deps.db.db.prepare('DELETE FROM auth_sessions WHERE id_hash = ?').run(hash);
    return null;
  }
  let renewed = false;
  if (now - Date.parse(row.last_seen_at) >= TOUCH_THROTTLE_MS) {
    const idleExpiresAt = new Date(now + idleMs).toISOString();
    deps.db.db
      .prepare('UPDATE auth_sessions SET last_seen_at = ?, idle_expires_at = ? WHERE id_hash = ?')
      .run(nowIso, idleExpiresAt, hash);
    row.last_seen_at = nowIso;
    row.idle_expires_at = idleExpiresAt;
    renewed = true;
  }
  const expiresAt = new Date(
    Math.min(Date.parse(row.idle_expires_at), Date.parse(row.absolute_expires_at)),
  ).toISOString();
  return { row, renewed, expiresAt };
}

export function destroySession(deps: MutationDeps, token: string | undefined): boolean {
  if (!token) return false;
  const result = deps.db.db
    .prepare('DELETE FROM auth_sessions WHERE id_hash = ?')
    .run(hashSessionToken(token));
  return result.changes > 0;
}

export function destroyUserSessions(deps: MutationDeps, userId: string): number {
  const result = deps.db.db.prepare('DELETE FROM auth_sessions WHERE user_id = ?').run(userId);
  return result.changes;
}

export function createOidcTransaction(
  deps: MutationDeps,
  state: string,
  transaction: StoredOidcTransaction,
  ttlMs: number = OIDC_TRANSACTION_TTL_MS,
): void {
  const nowIso = deps.clock.nowUtc();
  const now = Date.parse(nowIso);
  deps.db.db.prepare('DELETE FROM auth_oidc_transactions WHERE expires_at <= ?').run(nowIso);
  deps.db.db
    .prepare(
      `INSERT INTO auth_oidc_transactions (state_hash, nonce, code_verifier, redirect_uri, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(
      sha256Hex(state),
      transaction.nonce,
      transaction.codeVerifier,
      transaction.redirectUri,
      nowIso,
      new Date(now + ttlMs).toISOString(),
    );
}

/**
 * Atomically consumes an OIDC transaction: a state can be exchanged exactly
 * once and only before its expiry, which blocks replay and brute force.
 */
export function consumeOidcTransaction(
  deps: MutationDeps,
  state: string,
): StoredOidcTransaction | null {
  const row = deps.db.db
    .prepare(
      `DELETE FROM auth_oidc_transactions
       WHERE state_hash = ? AND expires_at > ?
       RETURNING nonce, code_verifier, redirect_uri`,
    )
    .get(sha256Hex(state), deps.clock.nowUtc()) as
    | { nonce: string; code_verifier: string; redirect_uri: string }
    | undefined;
  if (!row) return null;
  return { nonce: row.nonce, codeVerifier: row.code_verifier, redirectUri: row.redirect_uri };
}
