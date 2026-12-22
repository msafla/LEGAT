import type { Config } from '../config';

/** Session cookie helpers. The token is base64url, so no encoding is needed. */

export const SESSION_COOKIE = 'astree_session';

export function parseCookies(header: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!header) return cookies;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index <= 0) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (key) cookies[key] = value;
  }
  return cookies;
}

function cookieBase(config: Config): string[] {
  const parts = ['Path=/', 'HttpOnly', 'SameSite=Lax'];
  if (config.secureCookies) parts.push('Secure');
  return parts;
}

/**
 * Session cookie with Max-Age bounded by the remaining server-side lifetime.
 * `maxAgeMs` is the remaining effective lifetime (min of idle and absolute
 * expiry) in milliseconds; it defaults to the full configured lifetime at
 * login, `min(sessionIdleMs, sessionAbsoluteMs)`. Security attributes are
 * never weakened: HttpOnly, SameSite=Lax, Path=/, Secure when HTTPS.
 */
export function sessionCookieHeader(token: string, config: Config, maxAgeMs?: number): string {
  const lifetimeMs =
    maxAgeMs ?? Math.min(config.auth.sessionIdleMs, config.auth.sessionAbsoluteMs);
  const maxAge = Math.max(1, Math.floor(lifetimeMs / 1000));
  return [`${SESSION_COOKIE}=${token}`, ...cookieBase(config), `Max-Age=${maxAge}`].join('; ');
}

/**
 * Binds an OIDC login to the browser that started it. Without it, a callback
 * URL prepared by someone else would sign this browser in to their account
 * (login CSRF). Lax is required: the IdP returns through a cross-site
 * top-level navigation.
 */
export const OIDC_STATE_COOKIE = 'astree_oidc_state';

function oidcCookie(config: Config, value: string, maxAgeSeconds: number): string {
  const parts = [`${OIDC_STATE_COOKIE}=${value}`, 'Path=/auth/oidc', 'HttpOnly', 'SameSite=Lax'];
  if (config.secureCookies) parts.push('Secure');
  return [...parts, `Max-Age=${maxAgeSeconds}`].join('; ');
}

/** The cookie holds only the SHA-256 hash of the state. */
export function oidcStateCookieHeader(stateHash: string, config: Config, ttlMs: number): string {
  return oidcCookie(config, stateHash, Math.floor(ttlMs / 1000));
}

export function clearOidcStateCookieHeader(config: Config): string {
  return oidcCookie(config, '', 0);
}

export function clearSessionCookieHeader(config: Config): string {
  return [`${SESSION_COOKIE}=`, ...cookieBase(config), 'Max-Age=0'].join('; ');
}
