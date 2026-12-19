import { homedir, platform } from 'node:os';
import { join } from 'node:path';
import { MAX_BODY_BYTES, RATE_LIMIT_MAX_REQUESTS, RATE_LIMIT_WINDOW_MS } from '../shared/limits';
import { CURRENT_SCHEMA_VERSION } from './db/migrate';

export type AppMode = 'production' | 'development' | 'demo';
export type AuthConfig = {
  mode: 'none' | 'enabled';
  providers: string[];
  ldapUrl?: string;
  ldapBindDn?: string;
  ldapBindPassword?: string;
  instanceAdmins: string[];
  oidcIssuer?: string;
  oidcClientId?: string;
  oidcClientSecret?: string;
  sessionIdleMs: number;
  sessionAbsoluteMs: number;
};

export type Config = {
  mode: AppMode;
  isDev: boolean;
  host: string;
  listenHost: string;
  port: number;
  canonicalOrigin: string;
  devOrigin: string;
  allowedOrigins: string[];
  allowedHosts: string[];
  dataDir: string;
  webDistDir: string;
  schemaVersion: number;
  bodyLimitBytes: number;
  rateLimitMaxRequests: number;
  rateLimitWindowMs: number;
  publicUrl: string;
  localOrigin: string;
  trustProxy: boolean;
  secureCookies: boolean;
  auth: AuthConfig;
  demo: boolean;
  backupIntervalMs: number;
  backupRetention: number;
};

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);
export function isLoopbackUrl(url: URL): boolean {
  return LOOPBACK_HOSTS.has(url.hostname);
}

export function loadAuthConfig(env: NodeJS.ProcessEnv): AuthConfig {
  const providers = (env.ASTREE_AUTH_PROVIDERS ?? '')
    .split(',')
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  for (const provider of providers) {
    if (provider !== 'ldap' && provider !== 'oidc') throw new Error(`unsupported auth provider: ${provider}`);
  }
  if (providers.includes('ldap') && !env.ASTREE_LDAP_URL) throw new Error('ASTREE_LDAP_URL is required for LDAP');
  if (providers.includes('oidc') && (!env.ASTREE_OIDC_ISSUER || !env.ASTREE_OIDC_CLIENT_ID)) {
    throw new Error('ASTREE_OIDC_ISSUER and ASTREE_OIDC_CLIENT_ID are required for OIDC');
  }
  return {
    mode: providers.length > 0 ? 'enabled' : 'none',
    providers,
    ldapUrl: env.ASTREE_LDAP_URL,
    ldapBindDn: env.ASTREE_LDAP_BIND_DN,
    ldapBindPassword: env.ASTREE_LDAP_BIND_PASSWORD,
    instanceAdmins: (env.ASTREE_INSTANCE_ADMINS ?? '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean),
    oidcIssuer: env.ASTREE_OIDC_ISSUER,
    oidcClientId: env.ASTREE_OIDC_CLIENT_ID,
    oidcClientSecret: env.ASTREE_OIDC_CLIENT_SECRET,
    sessionIdleMs: positiveInteger(env.ASTREE_SESSION_IDLE_MS, 8 * 60 * 60 * 1000, 'ASTREE_SESSION_IDLE_MS'),
    sessionAbsoluteMs: positiveInteger(
      env.ASTREE_SESSION_ABSOLUTE_MS,
      12 * 60 * 60 * 1000,
      'ASTREE_SESSION_ABSOLUTE_MS',
    ),
  };
}

export function resolvePublicUrl(env: NodeJS.ProcessEnv, auth: AuthConfig): URL {
  const raw = env.ASTREE_PUBLIC_URL?.trim();
  if (!raw) return new URL('http://127.0.0.1:4318');
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('invalid ASTREE_PUBLIC_URL');
  }
  if (url.pathname !== '/' || url.search || url.hash || url.username || url.password) {
    throw new Error('ASTREE_PUBLIC_URL must be an origin only');
  }
  if (!isLoopbackUrl(url)) {
    if (url.protocol !== 'https:') throw new Error('non-loopback ASTREE_PUBLIC_URL requires HTTPS');
    if (auth.mode === 'none') throw new Error('non-loopback ASTREE_PUBLIC_URL requires authentication');
  }
  return url;
}

export function defaultDataDir(env: NodeJS.ProcessEnv = process.env): string {
  if (env.ASTREE_DATA_DIR?.trim()) return env.ASTREE_DATA_DIR;
  if (platform() === 'win32') return join(env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'), 'Astree');
  if (platform() === 'darwin') return join(homedir(), 'Library', 'Application Support', 'Astree');
  return join(env.XDG_DATA_HOME?.trim() || join(homedir(), '.local', 'share'), 'astree');
}

export function resolveListenHost(env: NodeJS.ProcessEnv = process.env): string {
  const value = env.ASTREE_LISTEN_HOST ?? '127.0.0.1';
  if (value !== '127.0.0.1' && value !== '0.0.0.0') {
    throw new Error('ASTREE_LISTEN_HOST must be 127.0.0.1 or 0.0.0.0');
  }
  return value;
}

function positiveInteger(value: string | undefined, fallback: number, name: string): number {
  if (!value) return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) throw new Error(`${name} must be a positive integer`);
  return parsed;
}

export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
  overrides: Partial<Config> = {},
): Config {
  const demo = env.ASTREE_DEMO === '1';
  const mode: AppMode = demo
    ? 'demo'
    : env.NODE_ENV === 'development' || env.ASTREE_DEV === '1'
      ? 'development'
      : 'production';
  const auth = loadAuthConfig(env);
  const publicUrl = resolvePublicUrl(env, auth);
  const host = '127.0.0.1';
  const port = 4318;
  const localOrigin = `http://${host}:${port}`;
  const devOrigin = 'http://127.0.0.1:5173';
  const origins = [...new Set([publicUrl.origin, localOrigin])];
  const hosts = [...new Set([publicUrl.host, `${host}:${port}`, 'localhost:4318', '127.0.0.1', 'localhost'])];
  return {
    mode,
    isDev: mode !== 'production',
    host,
    listenHost: resolveListenHost(env),
    port,
    canonicalOrigin: publicUrl.origin,
    devOrigin,
    allowedOrigins: mode === 'development' ? [...origins, devOrigin] : origins,
    allowedHosts: hosts,
    dataDir: defaultDataDir(env),
    webDistDir: join(process.cwd(), 'dist', 'web'),
    schemaVersion: CURRENT_SCHEMA_VERSION,
    bodyLimitBytes: MAX_BODY_BYTES,
    rateLimitMaxRequests: positiveInteger(env.ASTREE_RATE_LIMIT_MAX_REQUESTS, RATE_LIMIT_MAX_REQUESTS, 'ASTREE_RATE_LIMIT_MAX_REQUESTS'),
    rateLimitWindowMs: positiveInteger(env.ASTREE_RATE_LIMIT_WINDOW_MS, RATE_LIMIT_WINDOW_MS, 'ASTREE_RATE_LIMIT_WINDOW_MS'),
    publicUrl: publicUrl.origin,
    localOrigin,
    trustProxy: env.ASTREE_TRUST_PROXY === '1',
    secureCookies: publicUrl.protocol === 'https:',
    auth,
    demo,
    backupIntervalMs: positiveInteger(env.ASTREE_BACKUP_INTERVAL_MS, 24 * 60 * 60 * 1000, 'ASTREE_BACKUP_INTERVAL_MS'),
    backupRetention: positiveInteger(env.ASTREE_BACKUP_RETENTION, 12, 'ASTREE_BACKUP_RETENTION'),
    ...overrides,
  };
}
