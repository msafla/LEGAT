import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { ApiKeyCreate } from '../../shared/gdpr';
import { runWithRequestContext, type IdentityContext } from '../context';
import { AppError } from '../http/errors';
import { withOrgMutation, type MutationDeps } from '../db/database';
import { newId } from '../db/ids';
import { insertAudit } from '../db/audit';
import {
  AI_FORBIDDEN_SCOPES,
  assertKeyTypeAllowed,
  identityAllowsOrg,
  isUnrestrictedInstanceAdmin,
  roleFromScopes,
} from './authz';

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

export type KeyRow = {
  id: string;
  org_id: string | null;
  label: string;
  type: 'integration' | 'assistant_ai';
  key_hash: string;
  prefix: string;
  last_four: string;
  scopes_json: string;
  org_ids_json: string;
  modes_json: string;
  expires_at: string;
  revoked_at: string | null;
  last_used_at: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
};

export function hashApiKey(secret: string): string {
  return createHash('sha256').update(secret).digest('hex');
}

export function generateApiKey(): string {
  return `astree_k1_${randomBytes(32).toString('base64url')}`;
}

function oneYearAfter(iso: string): string {
  const date = new Date(iso);
  date.setUTCFullYear(date.getUTCFullYear() + 1);
  return date.toISOString();
}

function parseArray<T>(value: string): T[] {
  return JSON.parse(value) as T[];
}

export function toApiKeyDto(row: KeyRow): ApiKeyDto {
  return {
    id: row.id,
    label: row.label,
    type: row.type,
    prefix: row.prefix,
    lastFour: row.last_four,
    scopes: parseArray<string>(row.scopes_json),
    orgIds: parseArray<string>(row.org_ids_json),
    modes: parseArray(row.modes_json),
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
    lastUsedAt: row.last_used_at,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function getRow(db: MutationDeps['db']['db'], id: string): KeyRow | undefined {
  return db.prepare('SELECT * FROM api_keys WHERE id = ?').get(id) as KeyRow | undefined;
}

function assertCreatorCanCreate(identity: IdentityContext, input: ApiKeyCreate): void {
  const unrestricted = isUnrestrictedInstanceAdmin(identity);
  if (!unrestricted && !identity.scopes.includes('keys:manage')) {
    throw new AppError(403, 'insufficient_scope', 'keys:manage is required');
  }
  for (const scope of input.scopes) {
    if (!unrestricted && !identity.scopes.includes(scope)) {
      throw new AppError(403, 'scope_escalation', `Creator lacks ${scope}`);
    }
  }
  for (const orgId of input.orgIds) {
    if (!identityAllowsOrg(identity, orgId)) {
      throw new AppError(403, 'organisation_forbidden', 'Creator lacks this organisation');
    }
  }
}

export function createApiKey(
  deps: MutationDeps,
  input: ApiKeyCreate,
  identity: IdentityContext,
): { secret: string; key: ApiKeyDto } {
  assertCreatorCanCreate(identity, input);
  assertKeyTypeAllowed(input.type, input.scopes);
  const now = deps.clock.nowUtc();
  const maximum = oneYearAfter(now);
  const expiresAt = input.expiresAt ? new Date(input.expiresAt).toISOString() : maximum;
  if (Date.parse(expiresAt) <= Date.parse(now)) {
    throw new AppError(422, 'invalid_expiration', 'Expiration must be in the future');
  }
  if (Date.parse(expiresAt) > Date.parse(maximum)) {
    throw new AppError(422, 'expiration_too_far', 'API keys expire at most one year after creation');
  }
  for (const mode of input.modes ?? []) {
    if (!input.scopes.includes(mode.scope)) {
      throw new AppError(422, 'mode_scope_mismatch', 'A mode must belong to a granted scope');
    }
  }
  const primaryOrg = input.orgIds[0];
  if (!primaryOrg) throw new AppError(422, 'organisation_required', 'At least one organisation is required');
  const secret = generateApiKey();
  const id = newId(deps.clock);
  const modes = (input.modes ?? []).map((mode) => ({
    ...mode,
    location: mode.location ?? 'assistant_or_astree',
  }));
  return withOrgMutation(deps, primaryOrg, (tx) => {
    for (const orgId of input.orgIds) {
      const exists = tx.db.prepare('SELECT 1 FROM organisations WHERE id = ?').get(orgId);
      if (!exists) throw new AppError(404, 'organisation_not_found', 'Organisation not found');
    }
    const dto: ApiKeyDto = {
      id,
      label: input.label,
      type: input.type,
      prefix: secret.slice(0, 16),
      lastFour: secret.slice(-4),
      scopes: input.scopes,
      orgIds: input.orgIds,
      modes,
      expiresAt,
      revokedAt: null,
      lastUsedAt: null,
      createdBy: identity.actor,
      createdAt: now,
      updatedAt: now,
    };
    tx.db
      .prepare(
        `INSERT INTO api_keys
          (id, org_id, label, type, key_hash, prefix, last_four, scopes_json, org_ids_json, modes_json, expires_at, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        primaryOrg,
        input.label,
        input.type,
        hashApiKey(secret),
        dto.prefix,
        dto.lastFour,
        JSON.stringify(input.scopes),
        JSON.stringify(input.orgIds),
        JSON.stringify(modes),
        expiresAt,
        identity.actor,
        now,
        now,
      );
    tx.audit({ entityType: 'api_key', entityId: id, action: 'create', after: dto });
    tx.event('api_key.created', id, { type: input.type, expiresAt });
    tx.markChanged();
    return { secret, key: dto };
  });
}

export function listApiKeys(deps: MutationDeps): ApiKeyDto[] {
  const rows = deps.db.db.prepare('SELECT * FROM api_keys ORDER BY created_at DESC, id DESC').all() as KeyRow[];
  return rows.map(toApiKeyDto);
}

export function revokeApiKey(deps: MutationDeps, id: string, identity: IdentityContext, expectedRevision?: number): ApiKeyDto {
  const existing = getRow(deps.db.db, id);
  if (!existing) throw new AppError(404, 'not_found', 'API key not found');
  if (expectedRevision !== undefined) {
    const current = deps.db.db.prepare('SELECT revision FROM api_keys WHERE id = ?').get(id) as { revision: number };
    if (current.revision !== expectedRevision) throw new AppError(412, 'precondition_failed', 'API key revision does not match If-Match');
  }
  if (!isUnrestrictedInstanceAdmin(identity) && !identity.scopes.includes('keys:manage')) {
    throw new AppError(403, 'insufficient_scope', 'keys:manage is required');
  }
  const orgId = existing.org_id ?? parseArray<string>(existing.org_ids_json)[0];
  if (!orgId) throw new AppError(409, 'key_without_org', 'Key has no organisation');
  return withOrgMutation(deps, orgId, (tx) => {
    const before = toApiKeyDto(existing);
    tx.db.prepare('UPDATE api_keys SET revoked_at = ?, updated_at = ?, revision = revision + 1 WHERE id = ?').run(
      tx.nowUtc,
      tx.nowUtc,
      id,
    );
    const after = toApiKeyDto(getRow(tx.db, id) as KeyRow);
    tx.audit({ entityType: 'api_key', entityId: id, action: 'revoke', before, after });
    tx.event('api_key.revoked', id, {});
    tx.markChanged();
    return after;
  });
}

export function resolveApiKey(deps: MutationDeps, secret: string): IdentityContext {
  const hash = hashApiKey(secret);
  const row = deps.db.db.prepare('SELECT * FROM api_keys WHERE key_hash = ?').get(hash) as KeyRow | undefined;
  const now = deps.clock.nowUtc();
  if (
    !row ||
    row.revoked_at ||
    Date.parse(row.expires_at) <= Date.parse(now) ||
    !timingSafeEqual(Buffer.from(row.key_hash), Buffer.from(hash))
  ) {
    throw new AppError(401, 'invalid_api_key', 'Invalid, expired or revoked API key');
  }
  const scopes = parseArray<string>(row.scopes_json);
  const orgIds = parseArray<string>(row.org_ids_json);
  const identity: IdentityContext = {
    kind: 'api_key',
    actor: `api-key:${row.id}`,
    role: roleFromScopes(scopes),
    orgIds,
    scopes,
    apiKeyId: row.id,
    apiKeyType: row.type,
  };
  runWithRequestContext({ source: 'api', identity }, () => {
    deps.db.db.transaction(() => {
      deps.db.db.prepare('UPDATE api_keys SET last_used_at = ? WHERE id = ?').run(now, row.id);
      insertAudit(
        deps.db.db,
        {
          orgId: row.org_id,
          entityType: 'api_key',
          entityId: row.id,
          action: 'used',
          after: { lastUsedAt: now },
        },
        now,
      );
    })();
  });
  return identity;
}

export function keyMode(row: KeyRow, scope: string): 'direct' | 'approval' {
  const modes = parseArray<{ scope: string; mode: 'direct' | 'approval' }>(row.modes_json);
  return modes.find((mode) => mode.scope === scope)?.mode ?? (row.type === 'assistant_ai' ? 'approval' : 'direct');
}

export function getApiKeyRow(deps: MutationDeps, id: string): KeyRow {
  const row = getRow(deps.db.db, id);
  if (!row) throw new AppError(404, 'not_found', 'API key not found');
  return row;
}

export function identityFromKeyRow(row: KeyRow): IdentityContext {
  const scopes = parseArray<string>(row.scopes_json);
  return {
    kind: 'api_key',
    actor: `api-key:${row.id}`,
    role: roleFromScopes(scopes),
    orgIds: parseArray<string>(row.org_ids_json),
    scopes,
    apiKeyId: row.id,
    apiKeyType: row.type,
  };
}

export function keyApprovalDetails(row: KeyRow, scope: string): {
  mode: 'direct' | 'approval';
  location: 'assistant_or_astree' | 'astree_only';
} {
  const modes = parseArray<{ scope: string; mode: 'direct' | 'approval'; location?: 'assistant_or_astree' | 'astree_only' }>(row.modes_json);
  const selected = modes.find((mode) => mode.scope === scope);
  return {
    mode: selected?.mode ?? (row.type === 'assistant_ai' ? 'approval' : 'direct'),
    location: selected?.location ?? 'assistant_or_astree',
  };
}

export function assertAiScope(scope: string): void {
  if (AI_FORBIDDEN_SCOPES.has(scope)) {
    throw new AppError(403, 'ai_scope_forbidden', 'This scope is forbidden for Assistant IA keys');
  }
}
