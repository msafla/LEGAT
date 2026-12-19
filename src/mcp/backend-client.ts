import { request as httpRequest } from 'node:http';

export class McpBackendError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, message: string, status = 500) {
    super(message);
    this.name = 'McpBackendError';
    this.code = code;
    this.status = status;
  }
}

export type McpCatalogItem = {
  id: string;
  method: string;
  path: string;
  scope: string;
  summary: string;
};

type DispatchOptions = {
  clientName?: string;
  supportsElicitation?: boolean;
  language?: 'fr' | 'en';
};

function loopbackHttpOrigin(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new McpBackendError('backend_unavailable', 'Invalid ASTREE_MCP_BACKEND_URL');
  }
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '::1'].includes(url.hostname)) {
    throw new McpBackendError('backend_unavailable', 'MCP backend origin must be loopback HTTP');
  }
  return url;
}

/** Loopback-only HTTP client. The API key never appears in logs or errors. */
export class BackendClient {
  private readonly origin: URL;
  private readonly apiKey: string;

  constructor(env: NodeJS.ProcessEnv = process.env) {
    this.origin = loopbackHttpOrigin(env.ASTREE_MCP_BACKEND_URL ?? 'http://127.0.0.1:4318');
    this.apiKey = env.ASTREE_MCP_API_KEY ?? '';
  }

  private request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    if (!this.apiKey) throw new McpBackendError('mcp_key_required', 'ASTREE_MCP_API_KEY is required');
    const payload = body === undefined ? null : JSON.stringify(body);
    return new Promise<T>((resolve, reject) => {
      const request = httpRequest(
        new URL(path, this.origin),
        {
          method,
          headers: {
            authorization: `Bearer ${this.apiKey}`,
            accept: 'application/json',
            ...(payload ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) } : {}),
          },
        },
        (response) => {
          const chunks: Buffer[] = [];
          let size = 0;
          response.on('data', (chunk: Buffer) => {
            size += chunk.length;
            if (size > 2 * 1024 * 1024) {
              request.destroy(new McpBackendError('backend_response_too_large', 'Backend response too large'));
              return;
            }
            chunks.push(chunk);
          });
          response.on('end', () => {
            const text = Buffer.concat(chunks).toString('utf8');
            let value: unknown;
            try {
              value = JSON.parse(text);
            } catch {
              reject(new McpBackendError('backend_error', 'Invalid backend JSON', response.statusCode ?? 500));
              return;
            }
            const status = response.statusCode ?? 500;
            if (status >= 400) {
              const problem = value as { code?: string; detail?: string; title?: string; error?: { code?: string; message?: string } };
              reject(new McpBackendError(
                problem.code ?? problem.error?.code ?? 'backend_error',
                problem.detail ?? problem.title ?? problem.error?.message ?? 'Backend error',
                status,
              ));
              return;
            }
            resolve(value as T);
          });
        },
      );
      request.setTimeout(30_000, () => request.destroy(new McpBackendError('backend_unavailable', 'Backend request timed out')));
      request.on('error', (error) => {
        reject(error instanceof McpBackendError ? error : new McpBackendError('backend_unavailable', 'Backend is unreachable'));
      });
      if (payload) request.write(payload);
      request.end();
    });
  }

  async catalog(): Promise<McpCatalogItem[]> {
    const value = await this.request<{ items: McpCatalogItem[] }>('GET', '/api/v1/mcp/catalog');
    return value.items;
  }

  async dispatch(operation: string, args: unknown, options: DispatchOptions = {}): Promise<unknown> {
    return this.request('POST', '/api/v1/mcp/dispatch', {
      operation,
      arguments: args,
      clientName: options.clientName ?? 'mcp-code-mode',
      supportsElicitation: options.supportsElicitation ?? false,
      language: options.language ?? 'fr',
    });
  }

  async resolveElicitation(id: string, decision: 'approve' | 'reject'): Promise<unknown> {
    return this.request('POST', `/api/v1/mcp/elicitation/${encodeURIComponent(id)}`, { decision });
  }

  async fallbackElicitation(id: string): Promise<unknown> {
    return this.request('POST', `/api/v1/mcp/elicitation/${encodeURIComponent(id)}/fallback`, {});
  }
}
