import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { IdSchema } from '../../shared/core';
import type { Runtime } from '../runtime';
import { assertHuman, assertInstanceAdmin, assertRole, assertScope, hasScope } from '../core/authz';
import { runWithRequestContext } from '../context';
import { AppError } from '../http/errors';
import {
  approveProposal,
  fallbackProposalToAstree,
  getProposal,
  getProposalClientName,
  listProposals,
  proposalArguments,
  rejectProposal,
} from '../core/proposals';
import { dispatchMcp, executeOperation } from '../mcp/dispatch';
import { body, EmptyBodySchema, lang, params, query } from './helpers';

const DispatchBody = z
  .object({
    operation: z.string().min(1).max(160),
    arguments: z.unknown(),
    clientName: z.string().trim().min(1).max(160).optional(),
    supportsElicitation: z.boolean().optional(),
    language: z.enum(['fr', 'en']).optional(),
  })
  .strict();
const ElicitationBody = z.object({ decision: z.enum(['approve', 'reject']) }).strict();
const ProposalParams = z.object({ id: IdSchema }).strict();
const ProposalQuery = z.object({ orgId: IdSchema.optional() }).strict();

export function registerMcpRoutes(app: FastifyInstance, runtime: Runtime): void {
  app.post('/api/mcp/dispatch', async (request, reply) => {
    const input = body(DispatchBody, request);
    const result = await dispatchMcp(runtime, request.authIdentity, input.operation, input.arguments, {
      clientName: input.clientName,
      supportsElicitation: input.supportsElicitation,
      language: input.language ?? lang(request),
    });
    return reply.send(result);
  });

  app.post('/api/mcp/elicitation/:id', async (request, reply) => {
    const { id } = params(ProposalParams, request);
    const { decision } = body(ElicitationBody, request);
    const identity = request.authIdentity;
    if (identity.apiKeyType !== 'assistant_ai' || !identity.apiKeyId) {
      throw new AppError(403, 'mcp_key_required', 'Elicitation requires an Assistant IA key');
    }
    const proposal = getProposal(runtime, id, identity);
    if (proposal.location !== 'assistant') {
      throw new AppError(409, 'elicitation_not_available', 'This proposal must be resolved in ASTRÉE MS');
    }
    if (!hasScope(identity, proposal.scope, proposal.orgId ?? undefined)) {
      throw new AppError(403, 'insufficient_scope', 'The key no longer has the operation scope');
    }
    const clientName = getProposalClientName(runtime, id);
    const mcpIdentity = { ...identity, kind: 'mcp' as const, mcpClient: clientName };
    const result = runWithRequestContext({ source: 'mcp', identity: mcpIdentity }, () => {
      if (decision === 'reject') return rejectProposal(runtime, id, mcpIdentity, true);
      return approveProposal(runtime, id, mcpIdentity, (row, keyIdentity) =>
        executeOperation(runtime, keyIdentity, row.operation, proposalArguments(row), lang(request)),
      { elicitation: true, clientName });
    });
    return reply.send({ result, proposal: getProposal(runtime, id, identity) });
  });

  app.post('/api/mcp/elicitation/:id/fallback', async (request) => {
    const { id } = params(ProposalParams, request);
    body(EmptyBodySchema, request);
    const identity = request.authIdentity;
    if (identity.apiKeyType !== 'assistant_ai' || !identity.apiKeyId) {
      throw new AppError(403, 'mcp_key_required', 'MCP fallback requires an Assistant IA key');
    }
    const proposal = getProposal(runtime, id, identity);
    if (!hasScope(identity, proposal.scope, proposal.orgId ?? undefined)) {
      throw new AppError(403, 'insufficient_scope', 'The key no longer has the operation scope');
    }
    const clientName = getProposalClientName(runtime, id);
    const mcpIdentity = { ...identity, kind: 'mcp' as const, mcpClient: clientName };
    return runWithRequestContext({ source: 'mcp', identity: mcpIdentity }, () =>
      fallbackProposalToAstree(runtime, id, mcpIdentity),
    );
  });

  app.get('/api/proposals', async (request) => {
    const { orgId } = query(ProposalQuery, request);
    assertScope(request, 'proposals:read', orgId);
    if (request.authIdentity.kind === 'session' && orgId) {
      assertRole(request, ['validator', 'org_admin', 'instance_admin'], orgId);
    }
    return { items: listProposals(runtime, request.authIdentity, orgId) };
  });
  app.get('/api/proposals/:id', async (request) => {
    const { id } = params(ProposalParams, request);
    const proposal = getProposal(runtime, id, request.authIdentity);
    assertScope(request, 'proposals:read', proposal.orgId ?? undefined);
    if (proposal.orgId === null) assertInstanceAdmin(request);
    return proposal;
  });
  app.post('/api/proposals/:id/approve', async (request, reply) => {
    const { id } = params(ProposalParams, request);
    body(EmptyBodySchema, request);
    assertHuman(request);
    const proposal = getProposal(runtime, id, request.authIdentity);
    assertScope(request, 'proposals:approve', proposal.orgId ?? undefined);
    if (proposal.orgId === null) assertInstanceAdmin(request);
    else assertRole(request, ['validator', 'org_admin', 'instance_admin'], proposal.orgId);
    const clientName = getProposalClientName(runtime, id);
    const result = approveProposal(runtime, id, request.authIdentity, (row, keyIdentity) =>
      executeOperation(runtime, keyIdentity, row.operation, proposalArguments(row), lang(request)),
    { clientName });
    return reply.send({ result, proposal: getProposal(runtime, id, request.authIdentity) });
  });
  app.post('/api/proposals/:id/reject', async (request, reply) => {
    const { id } = params(ProposalParams, request);
    body(EmptyBodySchema, request);
    assertHuman(request);
    const proposal = getProposal(runtime, id, request.authIdentity);
    assertScope(request, 'proposals:approve', proposal.orgId ?? undefined);
    if (proposal.orgId === null) assertInstanceAdmin(request);
    else assertRole(request, ['validator', 'org_admin', 'instance_admin'], proposal.orgId);
    return reply.send(rejectProposal(runtime, id, request.authIdentity));
  });
}
