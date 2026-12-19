import type { FastifyInstance } from 'fastify';
import { AccountQuerySchema, AccountUpdateSchema } from '../../shared/gdpr';
import { listAccounts, revokeAccountSessions, updateAccount } from '../core/accounts';
import type { Runtime } from '../runtime';
import {
  body,
  EmptyBodySchema,
  etag,
  IdParamsSchema,
  params,
  query,
  revision,
  sendWithRevision,
} from './helpers';

/** Thin instance-account routes; authorisation stays in the domain service. */
export function registerAccountRoutes(app: FastifyInstance, runtime: Runtime): void {
  app.get('/api/accounts', async (request) => {
    const value = query(AccountQuerySchema, request);
    return listAccounts(runtime, value, request.authIdentity);
  });

  app.patch('/api/accounts/:id', async (request, reply) => {
    const { id } = params(IdParamsSchema, request);
    const input = body(AccountUpdateSchema, request);
    const value = updateAccount(
      runtime,
      id,
      input,
      revision(request) as number,
      request.authIdentity,
    );
    return sendWithRevision(reply, value);
  });

  app.post('/api/accounts/:id/sessions/revoke', async (request, reply) => {
    const { id } = params(IdParamsSchema, request);
    body(EmptyBodySchema, request);
    const value = revokeAccountSessions(
      runtime,
      id,
      revision(request) as number,
      request.authIdentity,
    );
    etag(reply, value.account.revision);
    return value;
  });
}
