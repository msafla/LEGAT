import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MCP_OPERATIONS, OPERATIONS, PARITY_EXCEPTIONS } from '../../src/server/openapi/catalog';

// SPEC §16.2/§17.3/§18.2 exceptions. The owner decided on 2026-12-19 to
// expose instance.get, instance.update and organisations.create through MCP
// with the existing organisation scopes and each key's direct/approval mode.
const DOCUMENTED_EXCEPTIONS = [
  'accounts.list',
  'accounts.update',
  'accounts.revokeSessions',
  'members.create',
  'members.update',
  'members.delete',
  'keys.list',
  'keys.create',
  'keys.revoke',
  'proposals.approve',
  'proposals.reject',
  'retention.purge',
  'organisations.delete',
  'backups.restore',
].sort();

describe('operation catalog parity', () => {
  it('contains only the documented UI/API/MCP exceptions', () => {
    expect(PARITY_EXCEPTIONS.map((item) => item.id).sort()).toEqual(DOCUMENTED_EXCEPTIONS);
    expect(PARITY_EXCEPTIONS.find((item) => item.id === 'retention.purge')).toMatchObject({ ui: true, api: false, mcp: false });
    expect(PARITY_EXCEPTIONS.find((item) => item.id === 'organisations.delete')).toMatchObject({ ui: true, api: false, mcp: false });
    expect(PARITY_EXCEPTIONS.find((item) => item.id === 'backups.restore')).toMatchObject({ ui: true, api: true, mcp: false });
  });

  it('has a dispatch branch for every MCP operation and no unknown operation branch', () => {
    const source = readFileSync(join(process.cwd(), 'src/server/mcp/dispatch.ts'), 'utf8');
    const branches = new Set([...source.matchAll(/case '([^']+)'/g)].flatMap((match) => (match[1] ? [match[1]] : [])));
    const catalogIds = new Set(OPERATIONS.map((item) => item.id));
    const missing = MCP_OPERATIONS.map((item) => item.id).filter((id) => !branches.has(id));
    const unknown = [...branches].filter((id) => !catalogIds.has(id));
    expect(missing).toEqual([]);
    expect(unknown).toEqual([]);
  });
});
