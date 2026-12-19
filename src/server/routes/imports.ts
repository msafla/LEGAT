import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { AiPasteInputSchema } from '../../shared/gdpr';
import type { Runtime } from '../runtime';
import { assertScope } from '../core/authz';
import { applyCnilPreview, previewCnilCsv, previewCnilXlsx } from '../imports/cnil';
import { pasteAiResponse, prepareAiPrompt } from '../imports/ai';
import { body, lang, OrgParamsSchema, params, revision } from './helpers';

const CnilImportBody = z
  .object({
    format: z.enum(['csv', 'xlsx']),
    content: z.string().min(1).max(8_000_000),
    mode: z.enum(['preview', 'apply']).default('preview'),
  })
  .strict();
const AiPrepareBody = z
  .object({
    targetType: z.enum(['controller_record', 'processor_record', 'breach']),
    targetId: z.string().min(1).max(80),
  })
  .strict();

export function registerImportRoutes(app: FastifyInstance, runtime: Runtime): void {
  app.post('/api/orgs/:orgId/imports/controller-records', async (request, reply) => {
    const { orgId } = params(OrgParamsSchema, request);
    assertScope(request, 'imports:write', orgId);
    const input = body(CnilImportBody, request);
    const preview = input.format === 'csv' ? previewCnilCsv(input.content) : await previewCnilXlsx(input.content);
    if (input.mode === 'preview') return { ...preview, validated: false, status: 'preview' };
    const result = applyCnilPreview(runtime, orgId, preview, request.authIdentity);
    return reply.status(201).send(result);
  });

  app.post('/api/orgs/:orgId/ai/prepare', async (request) => {
    const { orgId } = params(OrgParamsSchema, request);
    const input = body(AiPrepareBody, request);
    const scope = input.targetType === 'controller_record'
      ? 'controller_records:read'
      : input.targetType === 'processor_record'
        ? 'processor_records:read'
        : 'breaches:read';
    assertScope(request, scope, orgId);
    return prepareAiPrompt(runtime, orgId, input.targetType, input.targetId, lang(request));
  });

  app.post('/api/orgs/:orgId/ai/paste', async (request, reply) => {
    const { orgId } = params(OrgParamsSchema, request);
    const input = body(AiPasteInputSchema, request);
    assertScope(request, 'imports:write', orgId);
    const scope = input.targetType === 'controller_record'
      ? 'controller_records:write'
      : input.targetType === 'processor_record'
        ? 'processor_records:write'
        : 'breaches:write';
    assertScope(request, scope, orgId);
    const result = pasteAiResponse(
      runtime,
      orgId,
      input,
      request.authIdentity,
      revision(request, Boolean(input.targetId)),
      lang(request),
    );
    return reply.status(input.targetId ? 200 : 201).send(result);
  });
}
