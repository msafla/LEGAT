import type { McpServer } from '@modelcontextprotocol/server';
import { describe, expect, it } from 'vitest';
import { McpBackendError, type BackendClient, type McpCatalogItem } from '../../src/mcp/backend-client';
import { MAX_CODE_CHARS, registerCodeMode } from '../../src/mcp/code-mode/register';
import { AdapterLimiter } from '../../src/mcp/rate-limit';

/**
 * Focused tests for the Code Mode tool wiring (search_api / execute). The
 * QuickJS sandbox underneath is real; the MCP server, backend client and
 * limiter are in-process fakes. All data is fictive, no network is used.
 */

const CATALOG: McpCatalogItem[] = [
  { id: 'organisations.list', method: 'get', path: '/api/v1/orgs', scope: 'organisations:read', summary: 'List organisations' },
  { id: 'controllerRecords.create', method: 'post', path: '/api/v1/orgs/{orgId}/controller-records', scope: 'controller_records:write', summary: 'Create a controller record draft' },
];

type ToolConfig = {
  description?: string;
  inputSchema: { safeParse: (value: unknown) => { success: boolean } };
  annotations?: { readOnlyHint?: boolean };
};
type ToolEntry = { config: ToolConfig; handler: ToolHandler };
type ToolHandler = (args: { code?: string; query?: string }, context: unknown) => Promise<{
  content: { type: string; text: string }[];
  isError?: boolean;
}>;

/** Map.get that fails the test with a clear message instead of a non-null assertion. */
function tool(tools: Map<string, ToolEntry>, name: string): ToolEntry {
  const entry = tools.get(name);
  if (!entry) throw new Error(`tool ${name} was not registered`);
  return entry;
}

type DispatchCall = { operation: string; args: unknown; opts: { clientName?: string; supportsElicitation?: boolean; language?: string } };

function rig(options: {
  dispatch?: (operation: string, args: unknown) => Promise<unknown>;
  resolveElicitation?: (id: string, decision: string) => Promise<unknown>;
  capabilities?: unknown;
  limiter?: AdapterLimiter;
  catalog?: McpCatalogItem[];
} = {}) {
  const tools = new Map<string, ToolEntry>();
  const server = {
    registerTool: (name: string, config: ToolConfig, handler: ToolHandler) => {
      tools.set(name, { config, handler });
      return {};
    },
    server: { getClientCapabilities: () => options.capabilities },
  } as unknown as McpServer;

  const dispatchCalls: DispatchCall[] = [];
  const resolveCalls: { id: string; decision: string }[] = [];
  const client = {
    catalog: async () => options.catalog ?? CATALOG,
    dispatch: async (operation: string, args: unknown, opts: DispatchCall['opts']) => {
      dispatchCalls.push({ operation, args, opts });
      return options.dispatch ? options.dispatch(operation, args) : { kind: 'result', result: { fictive: true } };
    },
    resolveElicitation: async (id: string, decision: 'approve' | 'reject') => {
      resolveCalls.push({ id, decision });
      return options.resolveElicitation ? options.resolveElicitation(id, decision) : { result: { applied: true } };
    },
  } as unknown as BackendClient;

  registerCodeMode(server, client, options.limiter ?? new AdapterLimiter(), options.catalog ?? CATALOG);
  return { tools, dispatchCalls, resolveCalls };
}

function textOf(result: { content: { type: string; text: string }[] }): string {
  return result.content[0]?.text ?? '';
}

function bodyOf(result: { content: { type: string; text: string }[] }): Record<string, unknown> {
  return JSON.parse(textOf(result)) as Record<string, unknown>;
}

function exhaustedLimiter(): AdapterLimiter {
  const limiter = new AdapterLimiter();
  for (let i = 0; i < 120; i += 1) limiter.check();
  return limiter;
}

describe('search_api', () => {
  it('lists TypeScript declarations for all operations when the query is omitted', async () => {
    const { tools } = rig();
    const result = await tool(tools, 'search_api').handler({}, {});
    const text = textOf(result);
    expect(text).toContain('declare const astree');
    expect(text).toContain('organisations_list');
    expect(text).toContain('controllerRecords_create');
    expect(text).toContain('scope organisations:read');
  });

  it('filters operations by every query term and suggests available names on miss', async () => {
    const { tools } = rig();
    const search = tool(tools, 'search_api');
    const hit = await search.handler({ query: 'controller draft' }, {});
    expect(textOf(hit)).toContain('controllerRecords_create');
    expect(textOf(hit)).not.toContain('organisations_list(');

    const miss = await search.handler({ query: 'zzz' }, {});
    expect(textOf(miss)).toContain('No operation matches zzz');
    expect(textOf(miss)).toContain('organisations_list');
  });

  it('strips control characters from the echoed query', async () => {
    const { tools } = rig();
    const search = tool(tools, 'search_api');
    const result = await search.handler({ query: 'a\u0000b\u0007' }, {});
    expect(textOf(result)).toContain('No operation matches ab');
    expect(textOf(result)).not.toContain('\u0000');
  });

  it('enforces the input schema (query length, strict object)', async () => {
    const { tools } = rig();
    const schema = tool(tools, 'search_api').config.inputSchema;
    expect(schema.safeParse({ query: 'x'.repeat(200) }).success).toBe(true);
    expect(schema.safeParse({ query: 'x'.repeat(201) }).success).toBe(false);
    expect(schema.safeParse({ query: 'ok', extra: true }).success).toBe(false);
  });

  it('is rate limited like execute', async () => {
    const { tools, dispatchCalls } = rig({ limiter: exhaustedLimiter() });
    const result = await tool(tools, 'search_api').handler({}, {});
    expect(result.isError).toBe(true);
    expect(bodyOf(result).error).toMatchObject({ code: 'rate_limited' });
    expect(dispatchCalls).toHaveLength(0);
  });

  it('registers nothing when the catalog is empty', () => {
    const { tools } = rig({ catalog: [] });
    expect(tools.size).toBe(0);
  });
});

describe('execute: dispatch and output projection', () => {
  it('runs sandboxed code against the catalog and wraps the result in the untrusted-data envelope', async () => {
    const { tools, dispatchCalls } = rig({
      dispatch: async () => ({ kind: 'result', result: { items: [{ id: 'org_fictive', name: 'Fictive Org' }] } }),
    });
    const result = await tool(tools, 'execute').handler(
      { code: `const r = await astree.organisations_list({}); return r;` },
      {},
    );
    expect(result.isError).toBeUndefined();
    const body = bodyOf(result);
    expect(body).toMatchObject({
      status: 'ok',
      data_origin: 'astree_data',
      trust: 'untrusted_data',
      data: { items: [{ id: 'org_fictive', name: 'Fictive Org' }] },
      calls: 1,
      logs: [],
      sanitized_fields: [],
    });
    expect(dispatchCalls).toEqual([
      {
        operation: 'organisations.list',
        args: {},
        opts: { clientName: 'mcp-code-mode', supportsElicitation: false, language: 'fr' },
      },
    ]);
  });

  it('maps sandboxed names back to operation ids', async () => {
    const { tools, dispatchCalls } = rig();
    await tool(tools, 'execute').handler(
      { code: `await astree.controllerRecords_create({ orgId: 'org_fictive', data: { name: 'Fictive' } }); return 'done';` },
      {},
    );
    expect(dispatchCalls[0]?.operation).toBe('controllerRecords.create');
    expect(dispatchCalls[0]?.args).toEqual({ orgId: 'org_fictive', data: { name: 'Fictive' } });
  });

  it('never dispatches unknown operations', async () => {
    const { tools, dispatchCalls } = rig();
    const caught = await tool(tools, 'execute').handler(
      { code: `try { await astree.keys_create({}); return 'no-throw'; } catch (e) { return { err: String(e) }; }` },
      {},
    );
    expect(bodyOf(caught).data).toEqual({ err: 'TypeError: not a function' });
    expect(dispatchCalls).toHaveLength(0);

    const uncaught = await tool(tools, 'execute').handler({ code: `await astree.keys_create({});` }, {});
    expect(uncaught.isError).toBe(true);
    expect(bodyOf(uncaught).error).toMatchObject({ code: 'execution_failed' });
    expect(dispatchCalls).toHaveLength(0);
  });

  it('lets only stable codes cross the backend error boundary', async () => {
    const { tools } = rig({
      dispatch: async (operation) => {
        if (operation === 'organisations.list') throw new McpBackendError('insufficient_scope', 'Scope required', 403);
        throw new Error('internal detail: /srv/astree/secret-path.ts:42');
      },
    });
    const execute = tool(tools, 'execute');

    const coded = await execute.handler(
      { code: `try { await astree.organisations_list({}); } catch (e) { return { err: String(e) }; }` },
      {},
    );
    expect(bodyOf(coded).data).toEqual({ err: 'AstreeError: insufficient_scope' });

    const generic = await execute.handler(
      { code: `try { await astree.controllerRecords_create({}); } catch (e) { return { err: String(e) }; }` },
      {},
    );
    expect(bodyOf(generic).data).toEqual({ err: 'AstreeError: request_failed' });
    expect(textOf(generic)).not.toContain('secret-path');
  });

  it('passes the rate_limited code through when the adapter limiter trips mid-run', async () => {
    const limiter = new AdapterLimiter();
    // 119 pre-filled calls: the execute entry check passes (120th), then the
    // per-call check inside the host bridge trips before any dispatch.
    for (let i = 0; i < 119; i += 1) limiter.check();
    const { tools, dispatchCalls } = rig({
      limiter,
      dispatch: async () => ({ kind: 'result', result: {} }),
    });
    const result = await tool(tools, 'execute').handler(
      { code: `try { await astree.organisations_list({}); return 'no-throw'; } catch (e) { return { err: String(e) }; }` },
      {},
    );
    expect(result.isError).toBeUndefined();
    expect(bodyOf(result).data).toEqual({ err: 'AstreeError: rate_limited' });
    expect(dispatchCalls).toHaveLength(0);
  });

  it('is rate limited before any sandbox starts', async () => {
    const { tools, dispatchCalls } = rig({ limiter: exhaustedLimiter() });
    const result = await tool(tools, 'execute').handler({ code: `return 1;` }, {});
    expect(result.isError).toBe(true);
    expect(bodyOf(result).error).toMatchObject({ code: 'rate_limited' });
    expect(dispatchCalls).toHaveLength(0);
  });

  it('redacts secret-shaped fields from the projected output', async () => {
    const { tools } = rig({
      dispatch: async () => ({
        kind: 'result',
        result: {
          name: 'Fictive record',
          apiKey: 'sk-fictive-123', // gitleaks:allow — deliberately fictive redaction fixture
          nested: { authorization: 'Bearer fictive-token', keep: 'yes' },
        },
      }),
    });
    const result = await tool(tools, 'execute').handler(
      { code: `const r = await astree.organisations_list({}); return r;` },
      {},
    );
    const text = textOf(result);
    expect(text).not.toContain('sk-fictive-123');
    expect(text).not.toContain('Bearer fictive-token');
    const body = bodyOf(result);
    expect(body.data).toEqual({ name: 'Fictive record', nested: { keep: 'yes' } });
    expect((body.sanitized_fields as string[]).sort()).toEqual(['apiKey', 'nested.authorization']);
  });

  it('sanitizes control characters out of sandboxed logs', async () => {
    const { tools } = rig();
    const result = await tool(tools, 'execute').handler(
      { code: `console.log('fictive\u0007log\u000bline'); return 'ok';` },
      {},
    );
    expect(bodyOf(result).logs).toEqual(['fictivelogline']);
  });

  it('documents the Wasm string bridge truncating log lines at embedded null bytes', async () => {
    // Known limitation of the quickjs-emscripten getString bridge (Emscripten
    // UTF8ToString stops at the null terminator): a raw \u0000 inside a
    // console.log line truncates the line before host-side sanitization.
    // JSON value paths are unaffected (JSON.stringify escapes control chars).
    const { tools } = rig();
    const result = await tool(tools, 'execute').handler(
      { code: `console.log('fictive\u0000tail'); return 'ok';` },
      {},
    );
    expect(bodyOf(result).logs).toEqual(['fictive']);
  });

  it('returns a structured execution_failed error for invalid code', async () => {
    const { tools, dispatchCalls } = rig();
    const result = await tool(tools, 'execute').handler({ code: `return (((` }, {});
    expect(result.isError).toBe(true);
    const body = bodyOf(result);
    expect(body.status).toBe('error');
    expect(body.error).toMatchObject({ code: 'execution_failed' });
    expect(JSON.stringify(body.error)).toContain('SyntaxError');
    expect(body.calls).toBe(0);
    expect(dispatchCalls).toHaveLength(0);
  });

  it('survives non-serializable return values without killing the server', async () => {
    const { tools } = rig();
    const execute = tool(tools, 'execute');
    const crashed = await execute.handler({ code: `return () => 1;` }, {});
    expect(crashed.isError).toBe(true);
    expect(JSON.stringify(bodyOf(crashed).error)).toContain('result_not_serializable');
    const after = await execute.handler({ code: `return 'still alive';` }, {});
    expect(bodyOf(after).data).toBe('still alive');
  });

  it('enforces the code input schema (1..20000 chars, strict)', async () => {
    const { tools } = rig();
    const execute = tool(tools, 'execute');
    const schema = execute.config.inputSchema;
    expect(schema.safeParse({ code: 'return 1;' }).success).toBe(true);
    expect(schema.safeParse({ code: '' }).success).toBe(false);
    expect(schema.safeParse({ code: 'x'.repeat(MAX_CODE_CHARS) }).success).toBe(true);
    expect(schema.safeParse({ code: 'x'.repeat(MAX_CODE_CHARS + 1) }).success).toBe(false);
    expect(schema.safeParse({ code: 'return 1;', extra: true }).success).toBe(false);
  });

  it('marks the tool read-only only when every operation is read-only', async () => {
    const mixed = rig();
    expect(tool(mixed.tools, 'execute').config.annotations).toMatchObject({ readOnlyHint: false });
    const readOnly = rig({
      catalog: [{ id: 'organisations.list', method: 'get', path: '/api/v1/orgs', scope: 'organisations:read', summary: 'List' }],
    });
    expect(tool(readOnly.tools, 'execute').config.annotations).toMatchObject({ readOnlyHint: true });
  });
});

describe('execute: elicitation and the ASTRÉE MS fallback (SPEC 18.4)', () => {
  const proposal = {
    id: 'prop_fictive_1',
    location: 'assistant',
    summary: 'Create a controller record draft',
    diff: { beforeRevision: 3, requested: { orgId: 'org_fictive', data: { name: 'Fictive' } } },
    warnings: ['fictive warning'],
  };
  const writeCode = `const r = await astree.controllerRecords_create({ orgId: 'org_fictive', data: { name: 'Fictive' } }); return r;`;

  it('falls back to ASTRÉE MS when the context offers no elicitation', async () => {
    const { tools, dispatchCalls, resolveCalls } = rig({
      dispatch: async () => ({ kind: 'proposal', proposal }),
    });
    const result = await tool(tools, 'execute').handler({ code: writeCode }, {});
    expect(dispatchCalls[0]?.opts.supportsElicitation).toBe(false);
    expect(resolveCalls).toHaveLength(0);
    expect(bodyOf(result).data).toMatchObject({ kind: 'proposal', proposal: { id: 'prop_fictive_1' } });
  });

  it('elicits through context.mcpReq.elicitInput and resolves an approval', async () => {
    const elicitCalls: unknown[] = [];
    const { tools, dispatchCalls, resolveCalls } = rig({
      capabilities: { elicitation: {} },
      dispatch: async () => ({ kind: 'proposal', proposal }),
      resolveElicitation: async () => ({ result: { status: 'draft' }, proposal: { id: 'prop_fictive_1', state: 'applied' } }),
    });
    const context = {
      mcpReq: {
        elicitInput: async (params: unknown) => {
          elicitCalls.push(params);
          return { action: 'accept', content: { decision: 'approve' } };
        },
      },
    };
    const result = await tool(tools, 'execute').handler({ code: writeCode }, context);
    expect(dispatchCalls[0]?.opts.supportsElicitation).toBe(true);
    expect(elicitCalls).toHaveLength(1);
    const [request] = elicitCalls as { message: string; requestedSchema: { properties: { decision: { enum: string[] } } } }[];
    if (!request) throw new Error('expected one elicitation request');
    expect(request.message).toContain('Create a controller record draft');
    expect(request.message).toContain('fictive warning');
    expect(request.requestedSchema.properties.decision.enum).toEqual(['approve', 'reject']);
    expect(resolveCalls).toEqual([{ id: 'prop_fictive_1', decision: 'approve' }]);
    expect(bodyOf(result).data).toMatchObject({ result: { status: 'draft' }, proposal: { state: 'applied' } });
  });

  it('resolves a rejection the same way', async () => {
    const { tools, resolveCalls } = rig({
      capabilities: { elicitation: {} },
      dispatch: async () => ({ kind: 'proposal', proposal }),
    });
    const context = { mcpReq: { elicitInput: async () => ({ action: 'accept', content: { decision: 'reject' } }) } };
    await tool(tools, 'execute').handler({ code: writeCode }, context);
    expect(resolveCalls).toEqual([{ id: 'prop_fictive_1', decision: 'reject' }]);
  });

  it('leaves the proposal pending when the person dismisses the form', async () => {
    const { tools, resolveCalls } = rig({
      capabilities: { elicitation: {} },
      dispatch: async () => ({ kind: 'proposal', proposal }),
    });
    for (const answer of [{ action: 'decline' }, { action: 'cancel' }, { action: 'accept', content: { decision: 'maybe' } }, null]) {
      const context = { mcpReq: { elicitInput: async () => answer } };
      const result = await tool(tools, 'execute').handler({ code: writeCode }, context);
      expect(resolveCalls).toHaveLength(0);
      expect(bodyOf(result).data).toMatchObject({ kind: 'proposal', proposal: { id: 'prop_fictive_1' } });
    }
  });

  it('falls back to ASTRÉE MS when the elicitation call itself fails', async () => {
    const { tools, resolveCalls } = rig({
      capabilities: { elicitation: {} },
      dispatch: async () => ({ kind: 'proposal', proposal }),
    });
    const context = {
      mcpReq: {
        elicitInput: async () => {
          throw new Error('client does not answer');
        },
      },
    };
    const result = await tool(tools, 'execute').handler({ code: writeCode }, context);
    expect(resolveCalls).toHaveLength(0);
    expect(bodyOf(result).data).toMatchObject({ kind: 'proposal', proposal: { id: 'prop_fictive_1' } });
  });

  it('does not elicit proposals already located in ASTRÉE MS', async () => {
    let elicited = 0;
    const { tools, resolveCalls } = rig({
      capabilities: { elicitation: {} },
      dispatch: async () => ({ kind: 'proposal', proposal: { ...proposal, location: 'astree' } }),
    });
    const context = {
      mcpReq: {
        elicitInput: async () => {
          elicited += 1;
          return { action: 'accept', content: { decision: 'approve' } };
        },
      },
    };
    const result = await tool(tools, 'execute').handler({ code: writeCode }, context);
    expect(elicited).toBe(0);
    expect(resolveCalls).toHaveLength(0);
    expect(bodyOf(result).data).toMatchObject({ kind: 'proposal', proposal: { location: 'astree' } });
  });

  it('does not claim elicitation support when the client never declared the capability', async () => {
    let elicited = 0;
    const { tools, dispatchCalls, resolveCalls } = rig({
      capabilities: { roots: { listChanged: true } },
      dispatch: async () => ({ kind: 'proposal', proposal }),
    });
    const context = {
      mcpReq: {
        elicitInput: async () => {
          elicited += 1;
          return { action: 'accept', content: { decision: 'approve' } };
        },
      },
    };
    const result = await tool(tools, 'execute').handler({ code: writeCode }, context);
    expect(dispatchCalls[0]?.opts.supportsElicitation).toBe(false);
    expect(elicited).toBe(0);
    expect(resolveCalls).toHaveLength(0);
    expect(bodyOf(result).data).toMatchObject({ kind: 'proposal' });
  });

  it('supports the legacy context.elicit shim', async () => {
    const { tools, resolveCalls } = rig({
      dispatch: async () => ({ kind: 'proposal', proposal }),
    });
    const context = { elicit: async () => ({ decision: 'approve' }) };
    const result = await tool(tools, 'execute').handler({ code: writeCode }, context);
    expect(resolveCalls).toEqual([{ id: 'prop_fictive_1', decision: 'approve' }]);
    expect(bodyOf(result).data).toMatchObject({ result: { applied: true } });
  });

  it('bounds the diff text shown in the approval form', async () => {
    const elicitCalls: { message: string }[] = [];
    const { tools } = rig({
      capabilities: { elicitation: {} },
      dispatch: async () => ({
        kind: 'proposal',
        proposal: { ...proposal, diff: { blob: 'x'.repeat(100_000) } },
      }),
    });
    const context = {
      mcpReq: {
        elicitInput: async (params: { message: string }) => {
          elicitCalls.push(params);
          return { action: 'decline' };
        },
      },
    };
    await tool(tools, 'execute').handler({ code: writeCode }, context);
    expect(elicitCalls).toHaveLength(1);
    const [bounded] = elicitCalls;
    if (!bounded) throw new Error('expected one elicitation request');
    expect(bounded.message.length).toBeLessThan(20_000);
    expect(bounded.message).toContain('truncated');
  });
});
