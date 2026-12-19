import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { IdSchema, PageQuerySchema } from '../../shared/schemas';
import { assertScope } from '../core/authz';
import { createBackup, getBackup, listBackups, restoreBackup } from '../core/backups';
import { AppError } from '../http/errors';
import type { Runtime } from '../runtime';
import { body, etag, params, query, revision } from './helpers';

const BackupParams = z.object({ backupId: IdSchema }).strict();
const EmptyBody = z.object({}).strict();
const BackupQuery = PageQuerySchema.strict();

function instanceRevision(runtime: Runtime): number {
  const row = runtime.db.db.prepare('SELECT revision FROM instance_settings WHERE id = 1').get() as
    | { revision: number }
    | undefined;
  if (!row) throw new AppError(500, 'instance_missing', 'Instance settings are missing');
  return row.revision;
}

function assertBackupChannel(request: FastifyRequest, scope: 'backups:create' | 'backups:restore'): void {
  assertScope(request, scope);
  if (request.authIdentity.kind === 'mcp') {
    throw new AppError(403, 'mcp_operation_forbidden', 'Backup restoration is forbidden through MCP');
  }
}

export function registerBackupRoutes(app: FastifyInstance, runtime: Runtime): void {
  app.get('/api/backups', async (request) => {
    assertBackupChannel(request, 'backups:create');
    const { cursor, limit } = query(BackupQuery, request);
    const all = listBackups(runtime);
    const start = cursor ? Number.parseInt(cursor, 10) : 0;
    if (!Number.isInteger(start) || start < 0) throw new AppError(422, 'invalid_cursor', 'Invalid cursor');
    const items = all.slice(start, start + limit);
    const next = start + items.length;
    return { items, nextCursor: next < all.length ? String(next) : null, total: all.length };
  });

  app.get('/api/backups/:backupId', async (request) => {
    assertBackupChannel(request, 'backups:create');
    const { backupId } = params(BackupParams, request);
    return getBackup(runtime, backupId);
  });

  app.post('/api/backups', async (request, reply) => {
    assertBackupChannel(request, 'backups:create');
    body(EmptyBody, request);
    const value = await createBackup(runtime, 'manual');
    etag(reply, instanceRevision(runtime));
    return reply.status(201).send(value);
  });

  app.post('/api/backups/:backupId/restore', async (request, reply) => {
    assertBackupChannel(request, 'backups:restore');
    const { backupId } = params(BackupParams, request);
    body(EmptyBody, request);
    const expected = revision(request) as number;
    if (expected !== instanceRevision(runtime)) {
      throw new AppError(412, 'precondition_failed', 'The instance revision does not match');
    }
    const value = await restoreBackup(runtime, backupId);
    etag(reply, instanceRevision(runtime));
    return reply.send({ ...value, restored: true });
  });
}
