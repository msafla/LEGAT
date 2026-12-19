import { existsSync } from 'node:fs';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { MAX_UPLOAD_BYTES } from '../shared/limits';
import type { Clock } from './clock';
import { systemClock } from './clock';
import type { Config } from './config';
import { localIdentity } from './core/authz';
import { resolveApiKey } from './core/api-keys';
import { privateContext, requestContext, type IdentityContext } from './context';
import { createRuntime, type Runtime } from './runtime';
import { AppError, registerErrorHandler } from './http/errors';
import { registerGuards } from './http/guards';
import { registerSecurityHeaders } from './http/headers';
import { registerApiVersioning, rewriteVersionedUrl } from './http/versioning';
import { registerCoreRoutes } from './routes/core';
import { registerRecordRoutes } from './routes/records';
import { registerBreachRoutes } from './routes/breaches';
import { registerObligationRoutes } from './routes/obligations';
import { registerExportRoutes } from './routes/exports';
import { registerImportRoutes } from './routes/imports';
import { registerSystemRoutes } from './routes/system';
import { registerMcpRoutes } from './routes/mcp';
import { registerBackupRoutes } from './routes/backups';
import { registerOrganisationTransferRoutes } from './routes/organisation-transfer';
import { createAuthService, type AuthService } from './auth/service';
import { AUTH_PUBLIC_PATHS, registerAuthRoutes, resolveRequestIdentity } from './routes/auth';
import { registerMemberRoutes } from './routes/members';
import { registerAccountRoutes } from './routes/accounts';

export type AppDeps = {
  config: Config;
  clock?: Clock;
  runtime?: Runtime;
  /** Injectable for provider-free integration tests; production uses config. */
  authService?: AuthService;
};

const ANONYMOUS: IdentityContext = {
  kind: 'session',
  actor: 'anonymous',
  role: 'reader',
  orgIds: ['__anonymous__'],
  scopes: [],
};

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const runtime = deps.runtime ?? createRuntime(deps.config, deps.clock ?? systemClock());
  const ownsRuntime = !deps.runtime;
  const authService = deps.authService ?? createAuthService(runtime);
  const app = Fastify({
    logger: false,
    trustProxy: deps.config.trustProxy,
    bodyLimit: deps.config.bodyLimitBytes,
    rewriteUrl: (request) => rewriteVersionedUrl(request.url ?? '/'),
  });
  app.decorateRequest('authIdentity', undefined as unknown as IdentityContext);
  registerApiVersioning(app);
  registerSecurityHeaders(app, deps.config);
  registerGuards(app, deps.config);
  registerErrorHandler(app);

  // Expose the injectable clock to the web client. Unlike the transport Date
  // header, this value is frozen in demo mode and follows the injected clock
  // in tests; the client turns it into an offset so normal countdowns tick.
  app.addHook('onSend', async (_request, reply, payload) => {
    reply.header('X-Astree-Server-Time', runtime.clock.nowUtc());
    reply.header('X-Astree-Clock-Frozen', runtime.clock.frozen ? '1' : '0');
    return payload;
  });

  app.addHook('onRequest', async (request) => {
    if (!runtime.maintenance) return;
    const path = request.url.split('?')[0];
    if (path === '/health' || path === '/api/v1/health') return;
    throw new AppError(503, 'maintenance', 'Maintenance in progress');
  });

  app.addHook('onRequest', (request, _reply, done) => {
    const privateValue = privateContext.getStore();
    if (privateValue) {
      request.authIdentity = privateValue.identity;
      done();
      return;
    }
    const path = request.url.split('?')[0] ?? '';
    const publicPath = path === '/health' ||
      path === '/api/openapi.json' ||
      path === '/api/auth/config' ||
      path === '/api/auth/me' ||
      (AUTH_PUBLIC_PATHS as readonly string[]).includes(path);
    const authorization = request.headers.authorization;
    try {
      let identity: IdentityContext;
      if (authorization) {
        const match = /^Bearer\s+(\S+)$/i.exec(authorization);
        const token = match?.[1];
        if (!token) {
          done(new AppError(401, 'invalid_authorization', 'Invalid Authorization header'));
          return;
        }
        identity = resolveApiKey(runtime, token);
      } else if (deps.config.auth.mode === 'none') {
        identity = localIdentity();
      } else {
        const sessionIdentity = resolveRequestIdentity(authService, request);
        if (sessionIdentity) identity = sessionIdentity;
        else if (publicPath) identity = ANONYMOUS;
        else {
          done(new AppError(401, 'authentication_required', 'Authentication required'));
          return;
        }
      }
      request.authIdentity = identity;
      const source = identity.kind === 'api_key'
        ? 'api'
        : request.headers['x-astree-request'] === '1'
          ? 'ui'
          : 'api';
      requestContext.run({ source, identity }, done);
    } catch (error) {
      done(error instanceof Error ? error : new Error(String(error)));
    }
  });

  await app.register(rateLimit, {
    global: true,
    max: deps.config.rateLimitMaxRequests,
    timeWindow: deps.config.rateLimitWindowMs,
    keyGenerator: (request) => request.authIdentity?.apiKeyId ?? request.ip,
    allowList: (request) => request.url.startsWith('/health'),
  });
  await app.register(multipart, {
    limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 10, fieldSize: 16 * 1024 },
  });

  registerSystemRoutes(app, runtime);
  registerAuthRoutes(app, runtime, authService);
  registerAccountRoutes(app, runtime);
  registerMemberRoutes(app, runtime);
  registerBackupRoutes(app, runtime);
  registerCoreRoutes(app, runtime);
  registerRecordRoutes(app, runtime, 'controller');
  registerRecordRoutes(app, runtime, 'processor');
  registerBreachRoutes(app, runtime);
  registerObligationRoutes(app, runtime);
  registerExportRoutes(app, runtime);
  registerImportRoutes(app, runtime);
  registerOrganisationTransferRoutes(app, runtime);
  registerMcpRoutes(app, runtime);

  if (existsSync(deps.config.webDistDir)) {
    await app.register(fastifyStatic, { root: deps.config.webDistDir, wildcard: false });
    const index = async (_request: FastifyRequest, reply: FastifyReply) => reply.sendFile('index.html');
    // fastifyStatic already exposes '/' when wildcard is false.
    for (const path of [
      '/dashboard',
      '/organisation',
      '/parties',
      '/controller-records',
      '/processor-records',
      '/breaches',
      '/obligations',
      '/definitions',
      '/settings',
      '/accounts',
      '/keys',
      '/backups',
      '/proposals',
      '/retention',
      '/search',
      '/login',
    ]) {
      app.get(path, index);
    }
  }

  if (ownsRuntime) app.addHook('onClose', async () => runtime.close());
  return app;
}
