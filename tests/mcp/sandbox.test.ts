import { describe, expect, it } from 'vitest';
import { DEFAULT_LIMITS, runSandboxed, SandboxError, type HostCall, type SandboxLimits } from '../../src/mcp/code-mode/sandbox';

/**
 * Focused tests for the real Code Mode sandbox: untrusted JavaScript runs in
 * QuickJS/Wasm inside a worker thread (no mocks of the VM). All data is
 * fictive; the host function is an in-process stub, so no network is involved.
 */

const TOOLS = ['records_list', 'records_create', 'failGeneric', 'failCode', 'syncThrow', 'cyclicValue', 'bigintValue'];

const host: HostCall = async (name, args) => {
  switch (name) {
    case 'records_list':
      return { items: [{ id: 'rec_fictive_1', name: 'Fictive processing' }], total: 1 };
    case 'records_create':
      return { id: 'rec_fictive_2', status: 'draft', received: args };
    case 'failGeneric':
      throw new Error('internal detail: /srv/astree/secret-path.ts:42');
    case 'failCode':
      throw new SandboxError('insufficient_scope');
    case 'syncThrow':
      throw new Error('synchronous boom');
    case 'cyclicValue': {
      const loop: Record<string, unknown> = {};
      loop.self = loop;
      return loop;
    }
    case 'bigintValue':
      return 10n;
    default:
      throw new SandboxError('unknown_operation');
  }
};

function run(code: string, limits: SandboxLimits = DEFAULT_LIMITS, hostFn: HostCall = host) {
  return runSandboxed(code, TOOLS, hostFn, limits);
}

describe('code-mode sandbox: execution and output projection', () => {
  it('returns JSON-serializable values projected through the JSON boundary', async () => {
    const result = await run(`return { text: 'fictive', nested: { list: [1, 2, 3], flag: true, nothing: null } };`);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toEqual({ text: 'fictive', nested: { list: [1, 2, 3], flag: true, nothing: null } });
    expect(result.calls).toBe(0);
    expect(result.logs).toEqual([]);
  });

  it('projects undefined and non-JSON top-level values to clean results or errors', async () => {
    const undef = await run(`return undefined;`);
    expect(undef).toMatchObject({ ok: true, value: null });

    // Regression: these used to crash the whole parent process with an
    // uncaught JSON.parse error. They must fail cleanly and leave the process
    // able to run further sandboxes.
    for (const code of [`return () => 1;`, `return Symbol('fictive');`]) {
      const result = await run(code);
      expect(result.ok).toBe(false);
      if (result.ok) continue;
      expect(result.error).toContain('result_not_serializable');
    }
    const after = await run(`return 'still alive';`);
    expect(after).toMatchObject({ ok: true, value: 'still alive' });
  });

  it('reports syntax errors, thrown errors, BigInt and cyclic returns as clean failures', async () => {
    const syntax = await run(`return (((`);
    expect(syntax.ok).toBe(false);
    if (!syntax.ok) expect(syntax.error).toContain('SyntaxError');

    const thrown = await run(`throw new Error('fictive boom');`);
    expect(thrown.ok).toBe(false);
    if (!thrown.ok) expect(thrown.error).toContain('fictive boom');

    const bigint = await run(`return 10n;`);
    expect(bigint.ok).toBe(false);

    const cyclic = await run(`const o = {}; o.self = o; return o;`);
    expect(cyclic.ok).toBe(false);
  });

  it('captures console output as logs', async () => {
    const result = await run(`console.log('fictive line', { n: 1 }); console.warn('careful'); return 'done';`);
    expect(result.ok).toBe(true);
    expect(result.logs).toEqual(['fictive line {"n":1}', 'careful']);
  });
});

describe('code-mode sandbox: astree namespace and host calls', () => {
  it('exposes only the allowed operations under the frozen astree namespace', async () => {
    const result = await run(`
      const names = Object.keys(astree).sort();
      return { names, frozen: Object.isFrozen(astree) };
    `);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toEqual({ names: [...TOOLS].sort(), frozen: true });
  });

  it('calls the host with JSON args and projects the JSON result back', async () => {
    const result = await run(`
      const listed = await astree.records_list({ orgId: 'org_fictive' });
      const created = await astree.records_create({ orgId: 'org_fictive', data: { name: 'Fictive' } });
      return { listed, created };
    `);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.calls).toBe(2);
    expect(result.value).toEqual({
      listed: { items: [{ id: 'rec_fictive_1', name: 'Fictive processing' }], total: 1 },
      created: { id: 'rec_fictive_2', status: 'draft', received: { orgId: 'org_fictive', data: { name: 'Fictive' } } },
    });
  });

  it('defaults the call input to an empty object', async () => {
    const result = await run(`const r = await astree.records_create(); return r.received;`);
    expect(result).toMatchObject({ ok: true, value: {} });
  });

  it('does not expose unknown operations (host allowlist is never reached)', async () => {
    let hostCalls = 0;
    const countingHost: HostCall = async (name, args) => {
      hostCalls += 1;
      return host(name, args);
    };
    const result = await run(
      `try { await astree.keys_create({}); return 'no-throw'; } catch (e) { return { err: String(e) }; }`,
      DEFAULT_LIMITS,
      countingHost,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toEqual({ err: 'TypeError: not a function' });
    expect(hostCalls).toBe(0);
  });

  it('hides the raw host bridges (__call/__log) from sandboxed code', async () => {
    const result = await run(`
      return {
        call: typeof __call,
        log: typeof __log,
        underscored: Object.getOwnPropertyNames(globalThis).filter((k) => k.startsWith('__')),
      };
    `);
    expect(result).toMatchObject({ ok: true, value: { call: 'undefined', log: 'undefined', underscored: [] } });
    // The namespace still works after the bridges are hidden.
    const viaNamespace = await run(`const r = await astree.records_list({}); return r.total;`);
    expect(viaNamespace).toMatchObject({ ok: true, value: 1 });
  });

  it('lets only stable error codes cross the host boundary', async () => {
    const generic = await run(`try { await astree.failGeneric({}); return 'no-throw'; } catch (e) { return { err: String(e) }; }`);
    expect(generic.ok).toBe(true);
    if (!generic.ok) return;
    expect(generic.value).toEqual({ err: 'AstreeError: request_failed' });
    expect(JSON.stringify(generic.value)).not.toContain('secret-path');

    const coded = await run(`try { await astree.failCode({}); return 'no-throw'; } catch (e) { return { err: String(e) }; }`);
    expect(coded).toMatchObject({ ok: true, value: { err: 'AstreeError: insufficient_scope' } });
  });

  it('survives synchronous host throws and non-serializable host values', async () => {
    for (const tool of ['syncThrow', 'cyclicValue', 'bigintValue']) {
      const result = await run(`try { await astree.${tool}({}); return 'no-throw'; } catch (e) { return { err: String(e) }; }`);
      expect(result.ok).toBe(true);
      if (!result.ok) continue;
      expect(result.value).toEqual({ err: 'AstreeError: request_failed' });
    }
    const after = await run(`return 'still alive';`);
    expect(after).toMatchObject({ ok: true, value: 'still alive' });
  });
});

describe('code-mode sandbox: no network, file, process or real-clock access', () => {
  it('has no network, file, process or host-object globals', async () => {
    const result = await run(`
      return {
        fetch: typeof fetch,
        require: typeof require,
        process: typeof process,
        Buffer: typeof Buffer,
        WebSocket: typeof WebSocket,
        XMLHttpRequest: typeof XMLHttpRequest,
        importScripts: typeof importScripts,
        Deno: typeof Deno,
        Bun: typeof Bun,
        module: typeof module,
        exports: typeof exports,
        setTimeout: typeof setTimeout,
        setInterval: typeof setInterval,
        queueMicrotask: typeof queueMicrotask,
        performance: typeof performance,
        Atomics: typeof Atomics,
      };
    `);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    for (const [global, kind] of Object.entries(result.value as Record<string, string>)) {
      expect(kind, `global ${global} should be absent`).toBe('undefined');
    }
  });

  it('blocks every real-clock entry point while keeping date parsing', async () => {
    const blocked = await run(`
      const out = {};
      try { Date.now(); out.now = 'LEAK'; } catch (e) { out.now = String(e); }
      try { new Date(); out.ctor = 'LEAK'; } catch (e) { out.ctor = String(e); }
      try { Date(); out.fn = 'LEAK'; } catch (e) { out.fn = String(e); }
      try { new Date('2028-01-01').constructor.now(); out.viaCtor = 'LEAK'; } catch (e) { out.viaCtor = String(e); }
      try { Object.getPrototypeOf(new Date('2028-01-01')).constructor.now(); out.viaProto = 'LEAK'; } catch (e) { out.viaProto = String(e); }
      try { Object.getPrototypeOf(Date).now(); out.viaStaticProto = 'LEAK'; } catch (e) { out.viaStaticProto = String(e); }
      return out;
    `);
    expect(blocked.ok).toBe(true);
    if (!blocked.ok) return;
    const value = blocked.value as Record<string, string>;
    for (const [vector, outcome] of Object.entries(value)) {
      expect(outcome, `clock vector ${vector} leaked`).not.toBe('LEAK');
    }
    // Direct and constructor/prototype recovery paths hit the guarded clock.
    for (const vector of ['now', 'ctor', 'fn', 'viaCtor', 'viaProto']) {
      expect(value[vector]).toContain('clock_unavailable');
    }
    // The wrapper does not extend the native class: no static path exists.
    expect(value.viaStaticProto).toContain('TypeError');

    const parsing = await run(`
      const d = new Date('2028-04-15T10:00:00.000Z');
      return { iso: d.toISOString(), utc: Date.UTC(2028, 3, 15), parsed: Date.parse('2028-04-15'), inst: d instanceof Date };
    `);
    expect(parsing).toMatchObject({
      ok: true,
      value: { iso: '2028-04-15T10:00:00.000Z', utc: 1839369600000, parsed: 1839369600000, inst: true },
    });
  });

  it('cannot swap the clock back in', async () => {
    const result = await run(`
      let outcome = 'LEAK';
      try {
        globalThis.Date = Date;
        outcome = typeof Date.now() === 'number' ? 'LEAK' : String(Date.now());
      } catch (e) {
        outcome = String(e);
      }
      return { outcome, now: (() => { try { return Date.now(); } catch (e) { return String(e); } })() };
    `);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const value = result.value as { outcome: string; now: string };
    expect(value.outcome).not.toBe('LEAK');
    expect(value.now).toContain('clock_unavailable');
  });
});

describe('code-mode sandbox: quotas', () => {
  it('interrupts a runaway loop at the wall-clock deadline', async () => {
    const started = Date.now();
    const result = await run(`while (true) {}`, { ...DEFAULT_LIMITS, timeoutMs: 2_000 });
    expect(Date.now() - started).toBeLessThan(15_000);
    expect(result).toMatchObject({ ok: false, error: 'timeout' });
  });

  it('terminates a sandbox whose promise never settles', async () => {
    const result = await run(`await new Promise(() => {}); return 1;`, { ...DEFAULT_LIMITS, timeoutMs: 2_000 });
    expect(result).toMatchObject({ ok: false, error: 'timeout' });
  });

  it('enforces the memory limit', async () => {
    const result = await run(
      `const a = []; for (let i = 0; i < 100000; i++) a.push(new Array(10000).fill(i)); return a.length;`,
      { ...DEFAULT_LIMITS, timeoutMs: 20_000 },
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/out of memory|timeout|allocation/i);
  }, 25_000);

  it('rejects host calls beyond maxHostCalls with too_many_calls', async () => {
    const result = await run(
      `
        for (let i = 0; i < 10; i++) {
          try { await astree.records_list({ i }); } catch (e) { return { stoppedAt: i, err: String(e) }; }
        }
        return 'all-passed';
      `,
      { ...DEFAULT_LIMITS, maxHostCalls: 3 },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toEqual({ stoppedAt: 3, err: 'AstreeError: too_many_calls' });
    expect(result.calls).toBe(4);
  });

  it('truncates logs at maxLogBytes', async () => {
    const result = await run(
      `for (let i = 0; i < 50; i++) console.log('line-' + i + '-' + 'x'.repeat(100)); return 'ok';`,
      { ...DEFAULT_LIMITS, maxLogBytes: 256 },
    );
    expect(result.ok).toBe(true);
    const total = result.logs.reduce((sum, line) => sum + line.length, 0);
    expect(total).toBeLessThanOrEqual(256 + result.logs.length);
    expect(result.logs.length).toBeGreaterThan(0);
    expect(result.logs.length).toBeLessThan(50);
  });

  it('rejects results larger than maxResultBytes', async () => {
    const result = await run(`return { blob: 'y'.repeat(4096) };`, { ...DEFAULT_LIMITS, maxResultBytes: 128 });
    expect(result).toMatchObject({ ok: false, error: 'result_too_large' });
  });
});
