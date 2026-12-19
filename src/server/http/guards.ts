import type { FastifyInstance } from 'fastify';
import type { Config } from '../config';
import { privateContext } from '../context';
import { AppError } from './errors';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** Host, Origin and anti-CSRF boundary for browser-reachable routes. */
export function registerGuards(app: FastifyInstance, config: Config): void {
  // Fastify's default JSON parser rejects an empty DELETE body before route
  // handlers can enforce If-Match. Treat an empty JSON body as {}, while still
  // rejecting malformed JSON as an RFC 9457 problem response.
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_request, value, done) => {
    const text = typeof value === 'string' ? value : value.toString('utf8');
    if (text.length === 0) {
      done(null, {});
      return;
    }
    try {
      done(null, JSON.parse(text) as unknown);
    } catch {
      done(new AppError(400, 'invalid_json', 'Invalid JSON body'));
    }
  });

  app.addHook('onRequest', async (request) => {
    if (privateContext.getStore()) return;
    const host = request.headers.host;
    if (!host || !config.allowedHosts.includes(host)) {
      throw new AppError(403, 'host_not_allowed', 'Host not allowed');
    }
    const path = request.url.split('?')[0] ?? '';
    const authorization = request.headers.authorization ?? '';
    const isBearer = /^Bearer\s+\S+/i.test(authorization);
    const origin = request.headers.origin;
    const secFetchSite = request.headers['sec-fetch-site'];
    const isPageNavigation =
      request.method === 'GET' &&
      request.headers['sec-fetch-mode'] === 'navigate' &&
      request.headers['sec-fetch-dest'] === 'document' &&
      !path.startsWith('/api') &&
      !path.startsWith('/exports') &&
      !path.startsWith('/internal');

    if (secFetchSite === 'cross-site' && !isPageNavigation) {
      throw new AppError(403, 'cross_site_forbidden', 'Cross-site request forbidden');
    }
    if (typeof origin === 'string' && origin !== 'null' && !config.allowedOrigins.includes(origin)) {
      throw new AppError(403, 'origin_not_allowed', 'Origin not allowed');
    }
    if (isBearer || privateContext.getStore()) return;

    const isApiMutation = path.startsWith('/api') && MUTATING_METHODS.has(request.method);
    const isUiMutation = path.startsWith('/internal/ui') && MUTATING_METHODS.has(request.method);
    if (isApiMutation || isUiMutation) {
      if (typeof origin !== 'string' || origin === '' || origin === 'null') {
        throw new AppError(403, 'origin_required', 'Origin required for mutations');
      }
      if (!config.allowedOrigins.includes(origin)) {
        throw new AppError(403, 'origin_not_allowed', 'Origin not allowed');
      }
      if (request.headers['x-astree-request'] !== '1') {
        throw new AppError(403, 'request_header_required', 'Missing X-Astree-Request header');
      }
      if (request.method !== 'DELETE') {
        const contentType = request.headers['content-type'] ?? '';
        if (!contentType.startsWith('application/json') && !contentType.startsWith('multipart/form-data')) {
          throw new AppError(415, 'unsupported_media_type', 'Unsupported content type');
        }
      }
    }
  });
}
