import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createAuthService } from '../../src/server/auth/service';
import { localIdentity, hasScope } from '../../src/server/core/authz';
import { addMember } from '../../src/server/core/members';
import { createOrganisation } from '../../src/server/core/organisations';
import { fixedClock } from '../../src/server/clock';
import { loadConfig } from '../../src/server/config';
import { createRuntime, type Runtime } from '../../src/server/runtime';
import { TEST_NOW } from '../helpers';

let runtime: Runtime | undefined;
let dir: string | undefined;
afterEach(() => {
  runtime?.close();
  if (dir) rmSync(dir, { recursive: true, force: true });
  runtime = undefined;
  dir = undefined;
});

describe('per-organisation session roles', () => {
  it('does not leak an org_admin grant into an organisation where the user is a reader', async () => {
    dir = mkdtempSync(join(tmpdir(), 'astree-org-roles-'));
    const config = loadConfig({
      ASTREE_DATA_DIR: dir,
      ASTREE_AUTH_PROVIDERS: 'ldap',
      ASTREE_LDAP_URL: 'ldaps://ldap.example.test/dc=example,dc=test?uid',
    });
    runtime = createRuntime(config, fixedClock(TEST_NOW));
    const service = createAuthService(runtime, {
      providers: {
        password: {
          ldap: {
            async authenticate() {
              return { subject: 'uid=reader,dc=example,dc=test', displayName: 'Fictive Reader' };
            },
          },
        },
      },
    });
    const login = await service.loginWithPassword('ldap', 'reader', 'fictive-password');
    const adminOrg = createOrganisation(runtime, { name: 'Admin Org' });
    const readerOrg = createOrganisation(runtime, { name: 'Reader Org' });
    const local = localIdentity();
    addMember(runtime, adminOrg.id, { userId: login.user.id, role: 'org_admin' }, local);
    addMember(runtime, readerOrg.id, { userId: login.user.id, role: 'reader' }, local);

    const identity = service.resolveSessionIdentity(login.token);
    expect(identity?.orgRoles?.[adminOrg.id]).toBe('org_admin');
    expect(identity?.orgRoles?.[readerOrg.id]).toBe('reader');
    expect(identity && hasScope(identity, 'controller_records:validate', adminOrg.id)).toBe(true);
    expect(identity && hasScope(identity, 'controller_records:validate', readerOrg.id)).toBe(false);
    expect(identity && hasScope(identity, 'controller_records:read', readerOrg.id)).toBe(true);
  });
});
