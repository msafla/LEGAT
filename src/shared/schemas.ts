import { z } from 'zod';
import { IdSchema, IsoDateTimeSchema, LangSchema, optionalText, requiredText } from './core';

export * from './core';
export * from './gdpr';

export const InstanceSettingsSchema = z
  .object({
    mode: z.enum(['single', 'multiple']),
    language: LangSchema,
    onboarded: z.boolean(),
    revision: z.number().int(),
  })
  .strict();
export type InstanceSettings = z.infer<typeof InstanceSettingsSchema>;

export const InstanceSettingsInputSchema = z
  .object({
    mode: z.enum(['single', 'multiple']).optional(),
    language: LangSchema.optional(),
    onboarded: z.boolean().optional(),
  })
  .strict();
export type InstanceSettingsInput = z.infer<typeof InstanceSettingsInputSchema>;

export const MemberInputSchema = z
  .object({
    userId: IdSchema,
    role: z.enum(['reader', 'writer', 'validator', 'org_admin']),
  })
  .strict();

export const SearchQuerySchema = z
  .object({
    q: z.string().trim().min(1).max(200),
    cursor: z.string().max(256).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();

export const ExportQuerySchema = z
  .object({
    language: LangSchema.optional(),
    format: z.enum(['pdf', 'csv', 'json', 'xlsx']).optional(),
  })
  .strict();

export const IdempotencyKeySchema = z
  .string()
  .min(8)
  .max(128)
  .regex(/^[A-Za-z0-9._:-]+$/, 'invalid_idempotency_key');

export const ContentVersionSchema = z
  .object({
    id: z.string(),
    version: z.string(),
    publishedAt: IsoDateTimeSchema,
    sourceCount: z.number().int(),
  })
  .strict();

export const HealthDtoSchema = z
  .object({
    status: z.literal('ok'),
    schemaVersion: z.number().int(),
    contentVersion: z.string(),
  })
  .strict();

export const LabelSchema = z.object({ fr: z.string(), en: z.string() }).strict();
export const NamedIdSchema = z.object({ id: IdSchema, label: requiredText(160) }).strict();
export const OptionalLabelSchema = optionalText(160);
