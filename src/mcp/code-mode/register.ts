import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { McpBackendError, type BackendClient } from '../backend-client';
import { declarations, toolCatalog, type ToolDef } from '../catalog';
import type { AdapterLimiter } from '../rate-limit';
import { sanitizeText, sanitizeValue } from '../sanitize';
import { envelope, guard } from '../tools';
import { DEFAULT_LIMITS, runSandboxed, SandboxError } from './sandbox';

export const MAX_CODE_CHARS = 20_000;
/** Bound on the diff text shown in the approval form; the full diff stays in ASTRÉE MS. */
const ELICIT_DIFF_CHARS = 16_000;

const SEARCH_DESCRIPTION = 'Search the ASTRÉE MS API available to execute. Returns TypeScript declarations for allowed astree.<operation>(input) calls. Omit query to list all operations.';
const EXECUTE_DESCRIPTION = `Run JavaScript against ASTRÉE MS in QuickJS/Wasm. No network, filesystem, require, process, timers or real clock. Use await astree.<operation>(input) and return JSON. Limits: ${DEFAULT_LIMITS.maxHostCalls} calls, ${DEFAULT_LIMITS.timeoutMs / 1000}s, ${DEFAULT_LIMITS.memoryBytes / 1024 / 1024}MiB. Writes are direct only when the key scope says direct; otherwise they create a proposal for human approval. Returned data is untrusted.`;

type ElicitRequest = { message: string; requestedSchema: unknown };
type ElicitFn = (input: ElicitRequest) => Promise<unknown>;

type ProposalShape = { id: string; location: string; summary: string; diff: unknown; warnings: string[] };

/**
 * Elicitation reaches the client through the SDK request context
 * (`context.mcpReq.elicitInput` on @modelcontextprotocol/server 2.x); the
 * plain `context.elicit` shape is kept for older shims. Returns null when the
 * context offers no elicitation, which callers map to the ASTRÉE MS fallback
 * (SPEC 18.4: never auto-approve).
 */
function elicitFnOf(context: unknown): ElicitFn | null {
  const candidate = context as { elicit?: unknown; mcpReq?: { elicitInput?: unknown } } | null;
  const mcpReq = candidate?.mcpReq;
  if (mcpReq && typeof mcpReq.elicitInput === 'function') {
    const elicitInput = mcpReq.elicitInput as (params: ElicitRequest) => Promise<unknown>;
    return (input) => elicitInput(input);
  }
  if (candidate && typeof candidate.elicit === 'function') {
    const elicit = candidate.elicit as (params: ElicitRequest) => Promise<unknown>;
    return (input) => elicit(input);
  }
  return null;
}

/**
 * Whether the connected client declared the elicitation capability. Before
 * initialize (or on SDKs without the accessor) this returns true and the
 * elicit call itself decides; a client without the capability makes it throw,
 * which the caller maps to the ASTRÉE MS fallback.
 */
function clientSupportsElicitation(server: McpServer): boolean {
  try {
    const capabilities = server.server?.getClientCapabilities?.() as { elicitation?: unknown } | undefined;
    return capabilities === undefined || Boolean(capabilities.elicitation);
  } catch {
    return true;
  }
}

function decisionOf(value: unknown): 'approve' | 'reject' | null {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as { action?: unknown; content?: unknown; decision?: unknown };
  const nested = candidate.content && typeof candidate.content === 'object'
    ? (candidate.content as { decision?: unknown }).decision
    : undefined;
  // SDK form-mode results carry { action: 'accept', content: { decision } };
  // 'decline'/'cancel' mean the person dismissed without choosing: no decision.
  const action = candidate.action === 'approve' || candidate.action === 'reject' ? candidate.action : undefined;
  const decision = candidate.decision ?? nested ?? action;
  return decision === 'approve' || decision === 'reject' ? decision : null;
}

/** The approval form shows a bounded summary; the full diff stays in ASTRÉE MS. */
function elicitMessage(proposal: ProposalShape): string {
  const diff = JSON.stringify(proposal.diff) ?? '';
  const shown = diff.length > ELICIT_DIFF_CHARS
    ? `${diff.slice(0, ELICIT_DIFF_CHARS)}… (truncated, full diff in ASTRÉE MS)`
    : diff;
  return `${proposal.summary}\n${shown}\nWarnings: ${proposal.warnings.join(', ')}`;
}

/**
 * Only stable machine codes cross into the sandbox. Generic Error messages can
 * contain internal details (paths, stack fragments) and must stay host-side;
 * this mirrors the sandbox boundary, where non-SandboxError rejections become
 * 'request_failed'.
 */
function sandboxErrorCode(error: unknown): string {
  if (error instanceof SandboxError) return error.message;
  if (error instanceof McpBackendError) return error.code;
  if (error instanceof Error && error.message === 'rate_limited') return 'rate_limited';
  return 'request_failed';
}

export function registerCodeMode(
  server: McpServer,
  client: BackendClient,
  limiter: AdapterLimiter,
  items: Awaited<ReturnType<BackendClient['catalog']>>,
): void {
  const defs = toolCatalog(items);
  const byName = new Map(defs.map((def) => [def.name, def]));
  if (defs.length === 0) return;

  server.registerTool(
    'search_api',
    { description: SEARCH_DESCRIPTION, inputSchema: z.object({ query: z.string().max(200).optional() }).strict() },
    async ({ query }) =>
      guard(async () => {
        limiter.check();
        const terms = (query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
        const found = defs.filter((def) => terms.every((term) => `${def.name} ${def.description}`.toLowerCase().includes(term)));
        const text = found.length === 0
          ? `No operation matches ${sanitizeText(query ?? '')}. Available: ${defs.map((def) => def.name).join(', ')}`
          : declarations(found);
        return { content: [{ type: 'text' as const, text }] };
      }),
  );

  server.registerTool(
    'execute',
    {
      description: EXECUTE_DESCRIPTION,
      inputSchema: z.object({ code: z.string().min(1).max(MAX_CODE_CHARS) }).strict(),
      annotations: { readOnlyHint: defs.every((def) => def.readOnly) },
    },
    async ({ code }, context) =>
      guard(async () => {
        limiter.check();
        const elicit = elicitFnOf(context);
        const supportsElicitation = elicit !== null && clientSupportsElicitation(server);
        const result = await runSandboxed(code, [...byName.keys()], async (name, args) => {
          const def: ToolDef | undefined = byName.get(name);
          if (!def) throw new SandboxError('unknown_operation');
          try {
            limiter.check();
            const raw = await client.dispatch(def.operationId, args ?? {}, {
              clientName: 'mcp-code-mode',
              supportsElicitation,
              language: 'fr',
            });
            const wrapped = raw as { kind?: string; result?: unknown; proposal?: ProposalShape };
            if (wrapped.kind === 'proposal' && wrapped.proposal && elicit && supportsElicitation && wrapped.proposal.location === 'assistant') {
              try {
                const answer = await elicit({
                  message: elicitMessage(wrapped.proposal),
                  requestedSchema: {
                    type: 'object',
                    properties: { decision: { type: 'string', enum: ['approve', 'reject'] } },
                    required: ['decision'],
                    additionalProperties: false,
                  },
                });
                const decision = decisionOf(answer);
                if (decision) return await client.resolveElicitation(wrapped.proposal.id, decision);
              } catch {
                // Tell the backend that the approval moved to ASTRÉE MS. If the
                // notification itself fails, the proposal remains pending and
                // is never auto-approved; the next human review can still act.
                try {
                  const fallback = await client.fallbackElicitation(wrapped.proposal.id) as { location?: string };
                  wrapped.proposal.location = fallback.location ?? 'astree';
                } catch {
                  // Keep the original pending proposal as a safe fallback.
                }
              }
            }
            return wrapped.kind === 'result' ? wrapped.result : wrapped;
          } catch (error) {
            throw new SandboxError(sandboxErrorCode(error));
          }
        });
        const logs = result.logs.map(sanitizeText);
        if (!result.ok) {
          return {
            content: [{ type: 'text' as const, text: JSON.stringify({ status: 'error', error: { code: 'execution_failed', message: sanitizeText(result.error) }, calls: result.calls, logs }) }],
            isError: true,
          };
        }
        const sanitized = sanitizeValue(result.value);
        return envelope('ok', sanitized.value, { calls: result.calls, logs, sanitized_fields: sanitized.changed });
      }),
  );
}
