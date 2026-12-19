import { McpBackendError } from './backend-client';

export const MAX_RESULT_BYTES = 512 * 1024;

export function envelope(status: string, data: unknown, extra: Record<string, unknown> = {}) {
  const body = { status, data_origin: 'astree_data', trust: 'untrusted_data', data, ...extra };
  const text = JSON.stringify(body);
  if (Buffer.byteLength(text, 'utf8') > MAX_RESULT_BYTES) throw new Error('result_too_large');
  return { content: [{ type: 'text' as const, text }] };
}

export function errorCode(error: unknown): string {
  if (error instanceof McpBackendError) return error.code;
  if (error instanceof Error) return error.message;
  return 'error';
}

export function errorResult(code: string, message = 'Request failed') {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify({ status: 'error', error: { code, message } }) }],
    isError: true,
  };
}

export async function guard(handler: () => Promise<ReturnType<typeof envelope>>) {
  try {
    return await handler();
  } catch (error) {
    return errorResult(errorCode(error), error instanceof Error ? error.message : undefined);
  }
}
