import { createServer, type Server } from 'node:http';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * End-to-end stdio wiring test: spawns the real MCP server (src/mcp/server.ts
 * through tsx, like `npm run dev` does) and drives it with the real MCP client
 * SDK over stdio. The backend is a fictive loopback HTTP server — no external
 * network, no real data. This exercises the full path:
 * stdio → server.ts → registerCodeMode → QuickJS worker sandbox →
 * BackendClient → loopback backend → envelope → stdio → client.
 */

const API_KEY = 'fictive-mcp-key';
const ROOT = fileURLToPath(new URL('../..', import.meta.url));

const CATALOG = {
  items: [
    { id: 'organisations.list', method: 'get', path: '/api/v1/orgs', scope: 'organisations:read', summary: 'List organisations' },
    { id: 'controllerRecords.create', method: 'post', path: '/api/v1/orgs/{orgId}/controller-records', scope: 'controller_records:write', summary: 'Create a controller record draft' },
  ],
};

const seen = {
  auth: [] as (string | undefined)[],
  dispatch: [] as { operation: string; arguments: unknown; clientName?: string; supportsElicitation?: boolean; language?: string }[],
};

function startBackend(): Promise<{ server: Server; url: string }> {
  const server = createServer((req, res) => {
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    seen.auth.push(req.headers.authorization);
    if (req.headers.authorization !== `Bearer ${API_KEY}`) {
      send(401, { code: 'invalid_authorization' });
      return;
    }
    if (req.method === 'GET' && req.url === '/api/v1/mcp/catalog') {
      send(200, CATALOG);
      return;
    }
    if (req.method === 'POST' && req.url === '/api/v1/mcp/dispatch') {
      let raw = '';
      req.on('data', (chunk) => {
        raw += String(chunk);
      });
      req.on('end', () => {
        const body = JSON.parse(raw) as { operation: string; arguments: unknown; clientName?: string; supportsElicitation?: boolean; language?: string };
        seen.dispatch.push(body);
        if (body.operation === 'organisations.list') {
          // The apiKey field must be redacted by the adapter before reaching the client.
          send(200, { kind: 'result', result: { items: [{ id: 'org_fictive', name: 'Fictive Org' }], apiKey: 'sk-fictive-stdio' } });
          return;
        }
        if (body.operation === 'controllerRecords.create') {
          // Emulates the backend rule: without elicitation support the proposal
          // is located in LEGAT (SPEC 18.4 fallback).
          send(200, {
            kind: 'proposal',
            proposal: {
              id: 'prop_fictive_stdio',
              location: body.supportsElicitation ? 'assistant' : 'astree',
              summary: 'Fictive draft creation',
              diff: { requested: body.arguments },
              warnings: [],
            },
          });
          return;
        }
        send(404, { code: 'operation_not_found' });
      });
      return;
    }
    send(404, { code: 'not_found' });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address !== null ? address.port : 0;
      resolve({ server, url: `http://127.0.0.1:${port}` });
    });
  });
}

let backend: Server | undefined;
let client: Client | undefined;
let transport: StdioClientTransport | undefined;
let childStderr = '';

/** The connected client, or a clear test failure instead of a non-null assertion. */
function mcp(): Client {
  if (!client) throw new Error('MCP client is not connected');
  return client;
}

beforeAll(async () => {
  const started = await startBackend();
  backend = started.server;
  transport = new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(new URL('node_modules/tsx/dist/cli.mjs', `file://${ROOT}/`)), fileURLToPath(new URL('src/mcp/server.ts', `file://${ROOT}/`))],
    cwd: ROOT,
    env: {
      PATH: process.env.PATH ?? '',
      HOME: process.env.HOME ?? '',
      ASTREE_MCP_BACKEND_URL: started.url,
      ASTREE_MCP_API_KEY: API_KEY,
    },
    stderr: 'pipe',
  });
  transport.stderr?.on('data', (chunk: Buffer) => {
    childStderr += String(chunk);
  });
  client = new Client({ name: 'astree-stdio-test', version: '0.1.0' }, { capabilities: {} });
  await client.connect(transport);
}, 60_000);

afterAll(async () => {
  await client?.close().catch(() => {});
  await transport?.close().catch(() => {});
  backend?.close();
});

function toolText(result: { content: unknown }): string {
  const content = result.content as { type: string; text?: string }[];
  return content.map((block) => block.text ?? '').join('\n');
}

describe('MCP stdio wiring (real server process, fictive loopback backend)', () => {
  it('lists the code-mode tools and the guided prompts', async () => {
    expect(mcp().getServerVersion()).toMatchObject({ name: 'legat', version: '0.1.0' });
    const tools = await mcp().listTools();
    const names = tools.tools.map((tool) => tool.name);
    expect(names).toContain('search_api');
    expect(names).toContain('execute');
    const execute = tools.tools.find((tool) => tool.name === 'execute');
    expect(execute?.description).toContain('QuickJS');

    const prompts = await mcp().listPrompts();
    const promptNames = prompts.prompts.map((prompt) => prompt.name);
    expect(promptNames).toContain('declare-breach');
    expect(promptNames).toContain('explain-term');
    expect(promptNames.length).toBe(9);
  });

  it('serves a guided prompt', async () => {
    const prompt = await mcp().getPrompt({ name: 'explain-term', arguments: { language: 'en' } });
    const text = prompt.messages.map((message) => (message.content as { text?: string }).text ?? '').join('\n');
    expect(text).toContain('Organisation');
    expect(text).toContain('search_api');
  });

  it('answers search_api with TypeScript declarations', async () => {
    const result = await mcp().callTool({ name: 'search_api', arguments: { query: 'organisations' } });
    const text = toolText(result);
    expect(text).toContain('declare const astree');
    expect(text).toContain('organisations_list');
  });

  it('runs execute through the real QuickJS sandbox and the loopback backend', async () => {
    const result = await mcp().callTool({
      name: 'execute',
      arguments: { code: `const r = await astree.organisations_list({}); return r;` },
    });
    const body = JSON.parse(toolText(result)) as Record<string, unknown>;
    expect(body.status).toBe('ok');
    expect(body.trust).toBe('untrusted_data');
    expect(body.data).toEqual({ items: [{ id: 'org_fictive', name: 'Fictive Org' }] });
    expect(body.calls).toBe(1);
    // Secret-shaped fields are redacted on the way out.
    expect(toolText(result)).not.toContain('sk-fictive-stdio');
    expect(body.sanitized_fields).toEqual(['apiKey']);

    // The backend saw the adapter's dispatch contract and the API key.
    const dispatch = seen.dispatch.find((call) => call.operation === 'organisations.list');
    expect(dispatch).toMatchObject({ clientName: 'mcp-code-mode', supportsElicitation: false, language: 'fr' });
    expect(seen.auth.length).toBeGreaterThan(0);
    for (const header of seen.auth) expect(header).toBe(`Bearer ${API_KEY}`);
  });

  it('falls back to a LEGAT-located proposal when the client has no elicitation capability', async () => {
    const result = await mcp().callTool({
      name: 'execute',
      arguments: { code: `const r = await astree.controllerRecords_create({ orgId: 'org_fictive', data: { name: 'Fictive' } }); return r;` },
    });
    const body = JSON.parse(toolText(result)) as { data: { kind: string; proposal: { id: string; location: string } } };
    expect(body.data.kind).toBe('proposal');
    expect(body.data.proposal.id).toBe('prop_fictive_stdio');
    expect(body.data.proposal.location).toBe('astree');
    const dispatch = seen.dispatch.find((call) => call.operation === 'controllerRecords.create');
    expect(dispatch?.supportsElicitation).toBe(false);
  });

  it('blocks the real clock inside the sandbox over the wire', async () => {
    const result = await mcp().callTool({
      name: 'execute',
      arguments: { code: `try { Date.now(); return 'LEAK'; } catch (e) { return String(e); }` },
    });
    const body = JSON.parse(toolText(result)) as { data: string };
    expect(body.data).not.toBe('LEAK');
    expect(body.data).toContain('clock_unavailable');
  });

  it('survives a non-serializable return value and keeps serving (crash regression)', async () => {
    const crashed = await mcp().callTool({ name: 'execute', arguments: { code: `return () => 1;` } });
    expect(crashed.isError).toBe(true);
    expect(toolText(crashed)).toContain('result_not_serializable');

    const alive = await mcp().callTool({ name: 'execute', arguments: { code: `return 'still alive';` } });
    const body = JSON.parse(toolText(alive)) as { data: string };
    expect(body.data).toBe('still alive');
  }, 60_000);

  it('keeps worker noise out of the stdio protocol channel', async () => {
    // If the sandbox worker's stdout/stderr leaked into the server's stdio,
    // the client would fail to parse subsequent messages. Round-trip once more
    // after all the executions above.
    const result = await mcp().callTool({ name: 'search_api', arguments: {} });
    expect(toolText(result)).toContain('declare const astree');
    expect(childStderr).not.toContain('SyntaxError');
  });
});
