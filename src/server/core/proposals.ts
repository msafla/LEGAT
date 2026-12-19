import { createHash } from 'node:crypto';
import type { ProposalDto } from '../../shared/gdpr';
import { MAX_PENDING_PROPOSALS_PER_KEY, PROPOSAL_TTL_MS } from '../../shared/limits';
import { runWithRequestContext, type IdentityContext } from '../context';
import { getInstanceRevision, getOrgRevision, type MutationDeps } from '../db/database';
import { insertAudit, insertEvent } from '../db/audit';
import { newId } from '../db/ids';
import { AppError } from '../http/errors';
import { getApiKeyRow, identityFromKeyRow } from './api-keys';
import { identityAllowsOrg, isUnrestrictedInstanceAdmin } from './authz';

/** Operations whose effect and optimistic revision belong to the whole instance. */
export const INSTANCE_LEVEL_OPERATIONS: ReadonlySet<string> = new Set([
  'backups.create',
  'instance.update',
  'organisations.create',
]);

export function isInstanceLevelOperation(operation: string): boolean {
  return INSTANCE_LEVEL_OPERATIONS.has(operation);
}

export type ProposalRow = {
  id: string;
  org_id: string | null;
  key_id: string;
  /** Self-declared MCP client label preserved for audit, not a verified identity. */
  client_name: string | null;
  scope: string;
  operation: string;
  summary: string;
  diff_json: string;
  warnings_json: string;
  base_revision: number;
  location: 'assistant' | 'astree';
  state: 'pending' | 'applied' | 'rejected' | 'expired';
  expires_at: string;
  arguments_hash: string;
  arguments_json: string;
  result_json: string | null;
  revision: number;
  created_at: string;
  updated_at: string;
};

export type ProposalInput = {
  /** Null only for an explicitly instance-level operation. */
  orgId: string | null;
  keyId: string;
  /** Self-declared client label from the server dispatch context. */
  clientName?: string;
  scope: string;
  operation: string;
  summary: string;
  diff: unknown;
  warnings?: string[];
  baseRevision?: number;
  location?: 'assistant' | 'astree';
  payload: unknown;
};

function hashPayload(payload: unknown): string {
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

export function proposalArguments(row: ProposalRow): unknown {
  return JSON.parse(row.arguments_json) as unknown;
}

export function toProposalDto(row: ProposalRow, now?: string): ProposalDto & { revision: number; updatedAt: string } {
  const state = row.state === 'pending' && now && Date.parse(row.expires_at) <= Date.parse(now) ? 'expired' : row.state;
  return {
    id: row.id,
    orgId: row.org_id,
    keyId: row.key_id,
    scope: row.scope as ProposalDto['scope'],
    operation: row.operation,
    summary: row.summary,
    diff: JSON.parse(row.diff_json) as unknown,
    warnings: JSON.parse(row.warnings_json) as string[],
    baseRevision: row.base_revision,
    location: row.location,
    state,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    revision: row.revision,
    updatedAt: row.updated_at,
  };
}

function getRow(deps: MutationDeps, id: string): ProposalRow {
  const row = deps.db.db.prepare('SELECT * FROM proposals WHERE id = ?').get(id) as ProposalRow | undefined;
  if (!row) throw new AppError(404, 'not_found', 'Proposal not found');
  return row;
}

/** Internal audit label. Callers authorize the proposal before using it. */
export function getProposalClientName(deps: MutationDeps, id: string): string {
  return getRow(deps, id).client_name ?? 'unknown';
}

function proposalRevision(deps: MutationDeps, orgId: string | null, operation: string): number {
  return orgId === null || isInstanceLevelOperation(operation)
    ? getInstanceRevision(deps.db.db)
    : getOrgRevision(deps.db.db, orgId);
}

export function createProposal(deps: MutationDeps, input: ProposalInput): ProposalDto {
  const now = deps.clock.nowUtc();
  const clientName = input.clientName ?? null;
  if (clientName !== null && (clientName.length < 1 || clientName.length > 160)) {
    throw new AppError(422, 'invalid_client_name', 'Invalid MCP client name');
  }
  if (isInstanceLevelOperation(input.operation) !== (input.orgId === null)) {
    throw new AppError(422, 'invalid_proposal_target', 'Instance operations require a null orgId; organisation operations require one');
  }
  const currentRevision = proposalRevision(deps, input.orgId, input.operation);
  if (input.baseRevision !== undefined && input.baseRevision !== currentRevision) {
    throw new AppError(409, 'proposal_stale', 'Base revision is stale');
  }
  const pending = deps.db.db
    .prepare("SELECT COUNT(*) AS count FROM proposals WHERE key_id = ? AND state = 'pending' AND expires_at > ?")
    .get(input.keyId, now) as { count: number };
  if (pending.count >= MAX_PENDING_PROPOSALS_PER_KEY) {
    throw new AppError(429, 'proposal_quota', 'Too many pending proposals for this key');
  }
  const serializedDiff = JSON.stringify(input.diff ?? null);
  const serializedPayload = JSON.stringify(input.payload ?? null);
  if (Buffer.byteLength(serializedDiff) > 64 * 1024 || Buffer.byteLength(serializedPayload) > 1024 * 1024) {
    throw new AppError(422, 'proposal_too_large', 'Proposal payload or diff is too large');
  }
  const id = newId(deps.clock);
  const expiresAt = new Date(Date.parse(now) + PROPOSAL_TTL_MS).toISOString();
  const row: ProposalRow = {
    id,
    org_id: input.orgId,
    key_id: input.keyId,
    client_name: clientName,
    scope: input.scope,
    operation: input.operation,
    summary: input.summary,
    diff_json: serializedDiff,
    warnings_json: JSON.stringify(input.warnings ?? []),
    base_revision: currentRevision,
    location: input.location ?? 'astree',
    state: 'pending',
    expires_at: expiresAt,
    arguments_hash: hashPayload(input.payload),
    arguments_json: serializedPayload,
    result_json: null,
    revision: 1,
    created_at: now,
    updated_at: now,
  };
  return deps.db.db.transaction(() => {
    deps.db.db
      .prepare(
        `INSERT INTO proposals
          (id, org_id, key_id, client_name, scope, operation, summary, diff_json, warnings_json, base_revision, location,
           state, expires_at, arguments_hash, arguments_json, revision, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, 1, ?, ?)`,
      )
      .run(
        id,
        input.orgId,
        input.keyId,
        clientName,
        input.scope,
        input.operation,
        input.summary,
        serializedDiff,
        row.warnings_json,
        currentRevision,
        row.location,
        expiresAt,
        row.arguments_hash,
        serializedPayload,
        now,
        now,
      );
    const dto = toProposalDto(row, now);
    insertAudit(deps.db.db, { orgId: input.orgId, entityType: 'proposal', entityId: id, action: 'create', after: dto }, now);
    insertEvent(deps.db.db, { orgId: input.orgId, type: 'proposal.created', subjectId: id, payload: { operation: input.operation } }, now);
    return dto;
  })();
}

export function listProposals(deps: MutationDeps, identity: IdentityContext, orgId?: string): ProposalDto[] {
  const now = deps.clock.nowUtc();
  if (identity.kind === 'session' && !orgId) return [];
  const conditions: string[] = [];
  const values: string[] = [];
  if (orgId) {
    const includeInstance = isUnrestrictedInstanceAdmin(identity) || identity.kind === 'api_key' || identity.kind === 'mcp';
    conditions.push(includeInstance ? '(org_id = ? OR org_id IS NULL)' : 'org_id = ?');
    values.push(orgId);
  }
  if (identity.kind === 'api_key' || identity.kind === 'mcp') {
    conditions.push('key_id = ?');
    values.push(identity.apiKeyId ?? '__none__');
  }
  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = deps.db.db
    .prepare(`SELECT * FROM proposals ${where} ORDER BY created_at DESC, id DESC`)
    .all(...values) as ProposalRow[];
  return rows.map((row) => toProposalDto(row, now));
}

export function getProposal(deps: MutationDeps, id: string, identity: IdentityContext): ProposalDto {
  const row = getRow(deps, id);
  if ((identity.kind === 'api_key' || identity.kind === 'mcp') && row.key_id !== identity.apiKeyId) {
    throw new AppError(403, 'organisation_forbidden', 'Proposal belongs to another key');
  }
  if (identity.kind !== 'api_key' && identity.kind !== 'mcp') {
    if (row.org_id === null && !isUnrestrictedInstanceAdmin(identity)) {
      throw new AppError(403, 'insufficient_role', 'Instance administrator role required');
    }
    if (row.org_id !== null && !identityAllowsOrg(identity, row.org_id)) {
      throw new AppError(403, 'organisation_forbidden', 'Organisation access forbidden');
    }
  }
  return toProposalDto(row, deps.clock.nowUtc());
}

/** Move a pending assistant proposal to the ASTRÉE MS approval queue after elicitation fails. */
export function fallbackProposalToAstree(
  deps: MutationDeps,
  id: string,
  identity: IdentityContext,
): ProposalDto {
  const now = deps.clock.nowUtc();
  return deps.db.db.transaction(() => {
    const row = getRow(deps, id);
    if ((identity.kind === 'api_key' || identity.kind === 'mcp') && row.key_id !== identity.apiKeyId) {
      throw new AppError(403, 'organisation_forbidden', 'Proposal belongs to another key');
    }
    if (row.state !== 'pending') throw new AppError(409, 'proposal_not_pending', 'Proposal is not pending');
    if (Date.parse(row.expires_at) <= Date.parse(now)) throw new AppError(409, 'proposal_expired', 'Proposal expired');
    const before = toProposalDto(row, now);
    deps.db.db
      .prepare("UPDATE proposals SET location = 'astree', revision = revision + 1, updated_at = ? WHERE id = ?")
      .run(now, id);
    const after = toProposalDto(getRow(deps, id), now);
    insertAudit(deps.db.db, { orgId: row.org_id, entityType: 'proposal', entityId: id, action: 'fallback', before, after }, now);
    insertEvent(deps.db.db, { orgId: row.org_id, type: 'proposal.fallback', subjectId: id, payload: { from: row.location, to: 'astree' } }, now);
    return after;
  })();
}

export function rejectProposal(deps: MutationDeps, id: string, identity: IdentityContext, elicitation = false): ProposalDto {
  if (!elicitation && (identity.kind === 'api_key' || identity.kind === 'mcp')) {
    throw new AppError(403, 'session_required', 'A human must reject proposals');
  }
  const now = deps.clock.nowUtc();
  return deps.db.db.transaction(() => {
    const row = getRow(deps, id);
    if (row.state !== 'pending') throw new AppError(409, 'proposal_not_pending', 'Proposal is not pending');
    if (Date.parse(row.expires_at) <= Date.parse(now)) throw new AppError(409, 'proposal_expired', 'Proposal expired');
    deps.db.db
      .prepare("UPDATE proposals SET state = 'rejected', revision = revision + 1, updated_at = ? WHERE id = ?")
      .run(now, id);
    const after = toProposalDto(getRow(deps, id), now);
    insertAudit(deps.db.db, { orgId: row.org_id, entityType: 'proposal', entityId: id, action: 'reject', before: toProposalDto(row, now), after }, now);
    insertEvent(deps.db.db, { orgId: row.org_id, type: 'proposal.rejected', subjectId: id, payload: {} }, now);
    return after;
  })();
}

/** `clientName` labels the original MCP client in the business-mutation audit;
 *  it never changes the approver identity or the approval guard. */
export function approveProposal<T>(
  deps: MutationDeps,
  id: string,
  approver: IdentityContext,
  apply: (row: ProposalRow, keyIdentity: IdentityContext) => T,
  options: { elicitation?: boolean; clientName?: string } = {},
): T {
  if (!options.elicitation && (approver.kind === 'api_key' || approver.kind === 'mcp')) {
    throw new AppError(403, 'session_required', 'A human must approve proposals');
  }
  const now = deps.clock.nowUtc();
  return deps.db.db.transaction((): T => {
    const row = getRow(deps, id);
    if (row.state !== 'pending') throw new AppError(409, 'proposal_not_pending', 'Proposal is not pending');
    if (Date.parse(row.expires_at) <= Date.parse(now)) throw new AppError(409, 'proposal_expired', 'Proposal expired');
    if (row.arguments_hash !== hashPayload(proposalArguments(row))) {
      throw new AppError(409, 'proposal_tampered', 'Proposal arguments hash does not match');
    }
    if (row.base_revision !== proposalRevision(deps, row.org_id, row.operation)) {
      throw new AppError(409, 'proposal_stale', 'The proposal target changed since proposal');
    }
    const keyIdentity = identityFromKeyRow(getApiKeyRow(deps, row.key_id));
    const result = runWithRequestContext(
      {
        source: 'mcp',
        identity: { ...keyIdentity, kind: 'mcp', mcpClient: options.clientName ?? keyIdentity.mcpClient ?? 'approval' },
        proposalId: id,
        operationId: row.operation,
      },
      () => apply(row, keyIdentity),
    );
    const current = getRow(deps, id);
    if (current.state === 'pending') {
      deps.db.db
        .prepare("UPDATE proposals SET state = 'applied', result_json = ?, revision = revision + 1, updated_at = ? WHERE id = ?")
        .run(JSON.stringify(result ?? null), now, id);
    }
    const after = toProposalDto(getRow(deps, id), now);
    runWithRequestContext({ source: options.elicitation ? 'mcp' : 'ui', identity: approver }, () => {
      insertAudit(deps.db.db, { orgId: row.org_id, entityType: 'proposal', entityId: id, action: 'approve', before: toProposalDto(row, now), after }, now);
      insertEvent(deps.db.db, { orgId: row.org_id, type: 'proposal.approved', subjectId: id, payload: { operation: row.operation, location: row.location } }, now);
    });
    return result;
  })();
}
