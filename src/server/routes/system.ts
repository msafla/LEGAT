import type { FastifyInstance } from 'fastify';
import type { Runtime } from '../runtime';
import { contentVersion } from '../core/content';
import { assertScope, hasScope } from '../core/authz';
import { MCP_OPERATIONS, PARITY_EXCEPTIONS, operationScope } from '../openapi/catalog';
import { openApiDocument } from '../openapi/document';

export function registerSystemRoutes(app: FastifyInstance, runtime: Runtime): void {
  app.get('/health', async () => ({
    status: 'ok',
    schemaVersion: runtime.config.schemaVersion,
    contentVersion: contentVersion(),
  }));
  app.get('/api/openapi.json', async () => openApiDocument());
  app.get('/api/mcp/catalog', async (request) => {
    return {
      items: MCP_OPERATIONS.filter((operation) => {
        const identity = request.authIdentity;
        const allowed = (scope: string) => identity.kind === 'session' && identity.orgScopes
          ? identity.orgIds.some((orgId) => hasScope(identity, scope, orgId))
          : hasScope(identity, scope);
        const scope = operationScope(operation, {});
        const scopeAllowed = allowed(scope) ||
          (operation.scope.startsWith('exports:') && ['exports:pdf', 'exports:csv', 'exports:json'].some(allowed));
        return scopeAllowed &&
          (!operation.path.includes('{orgId}') || request.authIdentity.role === 'instance_admin' || request.authIdentity.orgIds.length > 0);
      }).map((operation) => ({
        id: operation.id,
        method: operation.method,
        path: operation.path,
        scope: operation.scope,
        summary: operation.summary,
      })),
    };
  });
  app.get('/api/parity', async (request) => {
    assertScope(request, 'definitions:read');
    return { exceptions: PARITY_EXCEPTIONS };
  });
}
