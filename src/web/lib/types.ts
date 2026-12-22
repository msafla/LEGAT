/**
 * Web-side DTO types.
 *
 * Domain payloads (organisations, parties, records, breaches, obligations,
 * definitions, proposals…) are imported from `src/shared`, which is the
 * contract shared with the API and MCP surfaces. The types below mirror the
 * response envelopes assembled by the server (dashboard, API keys,
 * notifications, alerts, DPIA screenings, retention candidates) that are not
 * part of the shared schemas.
 */
import type {
  AuditEvent,
  EventDto,
  Guidance,
  Lang,
} from '../../shared/core';
import type {
  AccountDto,
  ApiScopeSchema,
  BreachDto,
  CnilNotificationInput,
  ControllerRecordDto,
  DpiaCriterion,
  DpiaScreeningInput,
  ObligationDto,
  ObligationOverrideInputSchema,
  ProcessorAlertInput,
  ProcessorRecordDto,
  ProposalDto,
  RecordStatus,
  SeverityLevel,
} from '../../shared/gdpr';
import type { InstanceSettings, OrganisationDto, PartyDto } from '../../shared/schemas';
import type { z } from 'zod';

export type { AuditEvent, EventDto, Guidance, Lang, SeverityLevel };
export type {
  BreachDto,
  ControllerRecordDto,
  ObligationDto,
  ProcessorRecordDto,
  ProposalDto,
  RecordStatus,
};
export type { InstanceSettings, OrganisationDto, PartyDto };

/** Inferred from the shared schemas (no type alias is exported there). */
export type ApiScope = z.infer<typeof ApiScopeSchema>;
export type ObligationOverrideInput = z.infer<typeof ObligationOverrideInputSchema>;

/** Cursor-paginated envelope returned by list endpoints. */
export type Page<T> = {
  items: T[];
  nextCursor: string | null;
};

export type AccountPage = Page<AccountDto> & { total: number };

export type RecordKind = 'controller' | 'processor';
export type RecordDto = ControllerRecordDto | ProcessorRecordDto;

/** Record reference carrying what a person needs to recognise and open it. */
export type DashboardRecordRef = { id: string; kind: RecordKind; name: string | null };

export type DashboardSection =
  | 'breaches'
  | 'controllerRecords'
  | 'processorRecords'
  | 'obligations'
  | 'proposals'
  | 'keys'
  | 'retention';

/** Mirrors src/server/core/dashboard.ts getDashboard() result. */
export type DashboardOrgRow = {
  orgId: string;
  organisationName: string;
  /** Sections the current identity may not read: hidden, not shown as zero. */
  hiddenSections: DashboardSection[];
  openBreaches: Array<{
    id: string;
    description: string | null;
    awarenessAt: string | null;
    controllerDeadline: string | null;
    cnilNotifiedAt: string | null;
    processorDeadlines: BreachDto['processorDeadlines'];
    severity: string | null;
    score: number | null;
  }>;
  obligationAlerts: Array<{ obligation: string; label: string; article: string; alert: string }>;
  recordsToReview: DashboardRecordRef[];
  aiValidatedUnreviewed: DashboardRecordRef[];
  dpiaRequiredUnreferenced: string[];
  pendingProposals: number;
  expiringKeys: Array<{ id: string; label: string; expiresAt: string }>;
  retentionCandidates: RetentionCandidate[];
  completeness: Array<DashboardRecordRef & { missing: number; score: number }>;
  /** null when the register is empty. */
  registerCompleteness: number | null;
};

export type DashboardDto = {
  generatedAt: string;
  contentVersion: string;
  organisations: DashboardOrgRow[];
  totals: {
    organisations: number;
    openBreaches: number;
    obligationAlerts: number;
    recordsToReview: number;
    aiValidatedUnreviewed: number;
    pendingProposals: number;
    retentionCandidates: number;
  };
};

/** Mirrors src/server/core/api-keys.ts ApiKeyDto. */
export type ApiKeyDto = {
  id: string;
  label: string;
  type: 'integration' | 'assistant_ai';
  prefix: string;
  lastFour: string;
  scopes: string[];
  orgIds: string[];
  modes: Array<{ scope: string; mode: 'direct' | 'approval'; location?: 'assistant_or_astree' | 'astree_only' }>;
  expiresAt: string;
  revokedAt: string | null;
  lastUsedAt: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
};

export type ApiKeyCreated = {
  secret: string;
  key: ApiKeyDto;
};

/** Mirrors src/server/modules/gdpr/notifications.ts CnilNotificationDto. */
export type CnilNotificationDto = {
  id: string;
  orgId: string;
  breachId: string;
  parentId: string | null;
  revision: number;
  type: 'initial' | 'complementary' | 'complete';
  status: 'draft' | 'ready' | 'sent';
  data: CnilNotificationInput;
  guidance: Guidance;
  ready: boolean;
  sentAt: string | null;
  cnilNumber: string | null;
  createdAt: string;
  updatedAt: string;
};

/** Mirrors src/server/modules/gdpr/alerts.ts ProcessorAlertDto. */
export type ProcessorAlertDto = {
  id: string;
  orgId: string;
  breachId: string;
  clientId: string;
  language: Lang;
  version: number;
  status: 'draft' | 'ready' | 'sent';
  content: ProcessorAlertInput;
  sentAt: string | null;
  sendMethod: string | null;
  acknowledgementAt: string | null;
  revision: number;
  createdAt: string;
  updatedAt: string;
};

/** Mirrors src/server/modules/gdpr/dpia.ts DpiaDto. */
export type DpiaDto = DpiaScreeningInput & {
  id: string;
  orgId: string;
  recordId: string;
  revision: number;
  conclusion: 'required' | 'not_required' | 'to_assess' | 'not_required_a_priori';
  criteria: DpiaCriterion[];
  trace: string[];
  contentVersion: string;
  createdAt: string;
  updatedAt: string;
};

/** Mirrors src/server/core/retention.ts RetentionCandidate. */
export type RetentionCandidate = {
  entityType: 'controller_record' | 'processor_record' | 'breach';
  entityId: string;
  closedAt: string;
  eraseAfter: string;
  label?: string;
};

/**
 * Search result item. The exact item shape is owned by the server; the web
 * client renders defensively from these optional fields.
 */
export type SearchResultItem = {
  type?: string;
  id?: string;
  orgId?: string;
  label?: string;
  title?: string;
  name?: string;
  description?: string;
  href?: string;
  [key: string]: unknown;
};

/** Mirrors listRecordVersions() in src/server/modules/gdpr/records.ts. */
export type RecordVersion = {
  version: number;
  data: unknown;
  validatedAt: string;
  validatedBy: string;
  aiValidated: boolean;
};

/** Mirrors listBreachEvents() in src/server/modules/gdpr/breaches.ts. */
export type BreachEvent = {
  id: string;
  at: string;
  kind: string;
  label: string;
  details: string;
};

/** Mirrors prepareAiPrompt() in src/server/imports/ai.ts. */
export type AiPrepareResult = {
  instruction: string;
  schema: unknown;
  guidance: Guidance;
  targetType: 'controller_record' | 'processor_record' | 'breach';
  targetId: string | null;
};

/** Mirrors pasteAiResponse() in src/server/imports/ai.ts. */
export type AiPasteResult = {
  target: unknown;
  status: 'draft';
  validated: false;
  differences: string[];
};

/** Local SQLite backup manifest; the secret key material is never included. */
export type BackupDto = {
  id: string;
  reason: string;
  createdAt: string;
  sha256: string;
  sizeBytes: number;
  schemaVersion: number;
};

/** Mirrors ImportPreview in src/server/imports/cnil.ts. */
export type RegisterImportIssue = { row: number; field?: string; message: string };
export type RegisterImportPreview = {
  status: 'preview';
  rows: Array<{ row: number; data: { name?: string }; errors: RegisterImportIssue[] }>;
  errors: RegisterImportIssue[];
  ignoredColumns: string[];
};
export type RegisterImportResult = { created: RecordDto[]; errors: RegisterImportIssue[] };

/** Mirrors previewOrganisationImport() in src/server/imports/organisation.ts. */
export type OrganisationImportReport = {
  status: 'preview' | 'draft' | 'rejected';
  source?: { organisationName: string; exportedAt: string };
  counts: Record<string, number>;
  issues: Array<{ section: string; field?: string; severity: 'info' | 'warning' | 'error'; code: string; message: string }>;
  ok?: boolean;
};
