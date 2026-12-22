import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ZodError, ZodType } from 'zod';
import type { Lang } from '../../shared/core';

export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly fields: Record<string, string[]>;

  constructor(statusCode: number, code: string, message: string, fields: Record<string, string[]> = {}) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.fields = fields;
  }
}

export function requestLang(request: FastifyRequest): Lang {
  return /^en\b/i.test(String(request.headers['accept-language'] ?? '')) ? 'en' : 'fr';
}

export function zodFields(error: ZodError): Record<string, string[]> {
  const fields: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.map(String).join('.') : '_';
    const messages = fields[key] ?? [];
    messages.push(issue.message);
    fields[key] = messages;
  }
  return fields;
}

export function parseInput<T>(schema: ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new AppError(422, 'validation_error', 'Invalid input', zodFields(result.error));
  }
  return result.data;
}

const MESSAGES: Record<string, { fr: string; en: string }> = {
  validation_error: { fr: 'Entrée invalide', en: 'Invalid input' },
  not_found: { fr: 'Ressource introuvable', en: 'Resource not found' },
  organisation_not_found: { fr: 'Organisation introuvable', en: 'Organisation not found' },
  organisation_forbidden: { fr: 'Accès refusé pour cette organisation', en: 'Access denied for this organisation' },
  host_not_allowed: { fr: 'Hôte non autorisé', en: 'Host not allowed' },
  origin_not_allowed: { fr: 'Origine non autorisée', en: 'Origin not allowed' },
  origin_required: { fr: 'Origine requise pour cette mutation', en: 'Origin required for this mutation' },
  request_header_required: { fr: 'En-tête X-Astree-Request: 1 requis', en: 'X-Astree-Request: 1 header required' },
  cross_site_forbidden: { fr: 'Requête intersite refusée', en: 'Cross-site request forbidden' },
  authentication_required: { fr: 'Authentification requise', en: 'Authentication required' },
  invalid_api_key: { fr: 'Clé API invalide, expirée ou révoquée', en: 'Invalid, expired or revoked API key' },
  insufficient_scope: { fr: 'Portée insuffisante', en: 'Insufficient scope' },
  insufficient_role: { fr: 'Rôle insuffisant', en: 'Insufficient role' },
  precondition_required: { fr: 'En-tête If-Match requis', en: 'If-Match header required' },
  precondition_failed: { fr: 'La révision ne correspond plus', en: 'The revision does not match' },
  idempotency_conflict: { fr: 'Clé d idempotence déjà utilisée pour une autre opération', en: 'Idempotency key already used for another operation' },
  validation_failed: { fr: 'Les champs obligatoires ne sont pas remplis', en: 'Required fields are missing' },
  retention_locked: { fr: 'Suppression interdite avant la fin de conservation', en: 'Deletion is forbidden before retention expiry' },
  proposal_stale: { fr: 'La proposition est périmée', en: 'The proposal is stale' },
  maintenance: { fr: 'Maintenance en cours', en: 'Maintenance in progress' },
  internal_error: { fr: 'Erreur interne inattendue', en: 'Unexpected internal error' },
};

export function localizedMessage(code: string, fallback: string, lang: Lang): string {
  return MESSAGES[code]?.[lang] ?? fallback;
}

function sendProblem(
  request: FastifyRequest,
  reply: FastifyReply,
  statusCode: number,
  code: string,
  message: string,
  fields?: Record<string, string[]>,
) {
  const lang = requestLang(request);
  return reply.status(statusCode).type('application/problem+json').send({
    type: 'about:blank',
    title: localizedMessage(code, message, lang),
    status: statusCode,
    detail: localizedMessage(code, message, lang),
    instance: request.url,
    code,
    ...(fields && Object.keys(fields).length > 0 ? { fields } : {}),
  });
}

export function jsonError(reply: FastifyReply, statusCode: number, code: string, message: string) {
  return reply.status(statusCode).type('application/problem+json').send({
    type: 'about:blank',
    title: message,
    status: statusCode,
    detail: message,
    code,
  });
}

export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError) {
      return sendProblem(request, reply, error.statusCode, error.code, error.message, error.fields);
    }
    const fastifyError = error as { statusCode?: number; code?: string; message?: string };
    const status = fastifyError.statusCode ?? 500;
    if (status === 400) return sendProblem(request, reply, 400, 'bad_request', 'Malformed request body');
    if (status === 413) return sendProblem(request, reply, 413, 'payload_too_large', 'Request body too large');
    if (status === 415) return sendProblem(request, reply, 415, 'unsupported_media_type', 'Unsupported content type');
    if (status >= 400 && status < 500) {
      return sendProblem(request, reply, status, fastifyError.code ?? 'request_error', fastifyError.message ?? 'Request rejected');
    }
    // The request log is disabled (no personal data in logs), so an unexpected
    // failure is traced on stderr: identifier, route pattern and stack location
    // only, never the message, URL values or body.
    const frames = error instanceof Error ? (error.stack ?? '').split('\n').filter((line) => /^\s+at /.test(line)).slice(0, 5) : [];
    process.stderr.write(`${JSON.stringify({
      level: 'error',
      code: 'internal_error',
      requestId: request.id,
      method: request.method,
      route: request.routeOptions?.url ?? null,
      name: error instanceof Error ? error.name : 'Error',
      cause: fastifyError.code ?? null,
      at: frames.map((line) => line.trim()),
    })}\n`);
    return sendProblem(request, reply, 500, 'internal_error', 'Unexpected server error');
  });

  app.setNotFoundHandler((request, reply) => sendProblem(request, reply, 404, 'not_found', 'Resource not found'));
}
