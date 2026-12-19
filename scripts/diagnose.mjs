#!/usr/bin/env node
/**
 * ASTRÉE MS environment diagnostics (`npm run diagnose`).
 *
 * Read-only by design: checks the local toolchain, repository layout, build
 * outputs, port 4318, data directory, ASTREE_* environment and Playwright
 * browsers, then prints a report. Exit code 0 when no critical check fails,
 * 1 otherwise. Never sends anything off the machine: the only network probe
 * is a loopback GET on http://127.0.0.1:4318/health.
 *
 * Usage: node scripts/diagnose.mjs [--data-dir <path>] [--json]
 */
import { existsSync, readdirSync, readFileSync, statSync, accessSync, constants } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, platform } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 4318;
const ORIGIN = `http://127.0.0.1:${PORT}`;

const args = process.argv.slice(2);
const jsonMode = args.includes('--json');
let dataDirFlag;
for (let index = 0; index < args.length; index += 1) {
  if (args[index] === '--data-dir') dataDirFlag = args[index + 1];
}

const results = [];
function check(section, name, status, detail = '') {
  results.push({ section, name, status, detail });
  if (!jsonMode) {
    const icon = status === 'PASS' ? '✔' : status === 'FAIL' ? '✖' : status === 'WARN' ? '⚠' : '·';
    console.log(`${icon} [${status}] ${section} — ${name}${detail ? ` : ${detail}` : ''}`);
  }
}

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

function defaultDataDir(env) {
  if (env.ASTREE_DATA_DIR?.trim()) return env.ASTREE_DATA_DIR;
  if (platform() === 'win32') return join(env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'), 'Astree');
  if (platform() === 'darwin') return join(homedir(), 'Library', 'Application Support', 'Astree');
  return join(env.XDG_DATA_HOME?.trim() || join(homedir(), '.local', 'share'), 'astree');
}

/* ------------------------------------------------------------------------- */
/* 1. Toolchain                                                              */
/* ------------------------------------------------------------------------- */

const pkg = readJson(join(ROOT, 'package.json')) ?? {};
const engines = pkg.engines ?? {};
const nodeVersion = process.version;
const nodeMajor = Number(process.versions.node.split('.')[0]);
const engineRange = engines.node ?? '';
let nodeOk = true;
if (engineRange.includes('>=24')) nodeOk = nodeMajor >= 24;
if (engineRange.includes('<25')) nodeOk = nodeOk && nodeMajor < 25;
check('toolchain', `Node ${nodeVersion} satisfies engines "${engineRange}"`, nodeOk ? 'PASS' : 'FAIL', `expected ${engineRange}`);
check('toolchain', `platform ${platform()}${pkg.os ? ` (package os: ${JSON.stringify(pkg.os)})` : ''}`, pkg.os?.includes(platform()) || !pkg.os ? 'PASS' : 'WARN');
check('toolchain', `npm ${process.env.npm_config_user_agent ?? 'unknown'}`, 'INFO');

/* ------------------------------------------------------------------------- */
/* 2. Repository layout                                                      */
/* ------------------------------------------------------------------------- */

const requiredFiles = [
  'package.json',
  'SPEC.md',
  'index.html',
  'vite.config.ts',
  'content/manifest.json',
  'src/shared/limits.ts',
];
for (const file of requiredFiles) {
  check('repository', file, existsSync(join(ROOT, file)) ? 'PASS' : 'FAIL');
}
// Every migration present in src must also be copied into dist (copy-assets).
const migrationsDir = join(ROOT, 'src', 'server', 'db', 'migrations');
if (existsSync(migrationsDir)) {
  const migrations = readdirSync(migrationsDir).filter((name) => name.endsWith('.sql')).sort();
  check('repository', `migrations present (${migrations.length})`, migrations.length > 0 ? 'PASS' : 'FAIL', migrations.join(', '));
  for (const name of migrations) {
    check('build', `copied migration dist/server/db/migrations/${name}`, existsSync(join(ROOT, 'dist', 'server', 'db', 'migrations', name)) ? 'PASS' : 'WARN', existsSync(join(ROOT, 'dist', 'server', 'db', 'migrations', name)) ? '' : 'run `npm run build:api` (copy-assets)');
  }
} else {
  check('repository', 'src/server/db/migrations/', 'FAIL');
}

/* ------------------------------------------------------------------------- */
/* 3. Dependencies                                                           */
/* ------------------------------------------------------------------------- */

const nodeModules = join(ROOT, 'node_modules');
check('dependencies', 'node_modules/ present', existsSync(nodeModules) ? 'PASS' : 'FAIL', existsSync(nodeModules) ? '' : 'run `npm ci`');
const keyDeps = ['fastify', 'better-sqlite3', 'zod', 'react', 'tsx', 'vite', 'esbuild', '@playwright/test', 'playwright'];
for (const dep of keyDeps) {
  let ok = existsSync(join(nodeModules, dep));
  if (ok) {
    try {
      require.resolve(dep, { paths: [ROOT] });
    } catch {
      ok = false;
    }
  }
  check('dependencies', dep, ok ? 'PASS' : 'FAIL');
}

/* ------------------------------------------------------------------------- */
/* 4. Build outputs                                                          */
/* ------------------------------------------------------------------------- */

const buildOutputs = [
  ['dist/web/index.html', 'web bundle (vite build)'],
  ['dist/server/index.js', 'API bundle (esbuild)'],
  ['dist/mcp/server.js', 'MCP bundle (esbuild)'],
  ['dist/content/manifest.json', 'copied legal content'],
];
for (const [file, label] of buildOutputs) {
  const ok = existsSync(join(ROOT, file));
  check('build', `${label} (${file})`, ok ? 'PASS' : 'WARN', ok ? '' : 'run `npm run build` (or `tsx scripts/dev.ts`)');
}

/* ------------------------------------------------------------------------- */
/* 5. Content version consistency                                            */
/* ------------------------------------------------------------------------- */

const manifest = readJson(join(ROOT, 'content', 'manifest.json'));
let limitsVersion = null;
try {
  const limits = readFileSync(join(ROOT, 'src', 'shared', 'limits.ts'), 'utf8');
  limitsVersion = /CONTENT_VERSION\s*=\s*'([^']+)'/.exec(limits)?.[1] ?? null;
} catch {
  limitsVersion = null;
}
if (manifest?.version && limitsVersion) {
  check(
    'content',
    `content version manifest (${manifest.version}) matches src/shared/limits.ts (${limitsVersion})`,
    manifest.version === limitsVersion ? 'PASS' : 'WARN',
    manifest.version === limitsVersion ? '' : 'bump both together (AGENTS.md)',
  );
} else {
  check('content', 'content version readable', 'WARN', 'manifest.json or limits.ts unreadable');
}

/* ------------------------------------------------------------------------- */
/* 6. Port 4318 / running instance                                           */
/* ------------------------------------------------------------------------- */

let health = null;
try {
  const response = await fetch(`${ORIGIN}/health`, { signal: AbortSignal.timeout(1500) });
  health = { status: response.status, body: await response.json().catch(() => null) };
} catch {
  health = null;
}
if (health?.body?.status === 'ok') {
  check('server', `instance answering on ${ORIGIN}/health`, 'INFO', `schema v${health.body.schemaVersion}, content ${health.body.contentVersion}`);
  try {
    const meta = await (await fetch(`${ORIGIN}/api/meta`, { signal: AbortSignal.timeout(1500) })).json();
    check('server', 'API meta', 'INFO', `api ${meta.apiVersion}, auth ${meta.authMode}, content ${meta.contentVersion}`);
  } catch {
    check('server', 'API meta', 'WARN', 'unreadable');
  }
} else if (health) {
  check('server', `port ${PORT} answers but not with an ASTRÉE MS health payload`, 'WARN', `HTTP ${health.status}`);
} else {
  check('server', `no instance on ${ORIGIN} (port free or filtered)`, 'INFO', 'start one with `npm run dev` / `npm start`');
}

/* ------------------------------------------------------------------------- */
/* 7. Data directory                                                         */
/* ------------------------------------------------------------------------- */

const dataDir = dataDirFlag ?? defaultDataDir(process.env);
check('data', `data directory ${dataDir}`, existsSync(dataDir) ? 'PASS' : 'INFO', existsSync(dataDir) ? '' : 'created on first start');
if (existsSync(dataDir)) {
  try {
    accessSync(dataDir, constants.R_OK | constants.W_OK);
    check('data', 'data directory readable/writable', 'PASS');
  } catch {
    check('data', 'data directory readable/writable', 'FAIL');
  }
  const dbPath = join(dataDir, 'astree.sqlite');
  if (existsSync(dbPath)) {
    const size = statSync(dbPath).size;
    check('data', 'astree.sqlite present', 'INFO', `${size} bytes`);
  } else {
    check('data', 'astree.sqlite present', 'INFO', 'no database yet (first launch)');
  }
  const markerPath = join(dataDir, 'demo-seed.json');
  if (existsSync(markerPath)) {
    const marker = readJson(markerPath);
    const valid = marker?.marker === 'astree-demo-seed';
    check(
      'data',
      'demo marker demo-seed.json',
      valid ? 'INFO' : 'WARN',
      valid ? `demo dataset "${marker.dataset}", clock frozen at ${marker.demoClock}` : 'invalid marker content',
    );
  } else if (existsSync(dbPath)) {
    check('data', 'demo marker demo-seed.json', 'INFO', 'absent — database treated as NON-demo by reset-demo.ts');
  }
  const lockPath = `${dataDir}.lock`;
  check(
    'data',
    `instance lock ${lockPath}`,
    existsSync(lockPath) ? (health ? 'INFO' : 'WARN') : 'PASS',
    existsSync(lockPath) ? (health ? 'held by the running instance' : 'present without a running instance (stale locks expire after 30 s)') : 'free',
  );
  for (const sub of ['backups', 'imports', 'exports', 'restores']) {
    const dir = join(dataDir, sub);
    if (existsSync(dir)) {
      const count = readdirSync(dir).length;
      check('data', `${sub}/ contains ${count} item(s)`, 'INFO');
    }
  }
}

/* ------------------------------------------------------------------------- */
/* 8. ASTREE_* environment (values redacted when sensitive)                  */
/* ------------------------------------------------------------------------- */

const SAFE_VALUES = new Set(['ASTREE_DATA_DIR', 'ASTREE_LISTEN_HOST', 'ASTREE_DEMO', 'ASTREE_DEV', 'ASTREE_PUBLIC_URL', 'ASTREE_TRUST_PROXY', 'ASTREE_AUTH_PROVIDERS', 'ASTREE_SESSION_IDLE_MS', 'ASTREE_BACKUP_INTERVAL_MS', 'ASTREE_BACKUP_RETENTION']);
const envKeys = Object.keys(process.env).filter((key) => key.startsWith('ASTREE_')).sort();
if (envKeys.length === 0) {
  check('environment', 'no ASTREE_* variable set', 'INFO', 'defaults apply (127.0.0.1:4318, OS data dir, auth none)');
}
for (const key of envKeys) {
  const value = SAFE_VALUES.has(key) ? process.env[key] : '••• (redacted)';
  check('environment', key, 'INFO', String(value));
}

/* ------------------------------------------------------------------------- */
/* 9. Playwright browsers (e2e / captures)                                   */
/* ------------------------------------------------------------------------- */

const pwCache = join(homedir(), '.cache', 'ms-playwright');
if (existsSync(pwCache)) {
  const browsers = readdirSync(pwCache).filter((name) => name.startsWith('chromium'));
  check('playwright', 'chromium browser installed', browsers.length > 0 ? 'PASS' : 'WARN', browsers.join(', ') || 'run `npx playwright install chromium`');
} else {
  check('playwright', 'chromium browser installed', 'WARN', 'run `npx playwright install chromium` for `npm run test:e2e` / `npm run capture`');
}

/* ------------------------------------------------------------------------- */
/* Summary                                                                   */
/* ------------------------------------------------------------------------- */

const failures = results.filter((result) => result.status === 'FAIL');
const warnings = results.filter((result) => result.status === 'WARN');

if (jsonMode) {
  console.log(JSON.stringify({ root: ROOT, node: nodeVersion, dataDir, results, failures: failures.length, warnings: warnings.length }, null, 2));
} else {
  console.log('');
  console.log(`Diagnostics complete: ${results.length} checks, ${failures.length} failure(s), ${warnings.length} warning(s).`);
  if (failures.length > 0) {
    console.log('Fix the FAIL lines above, then re-run `node scripts/diagnose.mjs`.');
  }
}
process.exitCode = failures.length > 0 ? 1 : 0;
