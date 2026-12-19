import type { FastifyRequest } from 'fastify';
import { ApiScopeSchema } from '../../shared/gdpr';
import { AppError } from '../http/errors';
import type { IdentityContext } from '../context';

export const ALL_SCOPES: string[] = [...ApiScopeSchema.options];
export const AI_FORBIDDEN_SCOPES = new Set([
  'keys:manage',
  'members:write',
  'accounts:read',
  'accounts:write',
  'backups:restore',
  'proposals:approve',
]);
export const MCP_FORBIDDEN_SCOPES = new Set([
  'keys:manage',
  'members:write',
  'accounts:read',
  'accounts:write',
  'backups:restore',
  'proposals:approve',
]);

const READ_SCOPES = ALL_SCOPES.filter(
  (scope) =>
    !scope.startsWith('accounts:') &&
    (scope.endsWith(':read') ||
      scope.startsWith('exports:') ||
      scope === 'events:read' ||
      scope === 'definitions:read'),
);
const WRITE_SCOPES = [
  'organisations:write',
  'parties:write',
  'controller_records:write',
  'processor_records:write',
  'breaches:write',
  'dpia_screening:write',
  'imports:write',
  'cnil_notifications:prepare',
  'processor_alerts:prepare',
];
const VALIDATOR_SCOPES = [
  'controller_records:validate',
  'controller_records:close',
  'processor_records:validate',
  'processor_records:close',
  'breaches:close',
  'cnil_notifications:record',
  'processor_alerts:record',
  'obligations:override',
  'proposals:approve',
];
const ORG_ADMIN_SCOPES = [
  'organisations:write',
  'members:read',
  'members:write',
  'audit:read',
  'retention:read',
];

export function scopesForRole(role: IdentityContext['role']): string[] {
  if (role === 'instance_admin') return [...ALL_SCOPES];
  const scopes = new Set(READ_SCOPES);
  if (role === 'reader') return [...scopes];
  for (const scope of WRITE_SCOPES) scopes.add(scope);
  if (role === 'writer') return [...scopes];
  for (const scope of VALIDATOR_SCOPES) scopes.add(scope);
  if (role === 'validator') return [...scopes];
  for (const scope of ORG_ADMIN_SCOPES) scopes.add(scope);
  return [...scopes];
}

export function localIdentity(): IdentityContext {
  return {
    kind: 'local',
    actor: 'local',
    role: 'instance_admin',
    orgIds: [],
    scopes: scopesForRole('instance_admin'),
  };
}

export function roleFromScopes(scopes: string[]): IdentityContext['role'] {
  if (scopes.includes('keys:manage') || scopes.includes('backups:restore') || scopes.includes('accounts:write')) {
    return 'instance_admin';
  }
  if (scopes.includes('members:write') || scopes.includes('audit:read')) return 'org_admin';
  if (scopes.some((scope) => VALIDATOR_SCOPES.includes(scope))) return 'validator';
  if (scopes.some((scope) => WRITE_SCOPES.includes(scope))) return 'writer';
  return 'reader';
}

export function isUnrestrictedInstanceAdmin(identity: IdentityContext): boolean {
  return identity.kind === 'local' || (identity.kind === 'session' && identity.role === 'instance_admin');
}

export function identityAllowsOrg(identity: IdentityContext, orgId: string): boolean {
  if (isUnrestrictedInstanceAdmin(identity)) return true;
  return identity.orgIds.includes(orgId);
}

export function hasScope(identity: IdentityContext, scope: string, orgId?: string): boolean {
  if (orgId && !identityAllowsOrg(identity, orgId)) return false;
  if (isUnrestrictedInstanceAdmin(identity)) return true;
  if (orgId && identity.kind === 'session' && identity.orgScopes) {
    return identity.orgScopes[orgId]?.includes(scope) ?? false;
  }
  return identity.scopes.includes(scope);
}

export function assertScope(request: FastifyRequest, scope: string, orgId?: string): void {
  const identity = request.authIdentity;
  if (!identity) throw new AppError(401, 'authentication_required', 'Authentication required');
  if (!hasScope(identity, scope, orgId)) {
    throw new AppError(403, 'insufficient_scope', `Scope ${scope} is required`, {
      scope: [scope],
    });
  }
}

export function assertAccountsAccess(
  identity: IdentityContext,
  scope: 'accounts:read' | 'accounts:write',
): void {
  if (identity.kind === 'mcp' || identity.apiKeyType === 'assistant_ai') {
    throw new AppError(403, 'mcp_operation_forbidden', 'Account management is forbidden through MCP');
  }
  if (!hasScope(identity, scope)) {
    throw new AppError(403, 'insufficient_scope', `Scope ${scope} is required`, { scope: [scope] });
  }
  // Dedicated integration keys are explicit delegations from an instance
  // administrator. Browser sessions still need the unrestricted instance role.
  if (identity.kind === 'api_key') return;
  if (!isUnrestrictedInstanceAdmin(identity)) {
    throw new AppError(403, 'insufficient_role', 'Instance administrator role required');
  }
}

export function assertRole(request: FastifyRequest, roles: IdentityContext['role'][], orgId?: string): void {
  const identity = request.authIdentity;
  if (!identity) throw new AppError(401, 'authentication_required', 'Authentication required');
  if (orgId && !identityAllowsOrg(identity, orgId)) {
    throw new AppError(403, 'organisation_forbidden', 'Organisation access forbidden');
  }
  const effectiveRole = orgId && identity.kind === 'session' && identity.orgRoles
    ? identity.orgRoles[orgId]
    : identity.role;
  if (!isUnrestrictedInstanceAdmin(identity) && (!effectiveRole || !roles.includes(effectiveRole))) {
    throw new AppError(403, 'insufficient_role', 'Insufficient role');
  }
}

export function assertInstanceAdmin(request: FastifyRequest): void {
  if (!request.authIdentity || !isUnrestrictedInstanceAdmin(request.authIdentity)) {
    throw new AppError(403, 'insufficient_role', 'Instance administrator role required');
  }
}

export function assertHuman(request: FastifyRequest): void {
  if (!request.authIdentity || request.authIdentity.kind === 'api_key' || request.authIdentity.kind === 'mcp') {
    throw new AppError(403, 'session_required', 'A human browser session is required');
  }
}

export function isWriteScope(scope: string): boolean {
  return /(?:^|:)(?:write|validate|close|prepare|record|override|approve|manage|create|restore)$/.test(scope);
}

export function assertKeyTypeAllowed(type: 'integration' | 'assistant_ai', scopes: string[]): void {
  if (type !== 'assistant_ai') return;
  const forbidden = scopes.find((scope) => AI_FORBIDDEN_SCOPES.has(scope));
  if (forbidden) throw new AppError(422, 'ai_scope_forbidden', `Assistant IA keys cannot have ${forbidden}`);
}

declare module 'fastify' {
  interface FastifyRequest {
    authIdentity: IdentityContext;
  }
}
