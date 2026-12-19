import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { SESSION_COOKIE } from '../../src/server/auth/cookies';
import { createAuthService } from '../../src/server/auth/service';
import { buildApp } from '../../src/server/app';
import { fixedClock } from '../../src/server/clock';
import { loadConfig } from '../../src/server/config';
import { localIdentity } from '../../src/server/core/authz';
import { addMember } from '../../src/server/core/members';
import { createOrganisation } from '../../src/server/core/organisations';
import { createRuntime, type Runtime } from '../../src/server/runtime';
import { HEADERS, TEST_NOW, VALID_CONTROLLER_DATA } from '../helpers';

let app: FastifyInstance | undefined;
let runtime: Runtime | undefined;
let dir: string | undefined;
afterEach(async () => {
  await app?.close();
  runtime?.close();
  if (dir) rmSync(dir, { recursive: true, force: true });
  app = undefined;
  runtime = undefined;
  dir = undefined;
});

describe('wired session authentication', () => {
  it('resolves the cookie in buildApp and enforces each organisation role', async () => {
    dir = mkdtempSync(join(tmpdir(), 'astree-auth-app-'));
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
              return { subject: 'uid=session,dc=example,dc=test', displayName: 'Fictive Session' };
            },
          },
        },
      },
    });
    const login = await service.loginWithPassword('ldap', 'session', 'fictive-password');
    const adminOrg = createOrganisation(runtime, { name: 'Session Admin Org' });
    const readerOrg = createOrganisation(runtime, { name: 'Session Reader Org' });
    const local = localIdentity();
    addMember(runtime, adminOrg.id, { userId: login.user.id, role: 'org_admin' }, local);
    addMember(runtime, readerOrg.id, { userId: login.user.id, role: 'reader' }, local);
    app = await buildApp({ config, runtime, authService: service });
    const cookie = `${SESSION_COOKIE}=${login.token}`;

    const anonymous = await app.inject({ method: 'GET', url: '/api/v1/orgs', headers: HEADERS });
    expect(anonymous.statusCode).toBe(401);
    const me = await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: { ...HEADERS, cookie } });
    expect(me.statusCode).toBe(200);
    expect(me.json().authenticated).toBe(true);

    const read = await app.inject({
      method: 'GET', url: `/api/v1/orgs/${readerOrg.id}/controller-records`, headers: { ...HEADERS, cookie },
    });
    expect(read.statusCode).toBe(200);
    const forbidden = await app.inject({
      method: 'POST', url: `/api/v1/orgs/${readerOrg.id}/controller-records`, headers: { ...HEADERS, cookie }, payload: VALID_CONTROLLER_DATA,
    });
    expect(forbidden.statusCode).toBe(403);
    const allowed = await app.inject({
      method: 'POST', url: `/api/v1/orgs/${adminOrg.id}/controller-records`, headers: { ...HEADERS, cookie }, payload: VALID_CONTROLLER_DATA,
    });
    expect(allowed.statusCode).toBe(201);
  });
});
