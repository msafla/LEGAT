import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Runtime } from '../runtime';
import { assertScope } from '../core/authz';
import {
  applyOrganisationImport,
  parseOrganisationTransfer,
  previewOrganisationImport,
} from '../imports/organisation';
import {
  body,
  idempotent,
  lang,
  OrgParamsSchema,
  params,
  revision,
  sendIdempotent,
} from './helpers';

/**
 * INTEGRATION NOTES — organisation transfer (schema `astree.organisation/v1`)
 *
 * Purpose (SPEC §19.1/§19.2): migrate a complete organisation between ASTRÉE MS
 * instances. The export side already exists: `GET /api/v1/orgs/:orgId/exports/organisation`
 * (registerExportRoutes, src/server/routes/exports.ts) produces the versioned
 * document whose shape is validated by src/shared/organisation-transfer.ts.
 * This module adds the import side: preview (error report) then apply.
 *
 * Wiring (one line, by the integrator — this task must not edit app.ts):
 *   import { registerOrganisationTransferRoutes } from './routes/organisation-transfer';
 *   // inside buildApp, with the other register*Routes calls:
 *   registerOrganisationTransferRoutes(app, runtime);
 *
 * Route exposed:
 *   POST /api/v1/orgs/:orgId/imports/organisation   (scope `imports:write`)
 *   Body (strict): { content: string, mode?: 'preview' | 'apply' }   // default 'preview'
 *   - `content` is the raw JSON text of the export document (max 8 000 000 chars,
 *     consistent with the CNIL import body). Sending the parsed object instead of
 *     text is NOT supported: the SHA-256 is verified on the parsed JSON key order.
 *
 * Preview (mode='preview', default):
 *   200 with the report: {
 *     status: 'preview', validated: false, schema: 'astree.organisation/v1',
 *     integrity: { algorithm: 'sha256', sha256, match: true },
 *     source: { organisationId, organisationName, exportedAt, contentVersion },
 *     target: { orgId, organisationName },
 *     counts: { parties, controllerRecords, processorRecords, breaches,
 *               breachEvents, notifications, processorAlerts,
 *               obligationsSkipped, retentionCandidatesSkipped },
 *     issues: [{ section, index?, sourceId?, field?, severity: 'info'|'warning'|'error', code, message }],
 *     ok: boolean   // false when an error-severity issue blocks apply
 *   }
 *   Preview is read-only: nothing is written.
 *
 * Apply (mode='apply'):
 *   - Requires `If-Match: "<orgRevision>"` (428 precondition_required if missing,
 *     412 precondition_failed if the target organisation revision moved).
 *   - Supports `Idempotency-Key` (operation 'organisation-import'); a replay
 *     returns 200 + `Idempotency-Replayed: true` without re-applying.
 *   - 422 with the report (`status: 'rejected'`) when preview.ok is false.
 *   - 201 with: { status: 'draft', validated: false, applied: true, schema,
 *     target, revision (also sent as ETag), created: { parties, controllerRecords,
 *     processorRecords, breaches, notifications, processorAlerts: [{sourceId, id}],
 *     breachEvents: number }, counts: {..., skipped}, issues }.
 *
 * Document-level failures (all 422 application/problem+json):
 *   invalid_json, integrity_missing, integrity_mismatch, validation_error
 *   (strict zod, fields per RFC 7807 `fields`).
 *
 * Safety guarantees (enforced in src/server/imports/organisation.ts):
 *   - every entity is re-created with a fresh id in the :orgId organisation only;
 *     references are remapped, dangling ones dropped with a warning;
 *   - records are always non-validated drafts (status 'draft', version 1,
 *     validatedData null, aiValidated false, humanReviewed false) — source
 *     validation state is never imported, records are never auto-validated;
 *   - breaches are always imported open; notifications/alerts are never imported
 *     as sent (sentAt/cnilNumber/sendMethod/acknowledgementAt stripped) and this
 *     module never sends anything;
 *   - the source organisation profile, `obligations` and `retentionCandidates`
 *     are computed/declarative sections (SPEC §24): validated but not imported;
 *   - all writes happen in one SQLite transaction under the `import` audit
 *     source, reusing the existing withOrgMutation / audit / event helpers, so
 *     audit rows, events and the organisation revision commit or roll back together.
 *
 * Error reporting model: document-level problems throw 422 problem+json;
 * item-level problems are reported in `issues` — 'error' severity blocks apply
 * (corrupt document: duplicate ids, breach-nesting mismatches, parent cycles),
 * 'warning' severity items are skipped or downgraded during apply and listed in
 * the result, 'info' severity documents computed sections that are recomputed.
 */

const OrganisationImportBody = z
  .object({
    content: z.string().min(2).max(8_000_000),
    mode: z.enum(['preview', 'apply']).default('preview'),
  })
  .strict();

export function registerOrganisationTransferRoutes(app: FastifyInstance, runtime: Runtime): void {
  app.post('/api/orgs/:orgId/imports/organisation', async (request, reply) => {
    const { orgId } = params(OrgParamsSchema, request);
    assertScope(request, 'imports:write', orgId);
    const input = body(OrganisationImportBody, request);
    const expectedRevision = input.mode === 'apply' ? revision(request) : undefined;
    const document = parseOrganisationTransfer(input.content);
    const preview = previewOrganisationImport(runtime, orgId, document);
    if (input.mode === 'preview') return preview;
    if (!preview.ok) {
      return reply.status(422).send({ ...preview, status: 'rejected' });
    }
    const result = idempotent(runtime, request, orgId, 'organisation-import', () =>
      applyOrganisationImport(
        runtime,
        orgId,
        document,
        preview,
        request.authIdentity,
        expectedRevision as number,
        lang(request),
      ),
    );
    return sendIdempotent(reply, result, 201);
  });
}
