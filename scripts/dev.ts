/**
 * ASTRÉE MS development launcher.
 *
 *   tsx scripts/dev.ts [--demo] [--vite] [--build | --no-build] [--data-dir <path>]
 *
 * What it does:
 *   1. Builds what the runtime needs and copies the runtime assets
 *      (`npm run build:web`, `npm run build:api` which bundles the API/MCP and
 *      runs `scripts/copy-assets.mjs` for migrations, content, fonts and
 *      licences). Builds are skipped when outputs are fresh, forced with
 *      `--build`, skipped entirely with `--no-build`. Typecheck is deliberately
 *      not run here (`npm run typecheck` stays the fast inner loop).
 *   2. With `--demo`, seeds the fictitious 2028 dataset (clock frozen at
 *      2028-04-15T10:00:00Z) into a dedicated data directory when empty, and
 *      refuses to start on a non-demo database.
 *   3. Starts the server child (`node dist/server/index.js`, port 4318) and,
 *      with `--vite`, a second child: the Vite dev server on 5173 (HMR, proxying
 *      /api to 4318 as configured in vite.config.ts).
 *   4. Manages the children cleanly: waits for /health before printing the
 *      URLs, forwards SIGINT/SIGTERM to every child, shuts the whole group down
 *      when any child exits unexpectedly, and never leaves an orphan behind.
 *
 * Env: ASTREE_DATA_DIR is honoured when --data-dir is absent. All other
 * ASTREE_* variables pass through to the server child unchanged.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { databaseExists, isDemoDataDir } from './demo-data';
import { seedDemo } from './seed-demo';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 4318;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const HEALTH_URL = `${ORIGIN}/health`;
const READY_TIMEOUT_MS = 30_000;
const SHUTDOWN_GRACE_MS = 5_000;

const SKIP_DIRS = new Set(['node_modules', 'dist', '.git', 'data', 'tmp-captures', 'test-results', 'playwright-report', 'coverage']);

type Args = {
  demo: boolean;
  vite: boolean;
  build: 'auto' | 'force' | 'never';
  dataDir?: string;
  help: boolean;
};

class DevError extends Error {}

function parseArgs(argv: string[]): Args {
  const args: Args = { demo: false, vite: false, build: 'auto', help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--demo') args.demo = true;
    else if (arg === '--vite') args.vite = true;
    else if (arg === '--build') args.build = 'force';
    else if (arg === '--no-build') args.build = 'never';
    else if (arg === '--data-dir') {
      const value = argv[index + 1];
      if (!value) throw new DevError('--data-dir requires a path');
      args.dataDir = value;
      index += 1;
    } else if (arg === '--help' || arg === '-h') args.help = true;
    else throw new DevError(`unknown argument: ${arg}`);
  }
  return args;
}

const USAGE = `Usage: tsx scripts/dev.ts [--demo] [--vite] [--build | --no-build] [--data-dir <path>]

Builds the web/API bundles and copies runtime assets, then starts ASTRÉE MS on
${ORIGIN} (port ${PORT}).

Options:
  --demo           Demo mode: ASTREE_DEMO=1, clock frozen at 2028-04-15T10:00:00Z,
                   fictitious dataset seeded into <root>/data/demo when empty
  --vite           Also start the Vite dev server on http://127.0.0.1:5173 (HMR,
                   /api proxied to ${PORT}); skips the web build
  --build          Force a rebuild even when outputs look fresh
  --no-build       Skip builds and asset copy entirely (use existing dist/)
  --data-dir <p>   Data directory (default: ASTREE_DATA_DIR, then <root>/data/dev
                   or <root>/data/demo with --demo)
  -h, --help       Show this help`;

/* ------------------------------------------------------------------------- */
/* Build orchestration                                                       */
/* ------------------------------------------------------------------------- */

function newestMtimeMs(path: string): number {
  if (!existsSync(path)) return 0;
  const stat = statSync(path);
  if (stat.isFile()) return stat.mtimeMs;
  let newest = stat.mtimeMs;
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    if (entry.isDirectory() && SKIP_DIRS.has(entry.name)) continue;
    newest = Math.max(newest, newestMtimeMs(join(path, entry.name)));
  }
  return newest;
}

function run(command: string, args: string[], label: string): void {
  console.log(`\n▶ ${label}`);
  const result = spawnSync(command, args, { cwd: ROOT, stdio: 'inherit', env: process.env });
  if (result.error) throw new DevError(`${label} failed to start: ${result.error.message}`);
  if (result.status !== 0) throw new DevError(`${label} failed with exit code ${String(result.status)}`);
}

function npmRunner(): string {
  return process.platform === 'win32' ? 'npm.cmd' : 'npm';
}

function ensureBuild(args: Args): void {
  if (args.build === 'never') {
    console.log('▶ builds skipped (--no-build)');
    if (!existsSync(join(ROOT, 'dist', 'server', 'index.js'))) {
      console.warn('  warning: dist/server/index.js is missing — the server child will not start.');
    }
    return;
  }
  const webOutput = join(ROOT, 'dist', 'web', 'index.html');
  const apiOutput = join(ROOT, 'dist', 'server', 'index.js');
  const webSources = newestMtimeMs(join(ROOT, 'src', 'web'));
  const sharedSources = newestMtimeMs(join(ROOT, 'src', 'shared'));
  const apiSources = Math.max(newestMtimeMs(join(ROOT, 'src', 'server')), newestMtimeMs(join(ROOT, 'src', 'mcp')));
  const configSources = Math.max(
    newestMtimeMs(join(ROOT, 'package.json')),
    newestMtimeMs(join(ROOT, 'vite.config.ts')),
    newestMtimeMs(join(ROOT, 'index.html')),
  );

  const webStale = !existsSync(webOutput) || Math.max(webSources, sharedSources, configSources) > statSync(webOutput).mtimeMs;
  const apiStale = !existsSync(apiOutput) || Math.max(apiSources, sharedSources, configSources) > statSync(apiOutput).mtimeMs;

  if (args.vite && args.build !== 'force') {
    console.log('▶ build:web skipped (--vite serves the web from memory)');
  } else if (args.build === 'force' || webStale) {
    run(npmRunner(), ['run', 'build:web'], 'build:web (vite build)');
  } else {
    console.log('▶ build:web skipped (dist/web is fresh)');
  }
  if (args.build === 'force' || apiStale) {
    run(npmRunner(), ['run', 'build:api'], 'build:api (esbuild bundle + copy-assets)');
  } else {
    console.log('▶ build:api skipped (dist/server is fresh)');
    // Keep migrations/content/public/licences in sync even without a rebundle.
    run(process.execPath, [join(ROOT, 'scripts', 'copy-assets.mjs')], 'copy-assets');
  }
}

/* ------------------------------------------------------------------------- */
/* Health polling                                                            */
/* ------------------------------------------------------------------------- */

async function healthOnce(timeoutMs: number): Promise<{ ok: boolean; body?: unknown }> {
  try {
    const response = await fetch(HEALTH_URL, { signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) return { ok: false };
    return { ok: true, body: await response.json() };
  } catch {
    return { ok: false };
  }
}

async function waitForHealth(child: ChildProcess, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) return false;
    const health = await healthOnce(1000);
    if (health.ok) return true;
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 250));
  }
  return false;
}

/* ------------------------------------------------------------------------- */
/* Child process group                                                       */
/* ------------------------------------------------------------------------- */

type ManagedChild = { name: string; process: ChildProcess };

function startGroup(children: ManagedChild[], onUnexpectedExit: (code: number) => void): () => void {
  let shuttingDown = false;
  const shutdown = (signal: NodeJS.Signals | 'SIGKILL' = 'SIGTERM') => {
    if (shuttingDown) return;
    shuttingDown = true;
    for (const child of children) {
      if (child.process.exitCode === null && child.process.signalCode === null) {
        child.process.kill(signal);
      }
    }
    const forceTimer = setTimeout(() => {
      for (const child of children) {
        if (child.process.exitCode === null && child.process.signalCode === null) child.process.kill('SIGKILL');
      }
    }, SHUTDOWN_GRACE_MS);
    forceTimer.unref();
  };

  for (const child of children) {
    child.process.once('exit', (code, signal) => {
      if (shuttingDown) return;
      const exitCode = code ?? (signal ? 1 : 0);
      console.error(`\n✖ ${child.name} exited unexpectedly (code ${String(code)}, signal ${String(signal)}) — shutting down the group.`);
      shutdown('SIGTERM');
      onUnexpectedExit(exitCode === 0 ? 1 : exitCode);
    });
    child.process.once('error', (error) => {
      if (shuttingDown) return;
      console.error(`\n✖ ${child.name} failed to start: ${error.message}`);
      shutdown('SIGTERM');
      onUnexpectedExit(1);
    });
  }

  const onSignal = (signal: NodeJS.Signals) => {
    console.log(`\n▶ received ${signal}, stopping children…`);
    shutdown(signal);
    const forceExit = setTimeout(() => process.exit(0), SHUTDOWN_GRACE_MS + 1000);
    forceExit.unref();
  };
  process.once('SIGINT', () => onSignal('SIGINT'));
  process.once('SIGTERM', () => onSignal('SIGTERM'));
  process.once('exit', () => shutdown('SIGKILL'));

  return () => shutdown('SIGTERM');
}

/* ------------------------------------------------------------------------- */
/* Main                                                                      */
/* ------------------------------------------------------------------------- */

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(USAGE);
    return;
  }

  const dataDir = args.dataDir ?? process.env.ASTREE_DATA_DIR ?? join(ROOT, 'data', args.demo ? 'demo' : 'dev');
  console.log(`ASTRÉE MS dev launcher — mode ${args.demo ? 'DEMO (clock frozen at 2028-04-15T10:00:00Z)' : 'development'}`);
  console.log(`Data directory: ${dataDir}`);

  ensureBuild(args);

  if (args.demo) {
    if (databaseExists(dataDir) && !isDemoDataDir(dataDir)) {
      throw new DevError(
        `${dataDir} holds a database WITHOUT a demo marker: refusing to start demo mode on it.\n` +
          'Use a dedicated directory (--data-dir) or run `tsx scripts/reset-demo.ts --force` explicitly.',
      );
    }
    if (!databaseExists(dataDir)) {
      console.log('\n▶ seeding the fictitious 2028 demo dataset through the real API…');
      await seedDemo({ dataDir });
    } else {
      console.log('▶ reusing the existing demo database (marker present).');
      console.log(`  Reseed with: tsx scripts/reset-demo.ts --seed --data-dir ${dataDir}`);
    }
  } else if (isDemoDataDir(dataDir)) {
    console.warn(`\nwarning: ${dataDir} holds a DEMO database but --demo was not passed: the server will run on the real clock.`);
  }

  const alreadyUp = await healthOnce(1000);
  if (alreadyUp.ok) {
    throw new DevError(`an ASTRÉE MS instance already answers on ${HEALTH_URL} — stop it before starting another one.`);
  }

  const serverEnv: NodeJS.ProcessEnv = { ...process.env, ASTREE_DATA_DIR: dataDir };
  delete serverEnv.NODE_ENV;
  if (args.demo) {
    serverEnv.ASTREE_DEMO = '1';
    delete serverEnv.ASTREE_DEV;
  } else {
    serverEnv.ASTREE_DEV = '1';
    delete serverEnv.ASTREE_DEMO;
  }

  const children: ManagedChild[] = [];
  const serverChild = spawn(process.execPath, [join(ROOT, 'dist', 'server', 'index.js')], {
    cwd: ROOT,
    env: serverEnv,
    stdio: 'inherit',
  });
  children.push({ name: 'server (port 4318)', process: serverChild });

  if (args.vite) {
    const viteEnv: NodeJS.ProcessEnv = { ...process.env };
    if (args.demo) viteEnv.VITE_ASTREE_DEMO = '1';
    else delete viteEnv.VITE_ASTREE_DEMO;
    const viteChild = spawn(process.execPath, [join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js')], {
      cwd: ROOT,
      env: viteEnv,
      stdio: 'inherit',
    });
    children.push({ name: 'vite dev server (port 5173)', process: viteChild });
  }

  let exitCode = 0;
  const shutdownGroup = startGroup(children, (code) => {
    exitCode = code;
  });

  const ready = await waitForHealth(serverChild, READY_TIMEOUT_MS);
  if (!ready) {
    console.error(`\n✖ server did not become healthy on ${HEALTH_URL} within ${READY_TIMEOUT_MS / 1000}s.`);
    shutdownGroup();
    process.exitCode = exitCode || 1;
    return;
  }

  console.log('');
  console.log(`✔ ASTRÉE MS is ready on ${ORIGIN}/`);
  if (args.vite) console.log(`✔ Vite dev server (HMR) on http://127.0.0.1:5173/ — /api is proxied to ${PORT}`);
  console.log(`  API:    ${ORIGIN}/api/v1/ (OpenAPI: ${ORIGIN}/api/openapi.json)`);
  console.log(`  Health: ${HEALTH_URL}`);
  if (args.demo) {
    console.log('  Demo:   clock frozen at 2028-04-15T10:00:00Z (Europe/Paris), fictitious data only.');
    console.log(`  Reset:  tsx scripts/reset-demo.ts --seed --data-dir ${dataDir}`);
  }
  console.log('\nPress Ctrl+C to stop.');

  await new Promise<void>((resolvePromise) => {
    const check = setInterval(() => {
      if (children.every((child) => child.process.exitCode !== null || child.process.signalCode !== null)) {
        clearInterval(check);
        resolvePromise();
      }
    }, 200);
    check.unref();
    process.once('SIGINT', () => {
      clearInterval(check);
      resolvePromise();
    });
    process.once('SIGTERM', () => {
      clearInterval(check);
      resolvePromise();
    });
  });
  process.exitCode = exitCode;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
