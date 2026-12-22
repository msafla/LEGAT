import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ObligationOverrideInputSchema } from '../../shared/gdpr';
import type { Runtime } from '../runtime';
import { assertScope } from '../core/authz';
import { contentVersion } from '../core/content';
import { getOrganisation } from '../core/organisations';
import { clearObligationOverride, getObligations, overrideObligation } from '../modules/gdpr/obligations';
import { body, etag, lang, OrgParamsSchema, params, revision } from './helpers';

const OverrideParams = z.object({ orgId: z.string(), id: z.string() }).strict();

export function registerObligationRoutes(app: FastifyInstance, runtime: Runtime): void {
  app.get('/api/orgs/:orgId/obligations', async (request, reply) => {
    const { orgId } = params(OrgParamsSchema, request);
    assertScope(request, 'obligations:read', orgId);
    const value = getObligations(runtime, orgId, lang(request));
    etag(reply, getOrganisation(runtime, orgId).revision);
    return { items: value, calculatedAt: runtime.clock.nowUtc(), contentVersion: contentVersion() };
  });
  app.post('/api/orgs/:orgId/obligations/:id/override', async (request, reply) => {
    const { orgId, id } = params(OverrideParams, request);
    assertScope(request, 'obligations:override', orgId);
    const input = body(ObligationOverrideInputSchema, request);
    const value = overrideObligation(
      runtime,
      orgId,
      id,
      input.justification,
      request.authIdentity.actor,
      revision(request, false),
      lang(request),
    );
    etag(reply, getOrganisation(runtime, orgId).revision);
    return value;
  });
  app.delete('/api/orgs/:orgId/obligations/:id/override', async (request, reply) => {
    const { orgId, id } = params(OverrideParams, request);
    assertScope(request, 'obligations:override', orgId);
    const value = clearObligationOverride(runtime, orgId, id, revision(request) as number, lang(request));
    etag(reply, getOrganisation(runtime, orgId).revision);
    return value;
  });
}
