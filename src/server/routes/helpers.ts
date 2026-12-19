import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { IdSchema, IsoDateTimeSchema, PageQuerySchema } from '../../shared/schemas';
import { IDEMPOTENCY_TTL_MS } from '../../shared/limits';
import type { MutationDeps } from '../db/database';
import { AppError, parseInput, requestLang } from '../http/errors';

export const OrgParamsSchema = z.object({ orgId: IdSchema }).strict();
export const IdParamsSchema = z.object({ id: IdSchema }).strict();
export const OrgIdParamsSchema = z.object({ orgId: IdSchema, id: IdSchema }).strict();
export const EmptyBodySchema = z.object({}).strict();
export const ReasonBodySchema = z.object({ reason: z.string().trim().min(1).max(4000) }).strict();
export const PageQuery = PageQuerySchema;

export function lang(request: FastifyRequest) {
  return requestLang(request);
}

export function params<T>(schema: z.ZodType<T>, request: FastifyRequest): T {
  return parseInput(schema, request.params);
}

export function body<T>(schema: z.ZodType<T>, request: FastifyRequest): T {
  return parseInput(schema, request.body ?? {});
}

export function query<T>(schema: z.ZodType<T>, request: FastifyRequest): T {
  return parseInput(schema, request.query ?? {});
}

export function revision(request: FastifyRequest, required = true): number | undefined {
  const raw = request.headers['if-match'];
  if (!raw) {
    if (required) throw new AppError(428, 'precondition_required', 'If-Match header is required');
    return undefined;
  }
  const match = /^(?:W\/)?"?(\d+)"?$/.exec(String(raw).trim());
  if (!match) throw new AppError(428, 'precondition_required', 'Invalid If-Match header');
  return Number(match[1]);
}

export function etag(reply: FastifyReply, value: number | string): void {
  reply.header('ETag', `"${value}"`);
}

export function sendWithRevision(reply: FastifyReply, value: { revision?: number }, status = 200) {
  if (value.revision !== undefined) etag(reply, value.revision);
  return reply.status(status).send(value);
}

export type IdempotentResult<T> = { value: T; replay: boolean };

/**
 * Runs the creation and its idempotency record in one outer SQLite transaction.
 * Sensitive responses (API secrets) must use sensitive=true and are never cached.
 */
export function idempotent<T>(
  deps: MutationDeps,
  request: FastifyRequest,
  orgId: string,
  operation: string,
  handler: () => T,
  sensitive = false,
): IdempotentResult<T> {
  const key = request.headers['idempotency-key'];
  if (!key) return { value: handler(), replay: false };
  const parsed = z.string().min(8).max(128).regex(/^[A-Za-z0-9._:-]+$/).safeParse(key);
  if (!parsed.success) throw new AppError(422, 'invalid_idempotency_key', 'Invalid Idempotency-Key');
  const now = Date.parse(deps.clock.nowUtc());
  return deps.db.db.transaction((): IdempotentResult<T> => {
    const existing = deps.db.db
      .prepare('SELECT operation, response_json, created_at FROM idempotency_keys WHERE key = ? AND org_id = ?')
      .get(parsed.data, orgId) as { operation: string; response_json: string; created_at: string } | undefined;
    if (existing) {
      if (existing.operation !== operation) {
        throw new AppError(409, 'idempotency_conflict', 'Idempotency key was used for another operation');
      }
      if (now - Date.parse(existing.created_at) > IDEMPOTENCY_TTL_MS) {
        throw new AppError(409, 'idempotency_expired', 'Idempotency key expired; use a new key');
      }
      if (sensitive) {
        throw new AppError(409, 'sensitive_replay', 'A secret cannot be replayed; create a new key');
      }
      return { value: JSON.parse(existing.response_json) as T, replay: true };
    }
    const value = handler();
    deps.db.db
      .prepare(
        `INSERT INTO idempotency_keys (key, org_id, operation, response_json, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(parsed.data, orgId, operation, sensitive ? '{}' : JSON.stringify(value), deps.clock.nowUtc());
    return { value, replay: false };
  })();
}

export const ReceivedAtSchema = z.object({ receivedAt: IsoDateTimeSchema.optional() }).strict();

export function sendIdempotent<T>(reply: FastifyReply, result: IdempotentResult<T>, status = 201) {
  if (result.replay) reply.header('Idempotency-Replayed', 'true');
  if (result.value && typeof result.value === 'object' && 'revision' in result.value) {
    const revisionValue = (result.value as { revision?: unknown }).revision;
    if (typeof revisionValue === 'number') etag(reply, revisionValue);
  }
  return reply.status(result.replay ? 200 : status).send(result.value);
}
