import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { createAuthService, type AuthService } from '../auth/service';
import {
  clearOidcStateCookieHeader,
  clearSessionCookieHeader,
  OIDC_STATE_COOKIE,
  oidcStateCookieHeader,
  parseCookies,
  SESSION_COOKIE,
  sessionCookieHeader,
} from '../auth/cookies';
import { hashSessionToken, OIDC_TRANSACTION_TTL_MS } from '../auth/sessions';
import type { IdentityContext } from '../context';
import { AppError } from '../http/errors';
import type { Runtime } from '../runtime';
import { body, query } from './helpers';

/**
 * Browser authentication routes (SPEC §4.2 mode équipe, §25 guards).
 *
 * Wiring notes for the main agent live in `src/server/auth/INTEGRATION.md`.
 * In short: `app.ts` must resolve the session cookie through
 * `resolveRequestIdentity` and treat `AUTH_PUBLIC_PATHS` as public, and the
 * placeholder handlers for `/api/auth/config`, `/api/auth/me` and
 * `/api/auth/logout` in `routes/system.ts` must be removed before calling
 * `registerAuthRoutes` (this function refuses to shadow existing routes).
 *
 * The Origin / Host / X-Astree-Request guards apply unchanged to every route
 * here: `/api/auth/*` mutations are `/api` mutations, and the OIDC endpoints
 * are top-level GET page navigations outside `/api`, which is exactly the
 * case the existing guards already allow.
 */

/** Additional paths `app.ts` must treat as public when auth is enabled. */
export const AUTH_PUBLIC_PATHS = [
  '/api/auth/login',
  '/api/auth/logout',
  '/auth/oidc/start',
  '/auth/oidc/callback',
] as const;

const AUTH_ROUTE_PATHS = [
  { method: 'GET', url: '/api/auth/config' },
  { method: 'GET', url: '/api/auth/me' },
  { method: 'POST', url: '/api/auth/login' },
  { method: 'POST', url: '/api/auth/logout' },
  { method: 'GET', url: '/auth/oidc/start' },
  { method: 'GET', url: '/auth/oidc/callback' },
] as const;

const LoginBodySchema = z
  .object({
    provider: z.enum(['ldap', 'oidc']),
    username: z.string().trim().min(1).max(256),
    password: z.string().min(1).max(1024),
  })
  .strict();

/**
 * Unlike every other input, unknown parameters are ignored here and not
 * refused: RFC 6749 §4.1.2 requires it, and common providers add their own
 * (`session_state` for Keycloak, `scope`, `authuser` and `prompt` for Google).
 * Only the declared values are read.
 */
const OidcCallbackQuerySchema = z
  .object({
    code: z.string().min(1).max(4096).optional(),
    state: z.string().min(1).max(4096).optional(),
    error: z.string().max(200).optional(),
    error_description: z.string().max(2000).optional(),
    iss: z.string().max(500).optional(),
  });

const EmptyBodySchema = z.object({}).strict();

function userAgent(request: FastifyRequest): string {
  return String(request.headers['user-agent'] ?? '').slice(0, 255);
}

/**
 * Session-cookie resolution for the `app.ts` identity hook. Returns null when
 * no valid session cookie is present; the hook then falls back to its public
 * path / 401 logic. Never throws on invalid or expired tokens.
 */
export function resolveRequestIdentity(
  service: AuthService,
  request: FastifyRequest,
): IdentityContext | null {
  return service.sessionIdentityFromRequest(request);
}

export function registerAuthRoutes(
  app: FastifyInstance,
  runtime: Runtime,
  service: AuthService = createAuthService(runtime),
): AuthService {
  for (const route of AUTH_ROUTE_PATHS) {
    if (app.hasRoute({ method: route.method, url: route.url })) {
      throw new Error(
        `Auth route ${route.method} ${route.url} is already registered. ` +
          'registerAuthRoutes must be called exactly once per app; if this is a legacy ' +
          'placeholder from registerSystemRoutes in src/server/routes/system.ts, remove it ' +
          'first (see src/server/auth/INTEGRATION.md).',
      );
    }
  }

  // Cookie/server lifetime consistency: when identity resolution slid the
  // idle expiry during this request, re-issue the session cookie with a
  // Max-Age bounded by the remaining effective lifetime (min of idle and
  // absolute expiry). Routes that set their own Set-Cookie (login, logout,
  // OIDC callback) are left untouched. Security attributes are unchanged.
  app.addHook('onSend', async (request, reply, payload) => {
    const renewal = service.consumeRenewedSession(request);
    if (renewal && !reply.hasHeader('set-cookie')) {
      reply.header(
        'set-cookie',
        sessionCookieHeader(renewal.token, runtime.config, renewal.maxAgeMs),
      );
    }
    return payload;
  });

  app.get('/api/auth/config', async () => service.publicConfig());

  app.get('/api/auth/me', async (request) => service.me(request.authIdentity));

  app.post(
    '/api/auth/login',
    { config: { rateLimit: { max: 10, timeWindow: 60_000 } } },
    async (request, reply) => {
      const input = body(LoginBodySchema, request);
      if (input.provider === 'oidc') {
        throw new AppError(422, 'oidc_use_redirect', 'OIDC login uses GET /auth/oidc/start');
      }
      const result = await service.loginWithPassword(
        input.provider,
        input.username,
        input.password,
        userAgent(request),
      );
      reply.header(
        'set-cookie',
        sessionCookieHeader(result.token, runtime.config, result.cookieMaxAgeMs),
      );
      return reply.send({ user: result.user, identity: result.identity });
    },
  );

  app.post('/api/auth/logout', async (request, reply) => {
    body(EmptyBodySchema, request);
    const token = parseCookies(request.headers.cookie)[SESSION_COOKIE];
    service.logout(token);
    reply.header('set-cookie', clearSessionCookieHeader(runtime.config));
    return reply.send({ ok: true });
  });

  app.get('/auth/oidc/start', async (request, reply) => {
    try {
      const { authorizationUrl, stateHash } = await service.beginOidcLogin();
      reply.header(
        'set-cookie',
        oidcStateCookieHeader(stateHash, runtime.config, OIDC_TRANSACTION_TTL_MS),
      );
      return reply.redirect(authorizationUrl, 302);
    } catch (error) {
      if (error instanceof AppError) throw error;
      // This is a page navigation: show the login page, not a JSON error.
      request.log.error({ err: error }, 'OIDC provider is unreachable');
      return reply.redirect('/login?error=oidc_failed', 303);
    }
  });

  app.get('/auth/oidc/callback', async (request, reply) => {
    const fail = () => {
      reply.header('set-cookie', clearOidcStateCookieHeader(runtime.config));
      return reply.redirect('/login?error=oidc_failed', 303);
    };
    try {
      const value = query(OidcCallbackQuerySchema, request);
      if (value.error) return fail();
      const expected = parseCookies(request.headers.cookie)[OIDC_STATE_COOKIE];
      if (!expected || !value.state || hashSessionToken(value.state) !== expected) return fail();
      // Rebuilt from the configured canonical origin, never from Host.
      const callbackUrl = new URL(
        request.originalUrl ?? request.url,
        runtime.config.canonicalOrigin,
      );
      const result = await service.completeOidcLogin(callbackUrl, userAgent(request));
      reply.header('set-cookie', [
        sessionCookieHeader(result.token, runtime.config, result.cookieMaxAgeMs),
        clearOidcStateCookieHeader(runtime.config),
      ]);
      return reply.redirect('/', 303);
    } catch (error) {
      request.log.error({ err: error }, 'OIDC callback failed');
      return fail();
    }
  });

  return service;
}

export { clearSessionCookieHeader, parseCookies, SESSION_COOKIE, sessionCookieHeader };
