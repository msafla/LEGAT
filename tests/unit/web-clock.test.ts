import { afterEach, describe, expect, it, vi } from 'vitest';

const REAL_NOW = Date.parse('2026-01-01T00:00:00.000Z');
const SERVER_NOW = Date.parse('2028-04-15T10:00:00.000Z');

async function loadClientWithResponse(headers: Record<string, string>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      new Response('{}', {
        status: 200,
        headers: { 'content-type': 'application/json', ...headers },
      }),
    ),
  );
  return import('../../src/web/lib/api');
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.resetModules();
});

describe('web server clock', () => {
  it('keeps a normal server clock ticking from the captured offset', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(REAL_NOW);
    const { api, getServerNow } = await loadClientWithResponse({
      date: new Date(REAL_NOW + 5000).toUTCString(),
    });
    await api.getInstance();

    expect(getServerNow(REAL_NOW + 1000)).toBe(REAL_NOW + 6000);
    expect(getServerNow(REAL_NOW + 10_000)).toBe(REAL_NOW + 15_000);
  });

  it('keeps an explicitly frozen injectable clock absolute', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(REAL_NOW);
    const { api, getServerNow } = await loadClientWithResponse({
      'x-astree-server-time': new Date(SERVER_NOW).toISOString(),
      'x-astree-clock-frozen': '1',
    });
    await api.getInstance();

    expect(getServerNow(REAL_NOW)).toBe(SERVER_NOW);
    expect(getServerNow(REAL_NOW + 999_999)).toBe(SERVER_NOW);
  });
});
