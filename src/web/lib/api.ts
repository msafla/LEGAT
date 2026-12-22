/**
 * LEGAT web API client — the single HTTP pipeline of the interface.
 *
 * Contract metadata in `openapi-catalog.generated.ts` is generated from the
 * same operation catalog as the OpenAPI 3.1 document served by
 * `GET /api/v1/openapi.json` (which the server builds from its zod schemas).
 * The UI-friendly aliases below are thin adapters over that contract; run
 * `npm run generate:api` after changing an operation. The typed operation
 * functions of `api` are derived through `defineOperation`. Runtime requests
 * all pass through the single `request()` function, which enforces the security
 * contract (SPEC §16, §25):
 *
 * - `credentials: 'same-origin'` (session cookie, mono-user default),
 * - `Accept-Language` driven by the interface language (FR/EN problem+json),
 * - `X-Astree-Request: 1` and a JSON content type on every mutation,
 * - `If-Match: "<revision>"` optimistic concurrency on updates (428/412),
 * - `Idempotency-Key` on creations,
 * - RFC 9457 `application/problem+json` error parsing into `ApiError`.
 *
 * Paths are expressed under `/api/v1`, which the server rewrites to its
 * internal `/api` routes (src/server/http/versioning.ts). Browser-only
 * operations (purge, organisation deletion — SPEC §16.2) live under
 * `/internal/ui` and are flagged `absolute`.
 */
import type {
  AuditEvent,
  EventDto,
  Guidance,
  Lang,
  PageQuery,
} from '../../shared/core';
import type {
  AccountDto,
  AccountQuery,
  AccountRevokeSessionsResult,
  AccountUpdate,
  ApiKeyCreate,
  BreachData,
  BreachDto,
  CnilNotificationInput,
  ControllerRecordData,
  DpiaScreeningInput,
  MemberCreate,
  MemberDto,
  MemberUpdate,
  ObligationDto,
  OrganisationInput,
  PartyInput,
  ProcessorAlertInput,
  ProcessorAlertPackage,
  ProcessorRecordData,
  ProposalDto,
} from '../../shared/gdpr';
import type {
  DefinitionDto,
  InstanceSettings,
  InstanceSettingsInput,
  OrganisationDto,
  PartyDto,
} from '../../shared/schemas';
import type {
  AccountPage,
  AiPasteResult,
  AiPrepareResult,
  ApiKeyCreated,
  BackupDto,
  ApiKeyDto,
  BreachEvent,
  CnilNotificationDto,
  DashboardDto,
  DpiaDto,
  ObligationOverrideInput,
  Page,
  ProcessorAlertDto,
  RecordDto,
  OrganisationImportReport,
  RegisterImportPreview,
  RegisterImportResult,
  RecordKind,
  RecordVersion,
  RetentionCandidate,
  SearchResultItem,
} from './types';

import { contractOperations } from './openapi-catalog.generated';

/** Generated contract metadata, exported for UI tooling and parity checks. */
export const contractCatalog = contractOperations;

const BASE = '/api/v1';

/* ------------------------------------------------------------------------- */
/* Errors                                                                    */
/* ------------------------------------------------------------------------- */

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly title: string;
  readonly fields: Record<string, string[]>;

  constructor(status: number, code: string, title: string, fields: Record<string, string[]> = {}) {
    super(title);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.title = title;
    this.fields = fields;
  }
}

/** 412 — the revision supplied in If-Match no longer matches. */
export class RevisionConflictError extends ApiError {
  constructor(title: string) {
    super(412, 'precondition_failed', title);
    this.name = 'RevisionConflictError';
  }
}

/** 428 — a mutation was attempted without If-Match. */
export class PreconditionRequiredError extends ApiError {
  constructor(title: string) {
    super(428, 'precondition_required', title);
    this.name = 'PreconditionRequiredError';
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

/* ------------------------------------------------------------------------- */
/* Language + server clock                                                   */
/* ------------------------------------------------------------------------- */

let currentLang: Lang = 'fr';

/** Called by the i18n provider whenever the interface language changes. */
export function setApiLanguage(lang: Lang): void {
  currentLang = lang;
}

let lastServerTime: number | null = null;
let lastServerOffset: number | null = null;
let serverClockFrozen = false;

/**
 * Best-effort server clock, read from the `X-Astree-Server-Time` response
 * header (with `Date` as a compatibility fallback). A normal clock is stored
 * as an offset so countdowns keep ticking; an explicitly frozen injectable
 * clock is stored as an absolute instant so demo countdowns stay frozen.
 */
export function getServerNow(at: number = Date.now()): number {
  if (serverClockFrozen && lastServerTime !== null) return lastServerTime;
  return at + (lastServerOffset ?? 0);
}

/* ------------------------------------------------------------------------- */
/* UI aliases over the generated OpenAPI operation catalog                   */
/* ------------------------------------------------------------------------- */

type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

type CatalogEntry = {
  readonly method: HttpMethod;
  readonly path: string;
  /** Mutation: sends X-Astree-Request: 1 + JSON content type. */
  readonly mutation?: boolean;
  /** Creation: accepts an Idempotency-Key. */
  readonly create?: boolean;
  /** List endpoint: response normalized to Page<T> (array or {items}). */
  readonly list?: boolean;
  /** Endpoint returning a plain array (normalized from {items} too). */
  readonly array?: boolean;
  /** Path is absolute (browser-only /internal/ui routes, SPEC §16.2). */
  readonly absolute?: boolean;
};

export const catalog = {
  authConfig: { method: 'GET', path: '/auth/config' },
  authMe: { method: 'GET', path: '/auth/me' },
  authLogin: { method: 'POST', path: '/auth/login', mutation: true },
  authLogout: { method: 'POST', path: '/auth/logout', mutation: true },

  getInstance: { method: 'GET', path: '/instance' },
  updateInstance: { method: 'PUT', path: '/instance', mutation: true },
  listAccounts: { method: 'GET', path: '/accounts' },
  updateAccount: { method: 'PATCH', path: '/accounts/:accountId', mutation: true },
  revokeAccountSessions: { method: 'POST', path: '/accounts/:accountId/sessions/revoke', mutation: true },
  getContentVersion: { method: 'GET', path: '/content/version' },

  listOrganisations: { method: 'GET', path: '/orgs', array: true },
  createOrganisation: { method: 'POST', path: '/orgs', mutation: true, create: true },
  getOrganisation: { method: 'GET', path: '/orgs/:orgId' },
  updateOrganisation: { method: 'PATCH', path: '/orgs/:orgId', mutation: true },

  listMembers: { method: 'GET', path: '/orgs/:orgId/members', array: true },
  createMember: { method: 'POST', path: '/orgs/:orgId/members', mutation: true, create: true },
  updateMember: { method: 'PATCH', path: '/orgs/:orgId/members/:memberId', mutation: true },
  deleteMember: { method: 'DELETE', path: '/orgs/:orgId/members/:memberId', mutation: true },

  listParties: { method: 'GET', path: '/orgs/:orgId/parties', list: true },
  createParty: { method: 'POST', path: '/orgs/:orgId/parties', mutation: true, create: true },
  getParty: { method: 'GET', path: '/orgs/:orgId/parties/:partyId' },
  updateParty: { method: 'PATCH', path: '/orgs/:orgId/parties/:partyId', mutation: true },

  listRecords: { method: 'GET', path: '/orgs/:orgId/:kind', list: true },
  createRecord: { method: 'POST', path: '/orgs/:orgId/:kind', mutation: true, create: true },
  getRecord: { method: 'GET', path: '/orgs/:orgId/:kind/:recordId' },
  updateRecord: { method: 'PATCH', path: '/orgs/:orgId/:kind/:recordId', mutation: true },
  deleteRecord: { method: 'DELETE', path: '/orgs/:orgId/:kind/:recordId', mutation: true },
  recordAction: { method: 'POST', path: '/orgs/:orgId/:kind/:recordId/:action', mutation: true },
  getRecordGuidance: { method: 'GET', path: '/orgs/:orgId/:kind/:recordId/guidance' },
  listRecordVersions: { method: 'GET', path: '/orgs/:orgId/:kind/:recordId/versions', array: true },

  getDpia: { method: 'GET', path: '/orgs/:orgId/controller-records/:recordId/dpia' },
  putDpia: { method: 'PUT', path: '/orgs/:orgId/controller-records/:recordId/dpia', mutation: true },

  listObligations: { method: 'GET', path: '/orgs/:orgId/obligations', array: true },
  overrideObligation: {
    method: 'POST',
    path: '/orgs/:orgId/obligations/:obligationId/override',
    mutation: true,
    create: true,
  },

  clearObligationOverride: {
    method: 'DELETE',
    path: '/orgs/:orgId/obligations/:obligationId/override',
    mutation: true,
  },

  listBreaches: { method: 'GET', path: '/orgs/:orgId/breaches', list: true },
  createBreach: { method: 'POST', path: '/orgs/:orgId/breaches', mutation: true, create: true },
  getBreach: { method: 'GET', path: '/orgs/:orgId/breaches/:breachId' },
  updateBreach: { method: 'PATCH', path: '/orgs/:orgId/breaches/:breachId', mutation: true },
  getBreachGuidance: { method: 'GET', path: '/orgs/:orgId/breaches/:breachId/guidance' },
  listBreachEvents: { method: 'GET', path: '/orgs/:orgId/breaches/:breachId/events', array: true },
  addBreachEvent: { method: 'POST', path: '/orgs/:orgId/breaches/:breachId/events', mutation: true },
  closeBreach: { method: 'POST', path: '/orgs/:orgId/breaches/:breachId/close', mutation: true },
  reopenBreach: { method: 'POST', path: '/orgs/:orgId/breaches/:breachId/reopen', mutation: true },

  listNotifications: {
    method: 'GET',
    path: '/orgs/:orgId/breaches/:breachId/notifications',
    array: true,
  },
  createNotification: {
    method: 'POST',
    path: '/orgs/:orgId/breaches/:breachId/notifications',
    mutation: true,
    create: true,
  },
  getNotification: { method: 'GET', path: '/orgs/:orgId/notifications/:notificationId' },
  updateNotification: {
    method: 'PATCH',
    path: '/orgs/:orgId/notifications/:notificationId',
    mutation: true,
  },
  sendNotification: {
    method: 'POST',
    path: '/orgs/:orgId/notifications/:notificationId/send',
    mutation: true,
  },

  listAlerts: { method: 'GET', path: '/orgs/:orgId/breaches/:breachId/alerts', array: true },
  createAlert: {
    method: 'POST',
    path: '/orgs/:orgId/breaches/:breachId/alerts',
    mutation: true,
    create: true,
  },
  getAlert: { method: 'GET', path: '/orgs/:orgId/alerts/:alertId' },
  getAlertPackage: { method: 'GET', path: '/orgs/:orgId/alerts/:alertId/package' },
  sendAlert: { method: 'POST', path: '/orgs/:orgId/alerts/:alertId/send', mutation: true },
  importProcessorAlert: {
    method: 'POST',
    path: '/orgs/:orgId/imports/processor-alert',
    mutation: true,
    create: true,
  },

  importRegister: { method: 'POST', path: '/orgs/:orgId/imports/controller-records', mutation: true },
  importOrganisation: { method: 'POST', path: '/orgs/:orgId/imports/organisation', mutation: true, create: true },

  prepareAiPrompt: { method: 'POST', path: '/orgs/:orgId/ai/prepare', mutation: true },
  pasteAiResponse: { method: 'POST', path: '/orgs/:orgId/ai/paste', mutation: true, create: true },

  getDashboard: { method: 'GET', path: '/dashboard' },
  search: { method: 'GET', path: '/search', list: true },
  listDefinitions: { method: 'GET', path: '/definitions', array: true },
  getDefinition: { method: 'GET', path: '/definitions/:definitionId' },
  retentionCandidates: { method: 'GET', path: '/orgs/:orgId/retention/candidates', array: true },
  listAuditEvents: { method: 'GET', path: '/orgs/:orgId/audit-events', list: true },
  listEvents: { method: 'GET', path: '/events', list: true },

  listBackups: { method: 'GET', path: '/backups', list: true },
  createBackup: { method: 'POST', path: '/backups', mutation: true },
  restoreBackup: { method: 'POST', path: '/backups/:backupId/restore', mutation: true },

  listKeys: { method: 'GET', path: '/keys', array: true },
  createKey: { method: 'POST', path: '/keys', mutation: true, create: true },
  revokeKey: { method: 'POST', path: '/keys/:keyId/revoke', mutation: true },

  listProposals: { method: 'GET', path: '/proposals', array: true },
  approveProposal: { method: 'POST', path: '/proposals/:proposalId/approve', mutation: true },
  rejectProposal: { method: 'POST', path: '/proposals/:proposalId/reject', mutation: true },

  /* Browser-only operations (SPEC §16.2): interface only, never API/MCP. */
  purgeRetention: {
    method: 'POST',
    path: '/internal/ui/orgs/:orgId/retention/purge',
    mutation: true,
    absolute: true,
  },
  deleteOrganisation: {
    method: 'POST',
    path: '/internal/ui/orgs/:orgId/delete',
    mutation: true,
    absolute: true,
  },
} as const satisfies Record<string, CatalogEntry>;

export type OperationName = keyof typeof catalog;

/* ------------------------------------------------------------------------- */
/* Single request pipeline                                                   */
/* ------------------------------------------------------------------------- */

export type CallOptions = {
  path?: Record<string, string>;
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
  /** Current revision; sent as If-Match: "<revision>" on mutations. */
  revision?: number;
  /** Idempotency-Key for creations. */
  idempotencyKey?: string;
  signal?: AbortSignal;
};

function buildUrl(entry: CatalogEntry, options: CallOptions): string {
  let path = entry.path;
  for (const [key, value] of Object.entries(options.path ?? {})) {
    path = path.replace(`:${key}`, encodeURIComponent(value));
  }
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(options.query ?? {})) {
    if (value !== undefined && value !== '') params.set(key, String(value));
  }
  const queryString = params.toString();
  const base = entry.absolute ? '' : BASE;
  return `${base}${path}${queryString ? `?${queryString}` : ''}`;
}

function normalizePage<T>(value: unknown): Page<T> {
  if (Array.isArray(value)) return { items: value as T[], nextCursor: null };
  if (value && typeof value === 'object' && Array.isArray((value as Page<T>).items)) {
    const page = value as Page<T>;
    return { items: page.items, nextCursor: page.nextCursor ?? null };
  }
  return { items: [], nextCursor: null };
}

function normalizeArray<T>(value: unknown): T[] {
  if (Array.isArray(value)) return value as T[];
  return normalizePage<T>(value).items;
}

async function request<T>(entry: CatalogEntry, options: CallOptions = {}): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Accept-Language': currentLang,
  };
  if (entry.mutation) {
    headers['X-Astree-Request'] = '1';
    if (options.body !== undefined || entry.method !== 'DELETE') {
      headers['Content-Type'] = 'application/json';
    }
  }
  if (options.revision !== undefined) {
    headers['If-Match'] = `"${options.revision}"`;
  }
  if (entry.create && options.idempotencyKey) {
    headers['Idempotency-Key'] = options.idempotencyKey;
  }

  let response: Response;
  try {
    response = await fetch(buildUrl(entry, options), {
      method: entry.method,
      headers,
      credentials: 'same-origin',
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: options.signal,
    });
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === 'AbortError') throw cause;
    throw new ApiError(0, 'network_error', 'Network error — is the LEGAT server running?');
  }

  const serverTimeHeader = response.headers.get('x-astree-server-time');
  const timeHeader = serverTimeHeader ?? response.headers.get('date');
  if (timeHeader) {
    const parsed = Date.parse(timeHeader);
    if (!Number.isNaN(parsed)) {
      if (serverTimeHeader && response.headers.get('x-astree-clock-frozen') === '1') {
        lastServerTime = parsed;
        lastServerOffset = null;
        serverClockFrozen = true;
      } else {
        lastServerOffset = parsed - Date.now();
        lastServerTime = null;
        serverClockFrozen = false;
      }
    }
  }

  const text = await response.text();
  let payload: unknown = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = text;
    }
  }

  if (!response.ok) {
    const problem = (payload ?? {}) as {
      title?: string;
      detail?: string;
      code?: string;
      fields?: Record<string, string[]>;
    };
    const title = problem.detail ?? problem.title ?? `Request failed (${response.status})`;
    const code = problem.code ?? 'request_error';
    const fields = problem.fields ?? {};
    if (response.status === 412) throw new RevisionConflictError(title);
    if (response.status === 428) throw new PreconditionRequiredError(title);
    throw new ApiError(response.status, code, title, fields);
  }

  if (entry.list) return normalizePage<T>(payload) as T;
  if (entry.array) return normalizeArray<T>(payload) as T;
  return payload as T;
}

/* ------------------------------------------------------------------------- */
/* Typed operation functions, derived from the catalog                       */
/* ------------------------------------------------------------------------- */

function defineOperation<Args extends unknown[], Result>(
  entry: CatalogEntry,
  adapt: (...args: Args) => CallOptions,
): (...args: Args) => Promise<Result> {
  return (...args: Args) => request<Result>(entry, adapt(...args));
}

/**
 * PATCH payload of a form: JSON drops `undefined`, so an emptied field is sent
 * as an explicit `null`, which the API reads as "clear this field".
 */
export function clearable(body: object): Record<string, unknown> {
  return Object.fromEntries(Object.entries(body).map(([key, value]) => [key, value ?? null]));
}

/**
 * Follow every cursor of a list. Registers and party lists are filtered and
 * counted on screen, so a silent stop at the first page would hide entries.
 */
export async function listAll<T>(load: (query: { limit: number; cursor?: string }) => Promise<Page<T>>): Promise<T[]> {
  const items: T[] = [];
  let cursor: string | undefined;
  do {
    const page = await load({ limit: 100, cursor });
    items.push(...page.items);
    cursor = page.nextCursor && page.nextCursor !== cursor ? page.nextCursor : undefined;
  } while (cursor);
  return items;
}

/** New idempotency key for a creation (crypto.randomUUID when available). */
export function newIdempotencyKey(): string {
  const uuid =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `web-${uuid}`;
}

export type MutationOptions = {
  revision: number;
  signal?: AbortSignal;
};

export type CreateOptions = {
  idempotencyKey?: string;
  signal?: AbortSignal;
};

const kindPath = (kind: RecordKind) => (kind === 'controller' ? 'controller-records' : 'processor-records');

/** Record lifecycle actions accepting an empty strict body + If-Match. */
export type RecordAction = 'validate' | 'close' | 'review';

export type AuthConfigDto = {
  mode: 'none' | 'enabled';
  providers: string[];
  loginUrl: string | null;
  oidcStartUrl: string | null;
};
export type AuthLoginInput = { provider: 'ldap' | 'oidc'; username: string; password: string };
export type AuthMeDto = {
  authenticated: boolean;
  kind?: 'local' | 'session' | 'api_key' | 'mcp';
  actor?: string;
  role?: 'reader' | 'writer' | 'validator' | 'org_admin' | 'instance_admin';
  orgIds?: string[];
  scopes?: string[];
  user?: {
    id: string;
    subject: string;
    displayName: string;
    email: string | null;
    provider: string;
    disabled: boolean;
    createdAt: string;
    updatedAt: string;
    memberships: Array<{ orgId: string; orgName: string; role: string }>;
  } | null;
};

export const api = {
  getAuthConfig: defineOperation<[], AuthConfigDto>(catalog.authConfig, () => ({})),
  getAuthMe: defineOperation<[], AuthMeDto>(catalog.authMe, () => ({})),
  login: defineOperation<[AuthLoginInput], { user: unknown; identity: unknown }>(catalog.authLogin, (body) => ({ body })),
  logout: defineOperation<[], { ok: boolean }>(catalog.authLogout, () => ({ body: {} })),

  /* Instance -------------------------------------------------------- */
  getInstance: defineOperation<[], InstanceSettings>(catalog.getInstance, () => ({})),
  updateInstance: defineOperation<[InstanceSettingsInput, MutationOptions], InstanceSettings>(
    catalog.updateInstance,
    (body, options) => ({ body, revision: options.revision, signal: options.signal }),
  ),
  listAccounts: defineOperation<[Partial<AccountQuery>?], AccountPage>(catalog.listAccounts, (query) => ({
    query: { limit: query?.limit, cursor: query?.cursor, search: query?.search },
  })),
  updateAccount: defineOperation<[string, AccountUpdate, MutationOptions], AccountDto>(
    catalog.updateAccount,
    (accountId, body, options) => ({
      path: { accountId },
      body,
      revision: options.revision,
      signal: options.signal,
    }),
  ),
  revokeAccountSessions: defineOperation<[string, MutationOptions], AccountRevokeSessionsResult>(
    catalog.revokeAccountSessions,
    (accountId, options) => ({
      path: { accountId },
      body: {},
      revision: options.revision,
      signal: options.signal,
    }),
  ),
  getContentVersion: defineOperation<[], { version: string }>(catalog.getContentVersion, () => ({})),

  /* Organisations --------------------------------------------------- */
  listOrganisations: defineOperation<[], OrganisationDto[]>(catalog.listOrganisations, () => ({})),
  createOrganisation: defineOperation<[OrganisationInput, CreateOptions?], OrganisationDto>(
    catalog.createOrganisation,
    (body, options) => ({
      body,
      idempotencyKey: options?.idempotencyKey ?? newIdempotencyKey(),
      signal: options?.signal,
    }),
  ),
  getOrganisation: defineOperation<[string], OrganisationDto>(catalog.getOrganisation, (orgId) => ({
    path: { orgId },
  })),
  updateOrganisation: defineOperation<[string, Partial<OrganisationInput>, MutationOptions], OrganisationDto>(
    catalog.updateOrganisation,
    (orgId, body, options) => ({
      path: { orgId },
      body: {
        ...clearable(body),
        ...(body.dpo ? { dpo: clearable(body.dpo) } : {}),
        ...(body.representative ? { representative: clearable(body.representative) } : {}),
      },
      revision: options.revision,
      signal: options.signal,
    }),
  ),

  /* Members ------------------------------------------------------------ */
  listMembers: defineOperation<[string], MemberDto[]>(catalog.listMembers, (orgId) => ({
    path: { orgId },
  })),
  createMember: defineOperation<[string, MemberCreate, CreateOptions?], MemberDto>(
    catalog.createMember,
    (orgId, body, options) => ({
      path: { orgId },
      body,
      idempotencyKey: options?.idempotencyKey ?? newIdempotencyKey(),
      signal: options?.signal,
    }),
  ),
  updateMember: defineOperation<[string, string, MemberUpdate, MutationOptions], MemberDto>(
    catalog.updateMember,
    (orgId, memberId, body, options) => ({
      path: { orgId, memberId },
      body,
      revision: options.revision,
      signal: options.signal,
    }),
  ),
  deleteMember: defineOperation<[string, string, MutationOptions], { deleted: boolean; id: string }>(
    catalog.deleteMember,
    (orgId, memberId, options) => ({
      path: { orgId, memberId },
      revision: options.revision,
      signal: options.signal,
    }),
  ),

  /* Parties --------------------------------------------------------- */
  listParties: defineOperation<[string, PageQuery?], Page<PartyDto>>(catalog.listParties, (orgId, query) => ({
    path: { orgId },
    query: { limit: query?.limit, cursor: query?.cursor, search: query?.search },
  })),
  createParty: defineOperation<[string, PartyInput, CreateOptions?], PartyDto>(
    catalog.createParty,
    (orgId, body, options) => ({
      path: { orgId },
      body,
      idempotencyKey: options?.idempotencyKey ?? newIdempotencyKey(),
      signal: options?.signal,
    }),
  ),
  getParty: defineOperation<[string, string], PartyDto>(catalog.getParty, (orgId, partyId) => ({
    path: { orgId, partyId },
  })),
  updateParty: defineOperation<[string, string, Partial<PartyInput>, MutationOptions], PartyDto>(
    catalog.updateParty,
    (orgId, partyId, body, options) => ({
      path: { orgId, partyId },
      body: clearable(body),
      revision: options.revision,
      signal: options.signal,
    }),
  ),

  /* Records (controller / processor) -------------------------------- */
  listRecords: defineOperation<[string, RecordKind, PageQuery?], Page<RecordDto>>(
    catalog.listRecords,
    (orgId, kind, query) => ({
      path: { orgId, kind: kindPath(kind) },
      query: { limit: query?.limit, cursor: query?.cursor, search: query?.search },
    }),
  ),
  createRecord: defineOperation<
    [string, RecordKind, ControllerRecordData | ProcessorRecordData, CreateOptions?],
    RecordDto
  >(catalog.createRecord, (orgId, kind, body, options) => ({
    path: { orgId, kind: kindPath(kind) },
    body,
    idempotencyKey: options?.idempotencyKey ?? newIdempotencyKey(),
    signal: options?.signal,
  })),
  getRecord: defineOperation<[string, RecordKind, string], RecordDto>(catalog.getRecord, (orgId, kind, recordId) => ({
    path: { orgId, kind: kindPath(kind), recordId },
  })),
  updateRecord: defineOperation<
    [string, RecordKind, string, ControllerRecordData | ProcessorRecordData, MutationOptions],
    RecordDto
  >(catalog.updateRecord, (orgId, kind, recordId, body, options) => ({
    path: { orgId, kind: kindPath(kind), recordId },
    body: clearable(body),
    revision: options.revision,
    signal: options.signal,
  })),
  deleteRecord: defineOperation<[string, RecordKind, string, MutationOptions], { deleted: boolean }>(
    catalog.deleteRecord,
    (orgId, kind, recordId, options) => ({
      path: { orgId, kind: kindPath(kind), recordId },
      revision: options.revision,
      signal: options.signal,
    }),
  ),
  recordAction: defineOperation<[string, RecordKind, string, RecordAction, MutationOptions], RecordDto>(
    catalog.recordAction,
    (orgId, kind, recordId, action, options) => ({
      path: { orgId, kind: kindPath(kind), recordId, action },
      body: {},
      revision: options.revision,
      signal: options.signal,
    }),
  ),
  getRecordGuidance: defineOperation<[string, RecordKind, string], Guidance>(
    catalog.getRecordGuidance,
    (orgId, kind, recordId) => ({ path: { orgId, kind: kindPath(kind), recordId } }),
  ),
  listRecordVersions: defineOperation<[string, RecordKind, string], RecordVersion[]>(
    catalog.listRecordVersions,
    (orgId, kind, recordId) => ({ path: { orgId, kind: kindPath(kind), recordId } }),
  ),

  /* DPIA screening ---------------------------------------------------- */
  getDpia: defineOperation<[string, string], DpiaDto>(catalog.getDpia, (orgId, recordId) => ({
    path: { orgId, recordId },
  })),
  putDpia: defineOperation<[string, string, DpiaScreeningInput, MutationOptions?], DpiaDto>(
    catalog.putDpia,
    (orgId, recordId, body, options) => ({
      path: { orgId, recordId },
      body,
      revision: options?.revision,
      signal: options?.signal,
    }),
  ),

  /* Obligations ------------------------------------------------------- */
  listObligations: defineOperation<[string], ObligationDto[]>(catalog.listObligations, (orgId) => ({
    path: { orgId },
  })),
  overrideObligation: defineOperation<[string, string, ObligationOverrideInput, CreateOptions?], ObligationDto>(
    catalog.overrideObligation,
    (orgId, obligationId, body, options) => ({
      path: { orgId, obligationId },
      body,
      idempotencyKey: options?.idempotencyKey ?? newIdempotencyKey(),
      signal: options?.signal,
    }),
  ),

  clearObligationOverride: defineOperation<[string, string, MutationOptions], ObligationDto>(
    catalog.clearObligationOverride,
    (orgId, obligationId, options) => ({
      path: { orgId, obligationId },
      revision: options.revision,
      signal: options.signal,
    }),
  ),

  /* Breaches ---------------------------------------------------------- */
  listBreaches: defineOperation<[string, PageQuery?], Page<BreachDto>>(catalog.listBreaches, (orgId, query) => ({
    path: { orgId },
    query: { limit: query?.limit, cursor: query?.cursor, search: query?.search },
  })),
  createBreach: defineOperation<[string, BreachData, CreateOptions?], BreachDto>(
    catalog.createBreach,
    (orgId, body, options) => ({
      path: { orgId },
      body,
      idempotencyKey: options?.idempotencyKey ?? newIdempotencyKey(),
      signal: options?.signal,
    }),
  ),
  getBreach: defineOperation<[string, string], BreachDto>(catalog.getBreach, (orgId, breachId) => ({
    path: { orgId, breachId },
  })),
  updateBreach: defineOperation<[string, string, BreachData, MutationOptions], BreachDto>(
    catalog.updateBreach,
    (orgId, breachId, body, options) => ({
      path: { orgId, breachId },
      body: clearable(body),
      revision: options.revision,
      signal: options.signal,
    }),
  ),
  getBreachGuidance: defineOperation<[string, string], Guidance>(catalog.getBreachGuidance, (orgId, breachId) => ({
    path: { orgId, breachId },
  })),
  listBreachEvents: defineOperation<[string, string], BreachEvent[]>(catalog.listBreachEvents, (orgId, breachId) => ({
    path: { orgId, breachId },
  })),
  addBreachEvent: defineOperation<
    [string, string, { at?: string; label: string; details?: string }, MutationOptions],
    BreachDto
  >(catalog.addBreachEvent, (orgId, breachId, body, options) => ({
    path: { orgId, breachId },
    body,
    revision: options.revision,
    signal: options.signal,
  })),
  closeBreach: defineOperation<[string, string, { reason: string }, MutationOptions], BreachDto>(
    catalog.closeBreach,
    (orgId, breachId, body, options) => ({
      path: { orgId, breachId },
      body,
      revision: options.revision,
      signal: options.signal,
    }),
  ),
  reopenBreach: defineOperation<[string, string, { reason: string }, MutationOptions], BreachDto>(
    catalog.reopenBreach,
    (orgId, breachId, body, options) => ({
      path: { orgId, breachId },
      body,
      revision: options.revision,
      signal: options.signal,
    }),
  ),

  /* CNIL notifications -------------------------------------------------- */
  listNotifications: defineOperation<[string, string], CnilNotificationDto[]>(
    catalog.listNotifications,
    (orgId, breachId) => ({ path: { orgId, breachId } }),
  ),
  createNotification: defineOperation<[string, string, CnilNotificationInput, CreateOptions?], CnilNotificationDto>(
    catalog.createNotification,
    (orgId, breachId, body, options) => ({
      path: { orgId, breachId },
      body,
      idempotencyKey: options?.idempotencyKey ?? newIdempotencyKey(),
      signal: options?.signal,
    }),
  ),
  getNotification: defineOperation<[string, string], CnilNotificationDto>(
    catalog.getNotification,
    (orgId, notificationId) => ({ path: { orgId, notificationId } }),
  ),
  updateNotification: defineOperation<
    [string, string, CnilNotificationInput, MutationOptions],
    CnilNotificationDto
  >(catalog.updateNotification, (orgId, notificationId, body, options) => ({
    path: { orgId, notificationId },
    body: clearable(body),
    revision: options.revision,
    signal: options.signal,
  })),
  sendNotification: defineOperation<
    [string, string, { sentAt: string; cnilNumber?: string; type?: 'initial' | 'complementary' | 'complete' }, MutationOptions],
    CnilNotificationDto
  >(catalog.sendNotification, (orgId, notificationId, body, options) => ({
    path: { orgId, notificationId },
    body,
    revision: options.revision,
    signal: options.signal,
  })),

  /* Processor alerts ----------------------------------------------------- */
  listAlerts: defineOperation<[string, string], ProcessorAlertDto[]>(catalog.listAlerts, (orgId, breachId) => ({
    path: { orgId, breachId },
  })),
  createAlert: defineOperation<[string, string, ProcessorAlertInput, CreateOptions?], ProcessorAlertDto>(
    catalog.createAlert,
    (orgId, breachId, body, options) => ({
      path: { orgId, breachId },
      body,
      idempotencyKey: options?.idempotencyKey ?? newIdempotencyKey(),
      signal: options?.signal,
    }),
  ),
  getAlert: defineOperation<[string, string], ProcessorAlertDto>(catalog.getAlert, (orgId, alertId) => ({
    path: { orgId, alertId },
  })),
  getAlertPackage: defineOperation<[string, string], ProcessorAlertPackage>(
    catalog.getAlertPackage,
    (orgId, alertId) => ({ path: { orgId, alertId } }),
  ),
  sendAlert: defineOperation<
    [string, string, { sentAt: string; sendMethod?: string; acknowledgementAt?: string }, MutationOptions],
    ProcessorAlertDto
  >(catalog.sendAlert, (orgId, alertId, body, options) => ({
    path: { orgId, alertId },
    body,
    revision: options.revision,
    signal: options.signal,
  })),
  importProcessorAlert: defineOperation<
    [string, ProcessorAlertPackage | { package: ProcessorAlertPackage; receivedAt?: string }, CreateOptions?],
    { breach: BreachDto; explanation: string }
  >(catalog.importProcessorAlert, (orgId, body, options) => ({
    path: { orgId },
    body,
    idempotencyKey: options?.idempotencyKey ?? newIdempotencyKey(),
    signal: options?.signal,
  })),

  /* Register and organisation imports (SPEC §19.2) ------------------------ */
  previewRegisterImport: defineOperation<[string, { format: 'csv' | 'xlsx'; content: string }], RegisterImportPreview>(
    catalog.importRegister,
    (orgId, body) => ({ path: { orgId }, body: { ...body, mode: 'preview' } }),
  ),
  applyRegisterImport: defineOperation<[string, { format: 'csv' | 'xlsx'; content: string }], RegisterImportResult>(
    catalog.importRegister,
    (orgId, body) => ({ path: { orgId }, body: { ...body, mode: 'apply' } }),
  ),
  previewOrganisationImport: defineOperation<[string, string], OrganisationImportReport>(
    catalog.importOrganisation,
    (orgId, content) => ({ path: { orgId }, body: { content, mode: 'preview' } }),
  ),
  applyOrganisationImport: defineOperation<[string, string, MutationOptions], OrganisationImportReport>(
    catalog.importOrganisation,
    (orgId, content, options) => ({
      path: { orgId },
      body: { content, mode: 'apply' },
      revision: options.revision,
      idempotencyKey: newIdempotencyKey(),
    }),
  ),

  /* AI copy/paste (SPEC §18.6) ------------------------------------------- */
  prepareAiPrompt: defineOperation<
    [string, { targetType: 'controller_record' | 'processor_record' | 'breach'; targetId: string }],
    AiPrepareResult
  >(catalog.prepareAiPrompt, (orgId, body) => ({ path: { orgId }, body })),
  pasteAiResponse: defineOperation<
    [
      string,
      { targetType: 'controller_record' | 'processor_record' | 'breach'; targetId?: string; json: string },
      { revision?: number }?,
    ],
    AiPasteResult
  >(catalog.pasteAiResponse, (orgId, body, options) => ({
    path: { orgId },
    body,
    revision: options?.revision,
    idempotencyKey: newIdempotencyKey(),
  })),

  /* Dashboard, search, definitions ---------------------------------------- */
  getDashboard: defineOperation<[string?], DashboardDto>(catalog.getDashboard, (orgId) => ({
    query: { orgId },
  })),
  search: defineOperation<[string, string?, PageQuery?], Page<SearchResultItem>>(
    catalog.search,
    (q, orgId, query) => ({
      query: { q, orgId, limit: query?.limit, cursor: query?.cursor },
    }),
  ),
  listDefinitions: defineOperation<[Lang, string?], DefinitionDto[]>(catalog.listDefinitions, (lang, search) => ({
    query: { lang, search },
  })),
  getDefinition: defineOperation<[string, Lang], DefinitionDto>(catalog.getDefinition, (definitionId, lang) => ({
    path: { definitionId },
    query: { lang },
  })),

  /* Retention, audit, events ------------------------------------------------ */
  retentionCandidates: defineOperation<[string], RetentionCandidate[]>(
    catalog.retentionCandidates,
    (orgId) => ({ path: { orgId } }),
  ),
  listAuditEvents: defineOperation<[string, PageQuery?], Page<AuditEvent>>(
    catalog.listAuditEvents,
    (orgId, query) => ({
      path: { orgId },
      query: { limit: query?.limit, cursor: query?.cursor },
    }),
  ),
  listEvents: defineOperation<[string?], Page<EventDto & { cursor?: string }>>(catalog.listEvents, (since) => ({
    query: { since },
  })),

  /* API keys ------------------------------------------------------------------ */
  listBackups: defineOperation<[], Page<BackupDto>>(catalog.listBackups, () => ({})),
  createBackup: defineOperation<[], BackupDto>(catalog.createBackup, () => ({ body: {} })),
  restoreBackup: defineOperation<[string, MutationOptions], BackupDto & { restored: true }>(
    catalog.restoreBackup,
    (backupId, options) => ({ path: { backupId }, body: {}, revision: options.revision, signal: options.signal }),
  ),

  listKeys: defineOperation<[], ApiKeyDto[]>(catalog.listKeys, () => ({})), 
  createKey: defineOperation<[ApiKeyCreate, CreateOptions?], ApiKeyCreated>(catalog.createKey, (body, options) => ({
    body,
    idempotencyKey: options?.idempotencyKey ?? newIdempotencyKey(),
    signal: options?.signal,
  })),
  revokeKey: defineOperation<[string, MutationOptions?], ApiKeyDto>(catalog.revokeKey, (keyId, options) => ({
    path: { keyId },
    body: {},
    // The route requires If-Match; keys have no update operation, so their
    // revision is 1 from creation until revocation ( ApiKeyDto exposes none).
    revision: options?.revision ?? 1,
    signal: options?.signal,
  })),

  /* Proposals ------------------------------------------------------------------ */
  listProposals: defineOperation<[string?], ProposalDto[]>(catalog.listProposals, (orgId) => ({
    query: { orgId },
  })),
  approveProposal: defineOperation<[string], { result: unknown; proposal: ProposalDto }>(
    catalog.approveProposal,
    (proposalId) => ({ path: { proposalId }, body: {} }),
  ),
  rejectProposal: defineOperation<[string], ProposalDto>(catalog.rejectProposal, (proposalId) => ({
    path: { proposalId },
    body: {},
  })),

  /* Browser-only operations (SPEC §16.2) ---------------------------------------- */
  purgeRetention: defineOperation<
    [string, { entityIds: string[]; confirmation: 'EFFACER'; adminConfirmation: 'CONFIRMED' }],
    { erased: RetentionCandidate[]; pvSha256: string; pvDocument: string }
  >(catalog.purgeRetention, (orgId, body) => ({ path: { orgId }, body })),
  deleteOrganisation: defineOperation<
    [string, { confirmationName: string; exportConfirmed: true; doubleConfirmation: 'DELETE' }],
    { deleted: boolean }
  >(catalog.deleteOrganisation, (orgId, body) => ({ path: { orgId }, body })),
};

/* ------------------------------------------------------------------------- */
/* Export download URLs (GET, binary — plain links, not fetch)               */
/* ------------------------------------------------------------------------- */

/** Build a same-origin export URL for an <a href> download (PDF/CSV/XLSX/JSON). */
export function exportUrl(
  path: string,
  query: Record<string, string | undefined> = {},
): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value) params.set(key, value);
  }
  const queryString = params.toString();
  return `${BASE}${path}${queryString ? `?${queryString}` : ''}`;
}

export type { Guidance };
