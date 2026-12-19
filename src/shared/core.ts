import { z } from 'zod';

export const LangSchema = z.enum(['fr', 'en']);
export type Lang = z.infer<typeof LangSchema>;

export const IdSchema = z
  .string()
  .min(1)
  .max(80)
  .regex(/^[A-Za-z0-9_-]+$/, 'invalid_id');

export const CivilDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'invalid_date_format')
  .refine((value) => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) return false;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const date = new Date(Date.UTC(year, month - 1, day));
    return (
      month >= 1 &&
      month <= 12 &&
      day >= 1 &&
      date.getUTCFullYear() === year &&
      date.getUTCMonth() === month - 1 &&
      date.getUTCDate() === day
    );
  }, 'nonexistent_date');

export type CivilDate = z.infer<typeof CivilDateSchema>;

export const IsoDateTimeSchema = z
  .string()
  .min(20)
  .max(40)
  .refine((value) => !Number.isNaN(Date.parse(value)), 'invalid_datetime')
  .refine((value) => /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value), 'datetime_requires_timezone');

export const requiredText = (max: number) => z.string().trim().min(1).max(max);
export const optionalText = (max: number) => z.string().trim().max(max).optional();
export const requiredMultiline = (max: number) => z.string().trim().min(1).max(max);
export const optionalMultiline = (max: number) => z.string().trim().max(max).optional();

export const PageQuerySchema = z
  .object({
    cursor: z.string().max(256).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    search: z.string().trim().max(200).optional(),
  })
  .strict();
export type PageQuery = z.infer<typeof PageQuerySchema>;

export function paginated<T extends z.ZodType>(item: T) {
  return z
    .object({
      items: z.array(item),
      nextCursor: z.string().nullable(),
    })
    .strict();
}

export const MissingFieldSchema = z
  .object({
    field: z.string(),
    label: z.string(),
    article: z.string(),
  })
  .strict();

export const WarningSchema = z
  .object({
    code: z.string(),
    field: z.string(),
    message: z.string(),
    rule: z.string(),
    article: z.string(),
    blocking: z.boolean(),
  })
  .strict();

export const NextQuestionSchema = z
  .object({
    field: z.string(),
    question: z.string(),
    help: z.string(),
  })
  .strict();

export const GuidanceSchema = z
  .object({
    missing: z.array(MissingFieldSchema),
    warnings: z.array(WarningSchema),
    next: NextQuestionSchema.nullable(),
    terms: z.array(z.string()),
  })
  .strict();
export type Guidance = z.infer<typeof GuidanceSchema>;

export const ErrorBodySchema = z
  .object({
    error: z
      .object({
        code: z.string(),
        message: z.string(),
        fields: z.record(z.string(), z.array(z.string())).default({}),
      })
      .strict(),
  })
  .strict();
export type ErrorBody = z.infer<typeof ErrorBodySchema>;

export const ProblemBodySchema = z
  .object({
    type: z.string(),
    title: z.string(),
    status: z.number().int(),
    detail: z.string(),
    instance: z.string().optional(),
    code: z.string(),
    fields: z.record(z.string(), z.array(z.string())).optional(),
  })
  .strict();

export const AuditEventSchema = z
  .object({
    id: z.string(),
    orgId: z.string().nullable(),
    entityType: z.string(),
    entityId: z.string(),
    action: z.string(),
    at: z.string(),
    source: z.enum(['api', 'mcp', 'import', 'system', 'ui']),
    actor: z.string().nullable(),
    apiKeyId: z.string().nullable(),
    mcpClient: z.string().nullable(),
    before: z.unknown().nullable(),
    after: z.unknown().nullable(),
  })
  .strict();
export type AuditEvent = z.infer<typeof AuditEventSchema>;

export const EventSchema = z
  .object({
    id: z.string(),
    orgId: z.string().nullable(),
    type: z.string(),
    at: z.string(),
    subjectId: z.string().nullable(),
    payload: z.unknown(),
  })
  .strict();
export type EventDto = z.infer<typeof EventSchema>;

/* Compatibility contracts for the generic CENTURION kernel files. */
export const BackupDtoSchema = z
  .object({
    id: z.string(),
    reason: z.string(),
    created_at: z.string(),
    sha256: z.string(),
    size_bytes: z.number(),
    schema_version: z.number(),
  })
  .strict();
export type BackupDto = z.infer<typeof BackupDtoSchema>;

export type FilterInput = Record<string, unknown>;
export const ReferentialSlugSchema = z.string().regex(/^[a-z0-9][a-z0-9_-]*$/).max(64);
export const ConformiteSchema = z.enum([
  'conforme',
  'partiellement_conforme',
  'non_conforme',
  'non_applicable',
]);
export const OccurrenceStateSchema = z.enum(['open', 'completed', 'superseded']);
