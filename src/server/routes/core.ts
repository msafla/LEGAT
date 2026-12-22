import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  ApiKeyCreateSchema,
  InstanceSettingsInputSchema,
  OrganisationCreateSchema,
  OrganisationUpdateSchema,
  PartyCreateSchema,
  PartyUpdateSchema,
  SearchQuerySchema,
} from '../../shared/schemas';
import { IdSchema, LangSchema } from '../../shared/core';
import type { Runtime } from '../runtime';
import { assertHuman, assertInstanceAdmin, assertRole, assertScope, hasScope, identityAllowsOrg } from '../core/authz';
import {
  createApiKey,
  listApiKeys,
  revokeApiKey,
} from '../core/api-keys';
import { listAuditEvents, listEvents, searchAll } from '../core/activity';
import { getDashboard } from '../core/dashboard';
import {
  createOrganisation,
  deleteOrganisation,
  getInstanceSettings,
  getOrganisation,
  listOrganisations,
  updateInstanceSettings,
  updateOrganisation,
} from '../core/organisations';
import { retentionCandidates, purgeExpired } from '../core/retention';
import { contentVersion, getDefinition, listDefinitions } from '../core/content';
import { createParty, getParty, listParties, updateParty } from '../modules/gdpr/parties';
import {
  body,
  etag,
  idempotent,
  lang,
  OrgIdParamsSchema,
  OrgParamsSchema,
  params,
  query,
  revision,
  sendIdempotent,
  sendWithRevision,
} from './helpers';

const OrgOptionalQuery = z.object({ orgId: IdSchema.optional() }).strict();
const EventsQuery = z
  .object({
    orgId: IdSchema.optional(),
    since: z.string().max(80).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();
const DefinitionsQuery = z
  .object({ lang: LangSchema.default('fr'), search: z.string().trim().max(200).default('') })
  .strict();
const SearchWithOrgQuery = SearchQuerySchema.extend({ orgId: IdSchema.optional() }).strict();
const PurgeBody = z
  .object({
    entityIds: z.array(IdSchema).min(1).max(100),
    confirmation: z.literal('EFFACER'),
    adminConfirmation: z.literal('CONFIRMED'),
  })
  .strict();
const DeleteOrgBody = z
  .object({
    confirmationName: z.string().trim().min(1).max(160),
    exportConfirmed: z.literal(true),
    doubleConfirmation: z.literal('DELETE'),
  })
  .strict();

export function registerCoreRoutes(app: FastifyInstance, runtime: Runtime): void {
  app.get('/api/meta', async () => ({
    apiVersion: 'v1',
    authMode: runtime.config.auth.mode,
    contentVersion: contentVersion(),
  }));

  app.get('/api/instance', async (request, reply) => {
    assertScope(request, 'organisations:read');
    const value = getInstanceSettings(runtime);
    etag(reply, value.revision);
    return value;
  });
  app.put('/api/instance', async (request, reply) => {
    assertInstanceAdmin(request);
    const input = body(InstanceSettingsInputSchema, request);
    const value = updateInstanceSettings(runtime, input, revision(request) as number);
    return sendWithRevision(reply, value);
  });

  app.get('/api/orgs', async (request) => {
    assertScope(request, 'organisations:read');
    return { items: listOrganisations(runtime, request.authIdentity) };
  });
  app.post('/api/orgs', async (request, reply) => {
    assertInstanceAdmin(request);
    const input = body(OrganisationCreateSchema, request);
    const result = idempotent(runtime, request, 'instance', 'organisation.create', () =>
      createOrganisation(runtime, input),
    );
    return sendIdempotent(reply, result);
  });
  app.get('/api/orgs/:orgId', async (request, reply) => {
    const { orgId } = params(OrgParamsSchema, request);
    assertScope(request, 'organisations:read', orgId);
    const value = getOrganisation(runtime, orgId, request.authIdentity);
    etag(reply, value.revision);
    return value;
  });
  app.patch('/api/orgs/:orgId', async (request, reply) => {
    const { orgId } = params(OrgParamsSchema, request);
    assertScope(request, 'organisations:write', orgId);
    const input = body(OrganisationUpdateSchema, request);
    const value = updateOrganisation(runtime, orgId, input, revision(request) as number);
    return sendWithRevision(reply, value);
  });

  app.get('/api/orgs/:orgId/parties', async (request) => {
    const { orgId } = params(OrgParamsSchema, request);
    assertScope(request, 'parties:read', orgId);
    const value = listParties(runtime, orgId, query(z.object({
      cursor: z.string().optional(),
      limit: z.coerce.number().int().min(1).max(100).default(50),
      search: z.string().optional(),
    }).strict(), request));
    return value;
  });
  app.post('/api/orgs/:orgId/parties', async (request, reply) => {
    const { orgId } = params(OrgParamsSchema, request);
    assertScope(request, 'parties:write', orgId);
    const input = body(PartyCreateSchema, request);
    const result = idempotent(runtime, request, orgId, 'party.create', () => createParty(runtime, orgId, input));
    return sendIdempotent(reply, result);
  });
  app.get('/api/orgs/:orgId/parties/:id', async (request, reply) => {
    const { orgId, id } = params(OrgIdParamsSchema, request);
    assertScope(request, 'parties:read', orgId);
    const value = getParty(runtime, orgId, id);
    etag(reply, value.revision);
    return value;
  });
  app.patch('/api/orgs/:orgId/parties/:id', async (request, reply) => {
    const { orgId, id } = params(OrgIdParamsSchema, request);
    assertScope(request, 'parties:write', orgId);
    const input = body(PartyUpdateSchema, request);
    const value = updateParty(runtime, orgId, id, input, revision(request) as number);
    return sendWithRevision(reply, value);
  });

  app.get('/api/dashboard', async (request) => {
    const { orgId } = query(OrgOptionalQuery, request);
    if (orgId) assertScope(request, 'organisations:read', orgId);
    else assertScope(request, 'organisations:read');
    return getDashboard(runtime, request.authIdentity, orgId, lang(request));
  });
  app.get('/api/search', async (request) => {
    const value = query(SearchWithOrgQuery, request);
    if (value.orgId) assertScope(request, 'organisations:read', value.orgId);
    else assertScope(request, 'organisations:read');
    const results = searchAll(runtime, request.authIdentity, value.orgId, value.q, value.limit);
    const definitions = (hasScope(request.authIdentity, 'definitions:read') ? listDefinitions(lang(request), value.q) : []).slice(0, value.limit).map((item) => ({
      type: 'definition',
      id: String(item.id),
      orgId: null,
      title: String(item.term),
      href: `/definitions/${String(item.id)}`,
    }));
    return { items: [...results, ...definitions].slice(0, value.limit) };
  });
  app.get('/api/definitions', async (request) => {
    assertScope(request, 'definitions:read');
    const value = query(DefinitionsQuery, request);
    return { items: listDefinitions(value.lang, value.search), contentVersion: contentVersion() };
  });
  app.get('/api/definitions/:id', async (request) => {
    assertScope(request, 'definitions:read');
    const { id } = params(z.object({ id: z.string().min(1).max(80) }).strict(), request);
    const value = query(DefinitionsQuery, request);
    return getDefinition(id, value.lang);
  });
  app.get('/api/content/version', async (request) => {
    assertScope(request, 'definitions:read');
    return { version: contentVersion() };
  });

  app.get('/api/events', async (request) => {
    assertScope(request, 'events:read');
    const value = query(EventsQuery, request);
    if (value.orgId) assertScope(request, 'events:read', value.orgId);
    return listEvents(runtime, request.authIdentity, value);
  });
  app.get('/api/orgs/:orgId/audit-events', async (request) => {
    const { orgId } = params(OrgParamsSchema, request);
    assertScope(request, 'audit:read', orgId);
    assertRole(request, ['org_admin', 'instance_admin'], orgId);
    return listAuditEvents(runtime, request.authIdentity, orgId, query(z.object({
      cursor: z.string().optional(),
      limit: z.coerce.number().int().min(1).max(100).default(50),
    }).strict(), request));
  });

  app.get('/api/keys', async (request) => {
    assertScope(request, 'keys:manage');
    const items = listApiKeys(runtime).filter((key) =>
      key.orgIds.some((orgId) => identityAllowsOrg(request.authIdentity, orgId)),
    );
    return { items };
  });
  app.post('/api/keys', async (request, reply) => {
    assertScope(request, 'keys:manage');
    const input = body(ApiKeyCreateSchema, request);
    const result = idempotent(runtime, request, 'instance', 'api_key.create', () =>
      createApiKey(runtime, input, request.authIdentity),
    true);
    reply.header('Warning', 'The secret is displayed only once; store it now.');
    return sendIdempotent(reply, result);
  });
  app.post('/api/keys/:id/revoke', async (request, reply) => {
    const { id } = params(z.object({ id: IdSchema }).strict(), request);
    assertScope(request, 'keys:manage');
    body(z.object({}).strict(), request);
    const expected = revision(request) as number;
    const value = revokeApiKey(runtime, id, request.authIdentity, expected);
    etag(reply, expected + 1);
    return value;
  });

  app.get('/api/orgs/:orgId/retention/candidates', async (request) => {
    const { orgId } = params(OrgParamsSchema, request);
    assertScope(request, 'retention:read', orgId);
    return { items: retentionCandidates(runtime, orgId), automatic: false };
  });

  // Browser-only operations: deliberately absent from /api/v1 and the MCP catalog.
  app.post('/internal/ui/orgs/:orgId/retention/purge', async (request, reply) => {
    const { orgId } = params(OrgParamsSchema, request);
    assertHuman(request);
    assertRole(request, ['org_admin', 'instance_admin'], orgId);
    const input = body(PurgeBody, request);
    const value = purgeExpired(runtime, orgId, input.entityIds, input.confirmation, request.authIdentity.actor);
    return reply.send({ ...value, pvDocument: 'retention-erasure-v1' });
  });
  app.post('/internal/ui/orgs/:orgId/delete', async (request, reply) => {
    const { orgId } = params(OrgParamsSchema, request);
    assertHuman(request);
    assertRole(request, ['org_admin', 'instance_admin'], orgId);
    const input = body(DeleteOrgBody, request);
    return reply.send(deleteOrganisation(runtime, orgId, input.confirmationName, input.exportConfirmed));
  });
}
