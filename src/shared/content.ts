import { z } from 'zod';
import { CivilDateSchema, LangSchema } from './core';

export const ContentItemSchema = z
  .object({
    id: z.string().min(1),
    language: LangSchema,
    source: z.string().url(),
    consultedAt: CivilDateSchema,
    version: z.string().min(1),
    citation: z.string().optional(),
    translationOf: z.string().optional(),
    offlineSource: z.string().optional(),
    verificationStatus: z.enum(['verified', 'unverified', 'pending_human_review']).default('pending_human_review'),
  })
  .strict();

export const DefinitionContentSchema = ContentItemSchema.extend({
  term: z.string().min(1),
  legalDefinition: z.string().min(1),
  article: z.string().min(1),
  simpleExplanation: z.string().min(1),
  example: z.string().min(1),
  counterexample: z.string().min(1),
  relatedTerms: z.array(z.string()),
  fields: z.array(z.string()),
}).strict();

export const ContentManifestSchema = z
  .object({
    version: z.string().min(1),
    consultedAt: CivilDateSchema,
    sources: z.array(ContentItemSchema),
    definitions: z.object({ fr: z.string(), en: z.string() }),
    enisa: z.string(),
    aipd: z.string(),
    fieldHelp: z.string(),
    retention: z.string().optional(),
    notificationMap: z.string().optional(),
    registerModel: z.string().optional(),
    verificationNotes: z.string().optional(),
  })
  .strict();

export const EnisaContentSchema = z
  .object({
    id: z.literal('enisa-severity-v1'),
    version: z.string(),
    source: z.string().url(),
    consultedAt: CivilDateSchema,
    formula: z.literal('SE = DPC × EI + CB'),
    note: z.string(),
    dpcBase: z.record(z.string(), z.number().min(1).max(4)),
    eiValues: z.record(z.string(), z.number().min(0.25).max(1)),
    cbMaximum: z.literal(2),
    levels: z.array(z.object({ min: z.number(), max: z.number().nullable(), level: z.string() }).strict()),
    verificationStatus: z.enum(['verified', 'unverified', 'pending_human_review']),
    offlineSource: z.string(),
  })
  .strict();

export const AipdContentSchema = z
  .object({
    id: z.literal('aipd-screening-v1'),
    version: z.string(),
    mandatoryList: z.array(z.object({ id: z.string(), question: z.string(), source: z.string().url(), status: z.string() }).strict()),
    exemptionList: z.array(z.object({ id: z.string(), question: z.string(), source: z.string().url(), status: z.string() }).strict()),
    criteria: z.array(z.object({ id: z.string(), label: z.string(), labelEn: z.string().optional(), article: z.string() }).strict()),
    sources: z.array(ContentItemSchema),
  })
  .strict();

const LocalizedTextSchema = z.object({ fr: z.string().min(1), en: z.string().min(1) }).strict();
const VerificationStatusSchema = z.enum(['verified', 'unverified', 'pending_human_review']);
const VerificationNoteSchema = z.string().min(1);

export const FieldHelpLayerSchema = z.object({
  question: z.string().min(1),
  term: z.string().min(1),
  article: z.string().min(1),
  explanation: z.string().min(1),
  example: z.string().min(1),
  counterexample: z.string().min(1),
  control: z.object({ kind: z.string().min(1), text: z.string().min(1), article: z.string().min(1) }).strict().optional(),
}).strict();
export type FieldHelpLayer = z.infer<typeof FieldHelpLayerSchema>;

export const FieldHelpContentSchema = z.object({
  version: z.string().min(1),
  fields: z.record(z.string(), z.object({ fr: FieldHelpLayerSchema, en: FieldHelpLayerSchema }).strict()),
}).strict();

export const RetentionContentSchema = ContentItemSchema.extend({
  note: z.string().min(1),
  entries: z.array(ContentItemSchema.extend({
    category: LocalizedTextSchema,
    duration: LocalizedTextSchema,
    phase: z.string().min(1),
    legalReference: z.string().min(1),
    verificationNote: VerificationNoteSchema,
  }).strict()),
}).strict();

const NotificationCoreSchema = ContentItemSchema.extend({
  article: z.string().min(1),
  fr: z.string().min(1),
  astreeFields: z.array(z.string().min(1)),
  verificationNote: VerificationNoteSchema,
}).strict();
const NotificationFieldSchema = ContentItemSchema.omit({ id: true }).extend({
  astreeField: z.string().min(1),
  cnilFormField: z.string().min(1),
  article: z.string().min(1),
  required: z.boolean(),
  scope: z.string().min(1),
  verificationNote: VerificationNoteSchema,
}).strict();
export const CnilNotificationMapSchema = ContentItemSchema.extend({
  formLanguage: LangSchema,
  formUrl: z.string().url(),
  note: z.string().min(1),
  art33_3Core: z.array(NotificationCoreSchema),
  fields: z.array(NotificationFieldSchema),
}).strict();

const RegisterColumnSchema = ContentItemSchema.extend({
  column: z.string().min(1),
  columnEn: z.string().min(1),
  astreeField: z.string().min(1),
  path: z.string().optional(),
  scope: z.string().min(1),
  article: z.string().min(1),
  required: z.boolean(),
  verificationNote: VerificationNoteSchema,
}).strict();
const RegisterSchema = ContentItemSchema.extend({
  article: z.string().min(1),
  label: LocalizedTextSchema,
  verificationNote: VerificationNoteSchema,
  columns: z.array(RegisterColumnSchema),
}).strict();
export const RegisterModelSchema = ContentItemSchema.extend({
  modelUrl: z.string().url(),
  note: z.string().min(1),
  registers: z.array(RegisterSchema),
}).strict();

export const VerificationNotesSchema = z.object({
  id: z.string().min(1),
  version: z.string().min(1),
  consultedAt: CivilDateSchema,
  language: LangSchema,
  note: z.string().min(1),
  entries: z.array(z.object({
    target: z.string().min(1),
    status: VerificationStatusSchema,
    note: VerificationNoteSchema,
  }).strict()),
}).strict();
