import type { FastifyInstance } from 'fastify';
import {
  ControllerRecordDataSchema,
  ControllerRecordPatchSchema,
  DpiaScreeningInputSchema,
  ProcessorRecordDataSchema,
  ProcessorRecordPatchSchema,
} from '../../shared/gdpr';
import { PageQuerySchema } from '../../shared/core';
import type { Runtime } from '../runtime';
import { assertScope } from '../core/authz';
import { getDpia, saveDpia } from '../modules/gdpr/dpia';
import {
  closeRecord,
  createRecord,
  deleteDraftRecord,
  getRecord,
  listRecords,
  listRecordVersions,
  markRecordReviewed,
  updateRecord,
  validateRecord,
  type RecordData,
  type RecordKind,
} from '../modules/gdpr/records';
import {
  body,
  etag,
  EmptyBodySchema,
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

export function registerRecordRoutes(app: FastifyInstance, runtime: Runtime, kind: RecordKind): void {
  const base = kind === 'controller' ? '/api/orgs/:orgId/controller-records' : '/api/orgs/:orgId/processor-records';
  const scope = kind === 'controller' ? 'controller_records' : 'processor_records';
  const inputSchema = kind === 'controller' ? ControllerRecordDataSchema : ProcessorRecordDataSchema;

  app.get(base, async (request) => {
    const { orgId } = params(OrgParamsSchema, request);
    assertScope(request, `${scope}:read`, orgId);
    return listRecords(runtime, kind, orgId, query(PageQuerySchema, request), lang(request));
  });
  app.post(base, async (request, reply) => {
    const { orgId } = params(OrgParamsSchema, request);
    assertScope(request, `${scope}:write`, orgId);
    const input = body(inputSchema, request) as RecordData;
    const result = idempotent(runtime, request, orgId, `${kind}_record.create`, () =>
      createRecord(runtime, kind, orgId, input, request.authIdentity, lang(request)),
    );
    return sendIdempotent(reply, result);
  });
  app.get(`${base}/:id`, async (request, reply) => {
    const { orgId, id } = params(OrgIdParamsSchema, request);
    assertScope(request, `${scope}:read`, orgId);
    const value = getRecord(runtime, kind, orgId, id, lang(request));
    etag(reply, value.revision);
    return value;
  });
  app.patch(`${base}/:id`, async (request, reply) => {
    const { orgId, id } = params(OrgIdParamsSchema, request);
    assertScope(request, `${scope}:write`, orgId);
    const input = kind === 'controller'
      ? body(ControllerRecordPatchSchema, request)
      : body(ProcessorRecordPatchSchema, request);
    const value = updateRecord(
      runtime,
      kind,
      orgId,
      id,
      input,
      revision(request) as number,
      request.authIdentity,
      lang(request),
    );
    return sendWithRevision(reply, value);
  });
  app.delete(`${base}/:id`, async (request, reply) => {
    const { orgId, id } = params(OrgIdParamsSchema, request);
    assertScope(request, `${scope}:write`, orgId);
    const value = deleteDraftRecord(runtime, kind, orgId, id, revision(request) as number);
    return reply.send(value);
  });
  app.post(`${base}/:id/validate`, async (request, reply) => {
    const { orgId, id } = params(OrgIdParamsSchema, request);
    assertScope(request, `${scope}:validate`, orgId);
    body(EmptyBodySchema, request);
    const value = validateRecord(runtime, kind, orgId, id, revision(request) as number, request.authIdentity, lang(request));
    return sendWithRevision(reply, value);
  });
  app.post(`${base}/:id/close`, async (request, reply) => {
    const { orgId, id } = params(OrgIdParamsSchema, request);
    assertScope(request, `${scope}:close`, orgId);
    body(EmptyBodySchema, request);
    const value = closeRecord(runtime, kind, orgId, id, revision(request) as number, lang(request));
    return sendWithRevision(reply, value);
  });
  app.post(`${base}/:id/review`, async (request, reply) => {
    const { orgId, id } = params(OrgIdParamsSchema, request);
    assertScope(request, `${scope}:validate`, orgId);
    body(EmptyBodySchema, request);
    const value = markRecordReviewed(runtime, kind, orgId, id, revision(request) as number, lang(request));
    return sendWithRevision(reply, value);
  });
  app.get(`${base}/:id/guidance`, async (request) => {
    const { orgId, id } = params(OrgIdParamsSchema, request);
    assertScope(request, `${scope}:read`, orgId);
    return getRecord(runtime, kind, orgId, id, lang(request)).guidance;
  });
  app.get(`${base}/:id/versions`, async (request) => {
    const { orgId, id } = params(OrgIdParamsSchema, request);
    assertScope(request, `${scope}:read`, orgId);
    return { items: listRecordVersions(runtime, kind, orgId, id) };
  });

  if (kind === 'controller') {
    app.get(`${base}/:id/dpia`, async (request, reply) => {
      const { orgId, id } = params(OrgIdParamsSchema, request);
      assertScope(request, 'dpia_screening:read', orgId);
      const value = getDpia(runtime, orgId, id, lang(request));
      etag(reply, value.revision);
      return value;
    });
    app.put(`${base}/:id/dpia`, async (request, reply) => {
      const { orgId, id } = params(OrgIdParamsSchema, request);
      assertScope(request, 'dpia_screening:write', orgId);
      const input = body(DpiaScreeningInputSchema, request);
      const current = getDpia(runtime, orgId, id, lang(request));
      const expected = revision(request, current.revision > 0);
      const value = saveDpia(runtime, orgId, id, input, expected, lang(request));
      return sendWithRevision(reply, value);
    });
  }
}
