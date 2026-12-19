import type { FastifyInstance } from 'fastify';
import {
  addMember,
  listMembers,
  MemberCreateSchema,
  MemberUpdateSchema,
  removeMember,
  updateMemberRole,
} from '../core/members';
import type { Runtime } from '../runtime';
import {
  body,
  idempotent,
  OrgIdParamsSchema,
  OrgParamsSchema,
  params,
  revision,
  sendIdempotent,
  sendWithRevision,
} from './helpers';

/**
 * Organisation membership routes (SPEC §4.2, §17.3 `members:read` / `members:write`).
 * Authorisation is enforced inside the core services (scope + per-organisation
 * role for sessions, scope + organisation restriction for API keys), so these
 * handlers only validate input and map results. Guards (Origin, Host,
 * X-Astree-Request) apply unchanged.
 */
export function registerMemberRoutes(app: FastifyInstance, runtime: Runtime): void {
  app.get('/api/orgs/:orgId/members', async (request) => {
    const { orgId } = params(OrgParamsSchema, request);
    return { items: listMembers(runtime, orgId, request.authIdentity) };
  });

  app.post('/api/orgs/:orgId/members', async (request, reply) => {
    const { orgId } = params(OrgParamsSchema, request);
    const input = body(MemberCreateSchema, request);
    const result = idempotent(runtime, request, orgId, 'member.create', () =>
      addMember(runtime, orgId, input, request.authIdentity),
    );
    return sendIdempotent(reply, result);
  });

  app.patch('/api/orgs/:orgId/members/:id', async (request, reply) => {
    const { orgId, id } = params(OrgIdParamsSchema, request);
    const input = body(MemberUpdateSchema, request);
    const value = updateMemberRole(
      runtime,
      orgId,
      id,
      input.role,
      revision(request) as number,
      request.authIdentity,
    );
    return sendWithRevision(reply, value);
  });

  app.delete('/api/orgs/:orgId/members/:id', async (request, reply) => {
    const { orgId, id } = params(OrgIdParamsSchema, request);
    const value = removeMember(
      runtime,
      orgId,
      id,
      revision(request) as number,
      request.authIdentity,
    );
    return reply.send(value);
  });
}
