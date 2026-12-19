import { AsyncLocalStorage } from 'node:async_hooks';

export type AuditSource = 'api' | 'mcp' | 'import' | 'system' | 'ui';

export type IdentityContext = {
  kind: 'local' | 'session' | 'api_key' | 'mcp';
  actor: string;
  role: 'reader' | 'writer' | 'validator' | 'org_admin' | 'instance_admin';
  orgIds: string[];
  scopes: string[];
  /** Session-only effective roles/scopes, keyed by organisation. */
  orgRoles?: Record<string, IdentityContext['role']>;
  orgScopes?: Record<string, string[]>;
  apiKeyId?: string;
  apiKeyType?: 'integration' | 'assistant_ai';
  mcpClient?: string;
};

export type RequestContext = {
  source: AuditSource;
  identity: IdentityContext;
  proposalId?: string;
  operationId?: string;
};

/** Server-side context: clients can never inject actor, source or key identity. */
export const requestContext = new AsyncLocalStorage<RequestContext>();

/** Compatibility context for the isolated MCP dispatcher. */
export type PrivateContext = {
  source: 'mcp';
  operationId: string;
  proposalId?: string;
  identity: IdentityContext;
};
export const privateContext = new AsyncLocalStorage<PrivateContext>();

export const actorContext = new AsyncLocalStorage<{ label: string }>();

export function runWithRequestContext<T>(context: RequestContext, fn: () => T): T {
  return requestContext.run(context, fn);
}

export function runWithPrivateContext<T>(context: PrivateContext, fn: () => T): T {
  return privateContext.run(context, () =>
    requestContext.run({ source: 'mcp', identity: context.identity, proposalId: context.proposalId, operationId: context.operationId }, fn),
  );
}

export function currentRequestContext(): RequestContext | undefined {
  return requestContext.getStore();
}

export function currentActor(source: AuditSource = 'api'): string {
  const context = requestContext.getStore();
  if (context) return context.identity.actor;
  const privateValue = privateContext.getStore();
  if (privateValue) return privateValue.identity.actor;
  return actorContext.getStore()?.label ?? (source === 'system' ? 'system' : 'local');
}

export function currentSource(): AuditSource {
  return requestContext.getStore()?.source ?? privateContext.getStore()?.source ?? 'api';
}
