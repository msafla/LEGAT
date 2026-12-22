import { z } from 'zod';
import { GuidanceSchema, IdSchema, IsoDateTimeSchema, LangSchema } from './core';
import {
  BreachDtoSchema,
  CnilNotificationInputSchema,
  ControllerRecordDtoSchema,
  ObligationDtoSchema,
  OrganisationDtoSchema,
  PartyDtoSchema,
  ProcessorAlertInputSchema,
  ProcessorRecordDtoSchema,
} from './gdpr';
import { MAX_IMPORT_ROWS } from './limits';

/**
 * Versioned `astree.organisation/v1` transfer document (SPEC §19.1/§19.2).
 *
 * This schema describes exactly what `organisationExport` (src/server/reports/exporters.ts)
 * produces and what the organisation import accepts. It is intentionally strict:
 * unknown keys are rejected so a document from another schema version fails loudly
 * instead of being silently misinterpreted.
 *
 * Integrity model: `sha256` is the hex SHA-256 of `JSON.stringify(payload)` where
 * `payload` is the document without its `sha256` key, computed by the exporter.
 * Verifiers MUST recompute the hash on the freshly parsed JSON (before any zod
 * parsing, because zod transforms such as `.trim()` would alter the bytes) and
 * compare it with this field in constant time.
 *
 * Import semantics (enforced server-side, not by this schema):
 * - every entity is re-created with a fresh identifier in the target organisation;
 * - records are always imported as non-validated drafts (`status: 'draft'`,
 *   `version: 1`, `validatedData: null`, `aiValidated: false`, `humanReviewed: false`);
 * - breaches are always imported open; notifications and processor alerts are
 *   never imported as sent (`sentAt`, `cnilNumber`, `sendMethod`,
 *   `acknowledgementAt` are stripped);
 * - `obligations` and `retentionCandidates` are computed sections (SPEC §24):
 *   they are validated for format but never imported, they are recomputed.
 */
export const ORGANISATION_TRANSFER_SCHEMA = 'astree.organisation/v1' as const;

export const OrganisationTransferBreachEventSchema = z
  .object({
    id: IdSchema,
    at: IsoDateTimeSchema,
    kind: z.enum(['automatic', 'manual']),
    label: z.string().min(1).max(500),
    details: z.string().max(4000),
  })
  .strict();
export type OrganisationTransferBreachEvent = z.infer<typeof OrganisationTransferBreachEventSchema>;

export const OrganisationTransferNotificationSchema = z
  .object({
    id: IdSchema,
    orgId: IdSchema,
    breachId: IdSchema,
    parentId: IdSchema.nullable(),
    revision: z.number().int(),
    type: z.enum(['initial', 'complementary', 'complete']),
    status: z.enum(['draft', 'ready', 'sent']),
    data: CnilNotificationInputSchema,
    guidance: GuidanceSchema,
    ready: z.boolean(),
    sentAt: IsoDateTimeSchema.nullable(),
    cnilNumber: z.string().max(160).nullable(),
    createdAt: IsoDateTimeSchema,
    updatedAt: IsoDateTimeSchema,
  })
  .strict();
export type OrganisationTransferNotification = z.infer<
  typeof OrganisationTransferNotificationSchema
>;

export const OrganisationTransferAlertSchema = z
  .object({
    id: IdSchema,
    orgId: IdSchema,
    breachId: IdSchema,
    clientId: IdSchema,
    language: LangSchema,
    version: z.number().int(),
    status: z.enum(['draft', 'ready', 'sent']),
    content: ProcessorAlertInputSchema,
    sentAt: IsoDateTimeSchema.nullable(),
    sendMethod: z.string().max(160).nullable(),
    acknowledgementAt: IsoDateTimeSchema.nullable(),
    revision: z.number().int(),
    createdAt: IsoDateTimeSchema,
    updatedAt: IsoDateTimeSchema,
  })
  .strict();
export type OrganisationTransferAlert = z.infer<typeof OrganisationTransferAlertSchema>;

export const OrganisationTransferBreachSchema = BreachDtoSchema.extend({
  events: z.array(OrganisationTransferBreachEventSchema).max(MAX_IMPORT_ROWS),
  notifications: z.array(OrganisationTransferNotificationSchema).max(MAX_IMPORT_ROWS),
  alerts: z.array(OrganisationTransferAlertSchema).max(MAX_IMPORT_ROWS),
}).strict();
export type OrganisationTransferBreach = z.infer<typeof OrganisationTransferBreachSchema>;

export const OrganisationTransferRetentionCandidateSchema = z
  .object({
    entityType: z.enum(['controller_record', 'processor_record', 'breach']),
    entityId: IdSchema,
    closedAt: IsoDateTimeSchema,
    eraseAfter: IsoDateTimeSchema,
    label: z.string().max(160).optional(),
  })
  .strict();

export const OrganisationTransferDocumentSchema = z
  .object({
    schema: z.literal(ORGANISATION_TRANSFER_SCHEMA),
    exportedAt: IsoDateTimeSchema,
    contentVersion: z.string().min(1).max(40),
    organisation: OrganisationDtoSchema,
    parties: z.array(PartyDtoSchema).max(MAX_IMPORT_ROWS),
    controllerRecords: z.array(ControllerRecordDtoSchema).max(MAX_IMPORT_ROWS),
    processorRecords: z.array(ProcessorRecordDtoSchema).max(MAX_IMPORT_ROWS),
    breaches: z.array(OrganisationTransferBreachSchema).max(MAX_IMPORT_ROWS),
    obligations: z.array(ObligationDtoSchema).max(MAX_IMPORT_ROWS),
    retentionCandidates: z.array(OrganisationTransferRetentionCandidateSchema).max(MAX_IMPORT_ROWS),
    sha256: z.string().regex(/^[0-9a-f]{64}$/, 'invalid_sha256'),
  })
  .strict();
export type OrganisationTransferDocument = z.infer<typeof OrganisationTransferDocumentSchema>;
