import { z } from 'zod';
import {
  CivilDateSchema,
  GuidanceSchema,
  IdSchema,
  IsoDateTimeSchema,
  LangSchema,
  optionalMultiline,
  optionalText,
  requiredMultiline,
  requiredText,
} from './core';

/** PATCH payload: an omitted field is kept, `null` clears it. */
export type Clearable<T> = { [K in keyof T]?: T[K] | null };
function clearable<S extends z.ZodRawShape>(
  schema: z.ZodObject<S>,
  mandatory: ReadonlyArray<keyof S & string> = [],
): z.ZodType<Clearable<z.infer<z.ZodObject<S>>>> {
  const shape = Object.fromEntries(
    Object.entries(schema.shape).map(([key, value]) => [
      key,
      mandatory.includes(key) ? (value as z.ZodType).optional() : (value as z.ZodType).nullable().optional(),
    ]),
  );
  return z.object(shape).strict() as unknown as z.ZodType<Clearable<z.infer<z.ZodObject<S>>>>;
}

/** Applies a clearable patch: `null` removes the stored value. */
export function applyPatch<T extends object>(stored: T, patch: Clearable<T>): T {
  return Object.fromEntries(
    Object.entries({ ...stored, ...patch }).filter(([, value]) => value !== null && value !== undefined),
  ) as T;
}

export const OrganisationRoleSchema = z.enum(['controller', 'processor']);
export const WorkforceBandSchema = z.enum(['lt10', '10_49', '50_249', '250_plus', 'unknown']);
export const VolumeBandSchema = z.enum(['lt100', '100_1000', '1000_10000', 'gt10000', 'unknown']);
export const LegalBasisSchema = z.enum([
  'consent',
  'contract',
  'legal_obligation',
  'vital_interests',
  'public_task',
  'legitimate_interest',
]);
export const RecordStatusSchema = z.enum(['draft', 'validated', 'revision', 'to_review', 'closed']);
export type RecordStatus = z.infer<typeof RecordStatusSchema>;
export const YesNoUnknownSchema = z.enum(['yes', 'no', 'unknown']);

export const DpoInputSchema = z
  .object({
    designated: z.boolean().optional(),
    mandatory: z.boolean().optional(),
    internal: z.boolean().optional(),
    name: optionalText(160),
    contact: optionalText(320),
    designationDate: CivilDateSchema.optional(),
    cnilDeclarationDate: CivilDateSchema.optional(),
    cnilDesignationNumber: optionalText(80),
    coordinatesPublished: z.boolean().optional(),
  })
  .strict();

export const RepresentativeInputSchema = z
  .object({
    name: optionalText(160),
    contact: optionalText(320),
    mandateDate: CivilDateSchema.optional(),
  })
  .strict();

export const OrganisationCreateSchema = z
  .object({
    name: requiredText(160),
    siren: optionalText(9),
    address: optionalMultiline(1000),
    country: optionalText(80),
    sector: optionalText(120),
    publicBody: z.boolean().optional(),
    establishedInEu: z.boolean().optional(),
    targetsPeopleInEu: z.boolean().optional(),
    workforceBand: WorkforceBandSchema.optional(),
    roles: z.array(OrganisationRoleSchema).min(1).max(2).optional(),
    exportLanguage: LangSchema.optional(),
    dpo: DpoInputSchema.optional(),
    representative: RepresentativeInputSchema.optional(),
    breachContact: optionalText(320),
    retentionYears: z.number().int().min(1).max(50).optional(),
    timezone: z.string().trim().min(1).max(64).optional(),
  })
  .strict();
export const OrganisationUpdateSchema = clearable(
  OrganisationCreateSchema.extend({ dpo: clearable(DpoInputSchema), representative: clearable(RepresentativeInputSchema) }),
  ['name'],
);
export type OrganisationInput = z.infer<typeof OrganisationCreateSchema>;
export type OrganisationPatch = Omit<Clearable<OrganisationInput>, 'dpo' | 'representative'> & {
  dpo?: Clearable<NonNullable<OrganisationInput['dpo']>> | null;
  representative?: Clearable<NonNullable<OrganisationInput['representative']>> | null;
};

export const OrganisationDtoSchema = OrganisationCreateSchema.extend({
  id: IdSchema,
  revision: z.number().int(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
}).strict();
export type OrganisationDto = z.infer<typeof OrganisationDtoSchema>;

export const PartyTypeSchema = z.enum([
  'processor',
  'subprocessor',
  'client',
  'recipient',
  'joint_controller',
]);
export const PartyCreateSchema = z
  .object({
    name: requiredText(160),
    country: optionalText(80),
    contact: optionalText(320),
    dataProtectionContact: optionalText(320),
    types: z.array(PartyTypeSchema).min(1).max(5),
    contractReference: optionalText(160),
    contractDate: CivilDateSchema.optional(),
    agreementReference: optionalText(160),
    agreementDate: CivilDateSchema.optional(),
    alertHours: z.number().int().min(0).max(720).nullable().optional(),
    language: LangSchema.optional(),
  })
  .strict();
export const PartyUpdateSchema = clearable(PartyCreateSchema, ['name', 'types']);
export type PartyInput = z.infer<typeof PartyCreateSchema>;
export const PartyDtoSchema = PartyCreateSchema.extend({
  id: IdSchema,
  orgId: IdSchema,
  revision: z.number().int(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
}).strict();
export type PartyDto = z.infer<typeof PartyDtoSchema>;

export const PurposeInputSchema = z
  .object({
    text: requiredText(500),
    legalBasis: LegalBasisSchema.optional(),
    legitimateInterest: optionalMultiline(2000),
    legalText: optionalText(500),
    coreActivity: z.boolean().optional(),
  })
  .strict();

export const DataCategoryInputSchema = z
  .object({
    name: requiredText(160),
    sensitive: z.boolean().optional(),
    article92Condition: optionalText(500),
    infraction: z.boolean().optional(),
    infractionBasis: optionalText(500),
  })
  .strict();

export const TransferInputSchema = z
  .object({
    country: requiredText(80),
    recipient: requiredText(160),
    guarantee: z.enum(['adequacy', 'scc', 'bcr', 'dpf', 'derogation_49', 'none']).optional(),
    guaranteeReference: optionalText(500),
  })
  .strict();

export const RetentionInputSchema = z
  .object({
    category: requiredText(160),
    activeDuration: requiredText(160),
    archiveDuration: optionalText(160),
    startPoint: optionalText(500),
    unlimited: z.boolean().optional(),
  })
  .strict();

export const ControllerRecordDataSchema = z
  .object({
    name: optionalText(160),
    jointControllerIds: z.array(IdSchema).max(50).optional(),
    purposes: z.array(PurposeInputSchema).max(100).optional(),
    dataSubjectCategories: z.array(requiredText(160)).max(100).optional(),
    vulnerablePeople: z.boolean().optional(),
    minors: z.boolean().optional(),
    volumeBand: VolumeBandSchema.optional(),
    dataCategories: z.array(DataCategoryInputSchema).max(100).optional(),
    source: z.enum(['person', 'third_party', 'public', 'mixed', 'unknown']).optional(),
    recipientNames: z.array(requiredText(160)).max(100).optional(),
    recipientIds: z.array(IdSchema).max(100).optional(),
    noRecipients: z.boolean().optional(),
    processorIds: z.array(IdSchema).max(100).optional(),
    transfers: z.array(TransferInputSchema).max(100).optional(),
    retentions: z.array(RetentionInputSchema).max(100).optional(),
    securityMeasures: z.array(requiredText(500)).max(100).optional(),
    reviewDate: CivilDateSchema.optional(),
    dpiaReference: optionalText(160),
    dpiaDate: CivilDateSchema.optional(),
    residualHighRisk: z.boolean().optional(),
    closedAt: CivilDateSchema.optional(),
  })
  .strict();
export type ControllerRecordData = z.infer<typeof ControllerRecordDataSchema>;

export const ControllerRecordPatchSchema = clearable(ControllerRecordDataSchema);

export const ControllerRecordDtoSchema = z
  .object({
    id: IdSchema,
    orgId: IdSchema,
    revision: z.number().int(),
    status: RecordStatusSchema,
    version: z.number().int(),
    data: ControllerRecordDataSchema,
    validatedData: ControllerRecordDataSchema.nullable(),
    aiValidated: z.boolean(),
    humanReviewed: z.boolean(),
    reviewDate: CivilDateSchema.nullable(),
    createdAt: IsoDateTimeSchema,
    updatedAt: IsoDateTimeSchema,
    guidance: GuidanceSchema,
  })
  .strict();
export type ControllerRecordDto = z.infer<typeof ControllerRecordDtoSchema>;

export const ProcessorRecordDataSchema = z
  .object({
    name: optionalText(160),
    clientId: IdSchema.optional(),
    clientDpo: optionalText(320),
    clientRepresentative: optionalText(320),
    processingCategories: z.array(requiredText(500)).max(100).optional(),
    subprocessorIds: z.array(IdSchema).max(100).optional(),
    authorizationType: z.enum(['general', 'specific']).optional(),
    authorizationDate: CivilDateSchema.optional(),
    transfers: z.array(TransferInputSchema).max(100).optional(),
    securityMeasures: z.array(requiredText(500)).max(100).optional(),
    contractReference: optionalText(160),
    contractDate: CivilDateSchema.optional(),
    article283Clauses: z.array(z.string().max(80)).max(30).optional(),
    alertHours: z.number().int().min(0).max(720).nullable().optional(),
    reviewDate: CivilDateSchema.optional(),
    closedAt: CivilDateSchema.optional(),
  })
  .strict();
export type ProcessorRecordData = z.infer<typeof ProcessorRecordDataSchema>;
export const ProcessorRecordPatchSchema = clearable(ProcessorRecordDataSchema);

export const ProcessorRecordDtoSchema = z
  .object({
    id: IdSchema,
    orgId: IdSchema,
    revision: z.number().int(),
    status: RecordStatusSchema,
    version: z.number().int(),
    data: ProcessorRecordDataSchema,
    validatedData: ProcessorRecordDataSchema.nullable(),
    aiValidated: z.boolean(),
    humanReviewed: z.boolean(),
    reviewDate: CivilDateSchema.nullable(),
    createdAt: IsoDateTimeSchema,
    updatedAt: IsoDateTimeSchema,
    guidance: GuidanceSchema,
  })
  .strict();
export type ProcessorRecordDto = z.infer<typeof ProcessorRecordDtoSchema>;

export const DpiaCriterionSchema = z.enum([
  'evaluation_scoring',
  'automated_decision',
  'systematic_monitoring',
  'sensitive_data',
  'large_scale',
  'data_matching',
  'vulnerable_people',
  'innovative_technology',
  'prevents_right_or_service',
]);
export type DpiaCriterion = z.infer<typeof DpiaCriterionSchema>;
export const DpiaConclusionSchema = z.enum(['required', 'not_required', 'to_assess', 'not_required_a_priori']);
export const DpiaScreeningInputSchema = z
  .object({
    mandatoryListType: z.boolean().optional(),
    article35_3: z.boolean().optional(),
    exemptionListType: z.boolean().optional(),
    criteria: z.array(DpiaCriterionSchema).max(9).optional(),
    confirmed: z.boolean().optional(),
    dpiaReference: optionalText(160),
    dpiaDate: CivilDateSchema.optional(),
    residualHighRisk: z.boolean().optional(),
    reviewDate: CivilDateSchema.optional(),
  })
  .strict();
export type DpiaScreeningInput = z.infer<typeof DpiaScreeningInputSchema>;
export const DpiaScreeningDtoSchema = DpiaScreeningInputSchema.extend({
  id: IdSchema,
  orgId: IdSchema,
  recordId: IdSchema,
  revision: z.number().int(),
  conclusion: DpiaConclusionSchema,
  trace: z.array(z.string()),
  contentVersion: z.string(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
}).strict();
export type DpiaScreeningDto = z.infer<typeof DpiaScreeningDtoSchema>;

export const BreachNatureSchema = z.enum(['confidentiality', 'integrity', 'availability']);
export const BreachCircumstanceSchema = z.enum([
  'lost_equipment',
  'unwanted_publication',
  'wrong_recipient',
  'hacking',
  'malware',
  'internal_error',
  'other',
]);
export const DpcCategorySchema = z.enum(['simple', 'behavioral', 'financial', 'sensitive']);
export const EiLevelSchema = z.enum(['negligible', 'limited', 'significant', 'maximum']);
export const CbValueSchema = z.union([z.literal(0), z.literal(0.25), z.literal(0.5)]);
export const SeverityLevelSchema = z.enum(['low', 'medium', 'high', 'very_high']);
export type SeverityLevel = z.infer<typeof SeverityLevelSchema>;

export const BreachDataSchema = z
  .object({
    awarenessAt: IsoDateTimeSchema.optional(),
    importedFromAlert: z.boolean().optional(),
    sourceAlertId: optionalText(80),
    detectionMode: optionalText(160),
    description: optionalMultiline(4000),
    detectedBy: optionalText(160),
    startedAt: IsoDateTimeSchema.optional(),
    endedAt: IsoDateTimeSchema.optional(),
    ongoing: z.boolean().optional(),
    controllerRecordIds: z.array(IdSchema).max(100).optional(),
    processorRecordIds: z.array(IdSchema).max(100).optional(),
    nature: z.array(BreachNatureSchema).max(3).optional(),
    circumstances: z.array(BreachCircumstanceSchema).max(20).optional(),
    origin: z.enum(['internal', 'external', 'unknown']).optional(),
    originIntent: z.enum(['accidental', 'malicious', 'unknown']).optional(),
    affectedPeopleCount: z.number().int().min(0).max(1_000_000_000).optional(),
    affectedRecordCount: z.number().int().min(0).max(1_000_000_000).optional(),
    clientCounts: z
      .array(
        z
          .object({
            clientId: IdSchema,
            people: z.number().int().min(0).max(1_000_000_000),
            records: z.number().int().min(0).max(1_000_000_000),
          })
          .strict(),
      )
      .max(100)
      .optional(),
    otherMemberStates: z.array(requiredText(80)).max(30).optional(),
    dpcCategory: DpcCategorySchema.optional(),
    dpcCategories: z.array(DpcCategorySchema).max(4).optional(),
    dpcScore: z.number().min(1).max(4).optional(),
    dpcAdjustmentJustification: optionalMultiline(2000),
    eiLevel: EiLevelSchema.optional(),
    eiLevels: z.array(EiLevelSchema).max(4).optional(),
    cbConfidentiality: CbValueSchema.optional(),
    cbIntegrity: CbValueSchema.optional(),
    cbAvailability: CbValueSchema.optional(),
    maliciousIntent: z.boolean().optional(),
    severityOverride: SeverityLevelSchema.optional(),
    severityJustification: optionalMultiline(2000),
    notifyCnil: z.boolean().optional(),
    notificationJustification: optionalMultiline(4000),
    lateNotificationReason: optionalMultiline(2000),
    communicateToPeople: z.boolean().optional(),
    communicationJustification: optionalMultiline(4000),
    communicationExceptions: z.array(z.enum(['unintelligible', 'risk_removed', 'disproportionate_effort'])).max(3).optional(),
    unintelligibleData: z.boolean().optional(),
    consequences: optionalMultiline(4000),
    measuresTaken: optionalMultiline(4000),
    measuresPlanned: optionalMultiline(4000),
    status: z.enum(['open', 'closed']).optional(),
    closedAt: IsoDateTimeSchema.optional(),
    closureReason: optionalMultiline(2000),
  })
  .strict();
export type BreachData = z.infer<typeof BreachDataSchema>;
export const BreachPatchSchema = clearable(BreachDataSchema);

export const BreachEvaluationSchema = z
  .object({
    dpc: z.number().min(1).max(4),
    ei: z.number().min(0.25).max(1),
    cb: z.number().min(0).max(2),
    score: z.number().min(0),
    level: SeverityLevelSchema,
    flags: z.array(z.enum(['over_100_people', 'unintelligible_data'])),
    formula: z.string(),
    source: z.string(),
  })
  .strict();
export type BreachEvaluation = z.infer<typeof BreachEvaluationSchema>;

export const BreachDtoSchema = z
  .object({
    id: IdSchema,
    orgId: IdSchema,
    revision: z.number().int(),
    data: BreachDataSchema,
    evaluation: BreachEvaluationSchema.nullable(),
    controllerDeadline: IsoDateTimeSchema.nullable(),
    processorDeadlines: z.array(
      z
        .object({
          clientId: IdSchema,
          deadline: IsoDateTimeSchema.nullable(),
          hours: z.number().nullable(),
          // Optional so documents exported before these fields remain valid.
          clientName: z.string().optional(),
          alertedAt: IsoDateTimeSchema.nullable().optional(),
        })
        .strict(),
    ),
    /** Earliest recorded CNIL notification: once set, the 72 h countdown is met. */
    cnilNotifiedAt: IsoDateTimeSchema.nullable().optional(),
    createdAt: IsoDateTimeSchema,
    updatedAt: IsoDateTimeSchema,
    guidance: GuidanceSchema,
  })
  .strict();
export type BreachDto = z.infer<typeof BreachDtoSchema>;

export const BreachEventInputSchema = z
  .object({
    at: IsoDateTimeSchema.optional(),
    label: requiredText(500),
    details: optionalMultiline(4000),
  })
  .strict();

export const CnilNotificationInputSchema = z
  .object({
    type: z.enum(['initial', 'complementary', 'complete']).optional(),
    organizationIdentity: optionalText(500),
    sector: optionalText(160),
    nature: optionalMultiline(4000),
    peopleCategories: optionalMultiline(4000),
    peopleCount: z.number().int().min(0).optional(),
    recordCategories: optionalMultiline(4000),
    recordCount: z.number().int().min(0).optional(),
    contactName: optionalText(160),
    contactDetails: optionalText(500),
    likelyConsequences: optionalMultiline(4000),
    measures: optionalMultiline(4000),
    startedAt: IsoDateTimeSchema.optional(),
    endedAt: IsoDateTimeSchema.optional(),
    awarenessAt: IsoDateTimeSchema.optional(),
    circumstances: optionalMultiline(4000),
    origin: optionalText(500),
    processorInvolved: optionalText(500),
    otherMemberStatesExplanation: optionalMultiline(4000),
    communicationStatus: z.enum(['done', 'planned', 'not_done']).optional(),
    communicationJustification: optionalMultiline(4000),
    lateReason: optionalMultiline(2000),
    sentAt: IsoDateTimeSchema.optional(),
    cnilNumber: optionalText(160),
    parentId: IdSchema.optional(),
  })
  .strict();
export type CnilNotificationInput = z.infer<typeof CnilNotificationInputSchema>;
export const CnilNotificationPatchSchema = clearable(CnilNotificationInputSchema);

export const ProcessorAlertInputSchema = z
  .object({
    clientId: IdSchema,
    language: LangSchema.optional(),
    processorIdentity: optionalText(500),
    followUpContact: optionalText(500),
    processingAndContract: optionalMultiline(4000),
    awarenessAt: IsoDateTimeSchema.optional(),
    description: optionalMultiline(4000),
    nature: optionalMultiline(4000),
    circumstances: optionalMultiline(4000),
    dataCategories: optionalMultiline(4000),
    peopleCategories: optionalMultiline(4000),
    peopleCount: z.number().int().min(0).optional(),
    recordCount: z.number().int().min(0).optional(),
    likelyConsequences: optionalMultiline(4000),
    measuresTaken: optionalMultiline(4000),
    subprocessors: optionalMultiline(4000),
    unknownElements: optionalMultiline(4000),
    nextComplementAt: IsoDateTimeSchema.optional(),
    sentAt: IsoDateTimeSchema.optional(),
    sendMethod: optionalText(160),
    acknowledgementAt: IsoDateTimeSchema.optional(),
  })
  .strict();
export type ProcessorAlertInput = z.infer<typeof ProcessorAlertInputSchema>;

export const ObligationOverrideInputSchema = z
  .object({
    obligation: requiredText(80),
    justification: requiredMultiline(4000),
  })
  .strict();

export const ObligationDtoSchema = z
  .object({
    id: z.string(),
    label: z.string(),
    article: z.string(),
    status: z.enum(['applicable', 'not_applicable', 'to_verify']),
    reasoning: z.string(),
    alerts: z.array(z.string()),
    overridden: z.boolean(),
    override: z
      .object({
        justification: z.string(),
        author: z.string(),
        at: IsoDateTimeSchema,
        revision: z.number().int(),
      })
      .strict()
      .optional(),
  })
  .strict();
export type ObligationDto = z.infer<typeof ObligationDtoSchema>;

export const MembershipRoleSchema = z.enum(['reader', 'writer', 'validator', 'org_admin']);
export type MembershipRole = z.infer<typeof MembershipRoleSchema>;

export const MemberCreateSchema = z
  .object({
    userId: IdSchema.optional(),
    subject: z.string().trim().min(1).max(320).optional(),
    provider: z.enum(['ldap', 'oidc', 'local']).optional(),
    displayName: z.string().trim().min(1).max(160).optional(),
    email: z.string().trim().email().max(320).optional(),
    role: MembershipRoleSchema,
  })
  .strict()
  .refine((value) => Boolean(value.userId) !== Boolean(value.subject), {
    message: 'Exactly one of userId or subject is required',
  })
  .refine((value) => !value.subject || Boolean(value.provider), {
    message: 'provider is required when subject is given',
  })
  .refine((value) => !value.subject || Boolean(value.displayName), {
    message: 'displayName is required when provisioning a user by subject',
  })
  .refine((value) => !value.userId || (!value.provider && !value.displayName && !value.email), {
    message: 'provider, displayName and email only apply when provisioning by subject',
  });
export type MemberCreate = z.infer<typeof MemberCreateSchema>;

export const MemberUpdateSchema = z.object({ role: MembershipRoleSchema }).strict();
export type MemberUpdate = z.infer<typeof MemberUpdateSchema>;

export const MemberDtoSchema = z
  .object({
    id: IdSchema,
    orgId: IdSchema,
    userId: IdSchema,
    subject: z.string().trim().min(1).max(320),
    displayName: z.string().trim().min(1).max(160),
    email: z.string().trim().email().max(320).nullable(),
    provider: z.string().trim().min(1).max(40),
    role: MembershipRoleSchema,
    revision: z.number().int().min(1),
    createdAt: IsoDateTimeSchema,
    updatedAt: IsoDateTimeSchema,
  })
  .strict();
export type MemberDto = z.infer<typeof MemberDtoSchema>;

export const AccountDtoSchema = z
  .object({
    id: IdSchema,
    subject: z.string().trim().min(1).max(320),
    displayName: z.string().trim().min(1).max(160),
    email: z.string().trim().email().max(320).nullable(),
    provider: z.string().trim().min(1).max(40),
    disabled: z.boolean(),
    instanceAdmin: z.boolean(),
    activeSessions: z.number().int().min(0),
    revision: z.number().int().min(1),
    createdAt: IsoDateTimeSchema,
    updatedAt: IsoDateTimeSchema,
  })
  .strict();
export type AccountDto = z.infer<typeof AccountDtoSchema>;

export const AccountUpdateSchema = z.object({ disabled: z.boolean() }).strict();
export type AccountUpdate = z.infer<typeof AccountUpdateSchema>;

export const AccountQuerySchema = z
  .object({
    cursor: z.string().max(80).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    search: z.string().trim().max(200).optional(),
  })
  .strict();
export type AccountQuery = z.infer<typeof AccountQuerySchema>;

export const AccountRevokeSessionsResultSchema = z
  .object({
    account: AccountDtoSchema,
    revokedSessions: z.number().int().min(0),
  })
  .strict();
export type AccountRevokeSessionsResult = z.infer<typeof AccountRevokeSessionsResultSchema>;

export const ApiKeyTypeSchema = z.enum(['integration', 'assistant_ai']);
export const ApiScopeSchema = z.enum([
  'organisations:read',
  'organisations:write',
  'parties:read',
  'parties:write',
  'controller_records:read',
  'controller_records:write',
  'controller_records:validate',
  'controller_records:close',
  'processor_records:read',
  'processor_records:write',
  'processor_records:validate',
  'processor_records:close',
  'breaches:read',
  'breaches:write',
  'breaches:close',
  'cnil_notifications:prepare',
  'cnil_notifications:record',
  'processor_alerts:prepare',
  'processor_alerts:record',
  'obligations:read',
  'obligations:override',
  'dpia_screening:read',
  'dpia_screening:write',
  'definitions:read',
  'exports:pdf',
  'exports:csv',
  'exports:json',
  'imports:write',
  'retention:read',
  'events:read',
  'audit:read',
  'proposals:read',
  'proposals:approve',
  'members:read',
  'members:write',
  'accounts:read',
  'accounts:write',
  'keys:manage',
  'backups:create',
  'backups:restore',
]);
export const ApiKeyModeSchema = z
  .object({
    scope: ApiScopeSchema,
    mode: z.enum(['direct', 'approval']),
    location: z.enum(['assistant_or_astree', 'astree_only']).optional(),
  })
  .strict();
export const ApiKeyCreateSchema = z
  .object({
    label: requiredText(120),
    type: ApiKeyTypeSchema,
    scopes: z.array(ApiScopeSchema).min(1).max(100),
    orgIds: z.array(IdSchema).min(1).max(100),
    expiresAt: IsoDateTimeSchema.optional(),
    modes: z.array(ApiKeyModeSchema).max(100).optional(),
  })
  .strict();
export type ApiKeyCreate = z.infer<typeof ApiKeyCreateSchema>;

export const ProposalDtoSchema = z
  .object({
    id: IdSchema,
    orgId: IdSchema.nullable(),
    keyId: IdSchema,
    scope: ApiScopeSchema,
    operation: z.string(),
    summary: z.string(),
    diff: z.unknown(),
    warnings: z.array(z.string()),
    baseRevision: z.number().int(),
    location: z.enum(['assistant', 'astree']),
    state: z.enum(['pending', 'applied', 'rejected', 'expired']),
    expiresAt: IsoDateTimeSchema,
    createdAt: IsoDateTimeSchema,
  })
  .strict();
export type ProposalDto = z.infer<typeof ProposalDtoSchema>;

export const DefinitionDtoSchema = z
  .object({
    id: z.string(),
    term: z.string(),
    language: LangSchema,
    legalDefinition: z.string(),
    article: z.string(),
    source: z.string().url(),
    simpleExplanation: z.string(),
    example: z.string(),
    counterexample: z.string(),
    relatedTerms: z.array(z.string()),
    fields: z.array(z.string()),
    version: z.string(),
    consultedAt: CivilDateSchema,
  })
  .strict();
export type DefinitionDto = z.infer<typeof DefinitionDtoSchema>;

export const AiPasteInputSchema = z
  .object({
    targetType: z.enum(['controller_record', 'processor_record', 'breach']),
    targetId: IdSchema.optional(),
    json: z.string().min(2).max(1_000_000),
  })
  .strict();
export type AiPasteInput = z.infer<typeof AiPasteInputSchema>;

export const ProcessorAlertPackageSchema = z
  .object({
    schema: z.literal('astree.processor-alert/v1'),
    id: IdSchema,
    orgId: IdSchema,
    clientId: IdSchema,
    createdAt: IsoDateTimeSchema,
    content: ProcessorAlertInputSchema,
  })
  .strict();
export type ProcessorAlertPackage = z.infer<typeof ProcessorAlertPackageSchema>;
