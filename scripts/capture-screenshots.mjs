#!/usr/bin/env node
/**
 * LEGAT screenshot capture (`npm run capture`).
 *
 * Captures the interface against a LOOPBACK server only — nothing is uploaded
 * and no external network is used. The default engine is Obscura, driven
 * through CDP with Playwright as the client. `--engine chromium` is the
 * documented fallback when Obscura's renderer differs from a real browser
 * (notably for long-tail CSS); it uses the Playwright Chromium already
 * installed for the E2E suite. Two phases:
 *
 *   A. onboarding  — a throwaway empty data directory, so the first-launch
 *                    screen is captured (FR + EN);
 *   B. demo        — the fictitious 2028 dataset (clock frozen at
 *                    2028-04-15T10:00:00Z) seeded through `scripts/seed-demo.ts`
 *                    into a throwaway directory, then every main screen.
 *
 * Each page is captured in FR and EN at 1x and 2x device scale factor into
 * `<root>/tmp-captures/<timestamp>/` (gitignored) with a `manifest.json`
 * (engine version, file sizes, SHA-256 hashes + PNG dimensions). Spawned servers
 * are always stopped and throwaway data directories removed unless `--keep` is
 * passed.
 *
 * Usage:
 *   node scripts/capture-screenshots.mjs [--out <dir>] [--base-url <url>]
 *                                        [--lang fr,en] [--scale 1,2]
 *                                        [--engine obscura|chromium]
 *                                        [--keep] [--verbose]
 *
 * With `--base-url`, captures against an already-running instance instead
 * (single phase, no seeding, no server lifecycle managed here).
 * Requires `npm run build` first (dist/server + dist/web), Obscura with render
 * support for the default engine (default ~/.local/bin/obscura, override with
 * OBSCURA_BIN), and the Playwright package already installed by npm ci. The
 * Chromium fallback uses the existing Playwright browser; no browser download
 * is started by this script.
 */
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 4318;
const DEFAULT_ORIGIN = `http://127.0.0.1:${PORT}`;
const DEMO_CLOCK = '2028-04-15T10:00:00.000Z';

/* ------------------------------------------------------------------------- */
/* Args                                                                      */
/* ------------------------------------------------------------------------- */

function parseArgs(argv) {
  const options = {
    out: null,
    baseUrl: null,
    langs: ['fr', 'en'],
    scales: [1, 2],
    engine: 'obscura',
    keep: false,
    verbose: false,
    help: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = () => argv[++index];
    if (arg === '--out') options.out = next();
    else if (arg === '--base-url') options.baseUrl = next();
    else if (arg === '--lang') options.langs = String(next()).split(',').map((value) => value.trim()).filter(Boolean);
    else if (arg === '--scale') options.scales = String(next()).split(',').map(Number).filter((value) => value === 1 || value === 2);
    else if (arg === '--engine') {
      options.engine = String(next());
      if (!['obscura', 'chromium'].includes(options.engine)) throw new Error('--engine must be obscura or chromium');
    } else if (arg === '--keep') options.keep = true;
    else if (arg === '--verbose') options.verbose = true;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else throw new Error(`unknown argument: ${arg}`);
  }
  return options;
}

const USAGE = `Usage: node scripts/capture-screenshots.mjs [options]

Options:
  --out <dir>       Output directory (default: tmp-captures/<timestamp>, gitignored)
  --base-url <url>  Capture against an already-running instance (no lifecycle managed)
  --lang fr,en      Languages to capture (default: fr,en)
  --scale 1,2       Device scale factors (default: 1,2)
  --engine <name>   obscura (default) or chromium fallback for rendering differences
  --keep            Keep throwaway data directories after the run
  --verbose         Forward spawned server and Obscura logs
  -h, --help        Show this help`;

const options = parseArgs(process.argv.slice(2));
if (options.help) {
  console.log(USAGE);
  process.exit(0);
}

const timestamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-');
const outDir = options.out ? resolve(options.out) : join(ROOT, 'tmp-captures', timestamp);
mkdirSync(outDir, { recursive: true });

const log = (...values) => console.log(...values);
const verbose = (...values) => {
  if (options.verbose) console.log(...values);
};

/* ------------------------------------------------------------------------- */
/* Loopback helpers                                                          */
/* ------------------------------------------------------------------------- */

async function healthOrigin(origin) {
  try {
    const response = await fetch(`${origin}/health`, { signal: AbortSignal.timeout(1200) });
    if (!response.ok) return null;
    const body = await response.json();
    return body?.status === 'ok' ? body : null;
  } catch {
    return null;
  }
}

async function waitForHealth(origin, child, timeoutMs = 25_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child && child.exitCode !== null) return null;
    const health = await healthOrigin(origin);
    if (health) return health;
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 250));
  }
  return null;
}

/** GET JSON on the loopback API (Host is allowed by the guards). */
async function apiGet(origin, path) {
  const response = await fetch(`${origin}/api/v1${path}`, {
    headers: { accept: 'application/json', 'accept-language': 'fr' },
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(`GET ${path} -> ${response.status}: ${await response.text()}`);
  return response.json();
}

function startServer(dataDir, demo) {
  const entry = join(ROOT, 'dist', 'server', 'index.js');
  if (!existsSync(entry)) {
    throw new Error('dist/server/index.js is missing — run `npm run build` (or `tsx scripts/dev.ts`) first.');
  }
  // Dedicated throwaway capture instance: a full FR/EN × 1x/2x campaign makes
  // many more reads than the production default. Production defaults stay intact.
  const env = {
    ...process.env,
    ASTREE_DATA_DIR: dataDir,
    ASTREE_RATE_LIMIT_MAX_REQUESTS: '1000',
    ASTREE_RATE_LIMIT_WINDOW_MS: '60000',
  };
  delete env.NODE_ENV;
  if (demo) {
    env.ASTREE_DEMO = '1';
    delete env.ASTREE_DEV;
  } else {
    env.ASTREE_DEV = '1';
    delete env.ASTREE_DEMO;
  }
  const child = spawn(process.execPath, [entry], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', (chunk) => verbose('[server]', String(chunk).trimEnd()));
  child.stderr.on('data', (chunk) => verbose('[server:err]', String(chunk).trimEnd()));
  return child;
}

async function stopServer(child) {
  if (!child || child.exitCode !== null) return;
  child.kill('SIGTERM');
  const exited = await new Promise((resolvePromise) => {
    const timer = setTimeout(() => resolvePromise(false), 5000);
    child.once('exit', () => {
      clearTimeout(timer);
      resolvePromise(true);
    });
  });
  if (!exited && child.exitCode === null) child.kill('SIGKILL');
}

function seedDemoData(dataDir) {
  const candidates = [
    join(ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs'),
    join(ROOT, 'node_modules', '.bin', 'tsx'),
  ];
  const cli = candidates.find((candidate) => existsSync(candidate));
  if (!cli) throw new Error('tsx not found in node_modules — run `npm ci` first.');
  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, [cli, join(ROOT, 'scripts', 'seed-demo.ts'), '--data-dir', dataDir], {
      cwd: ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.on('data', (chunk) => {
      output += String(chunk);
      verbose('[seed]', String(chunk).trimEnd());
    });
    child.stderr.on('data', (chunk) => {
      output += String(chunk);
      verbose('[seed:err]', String(chunk).trimEnd());
    });
    child.once('exit', (code) => {
      if (code === 0) resolvePromise();
      else reject(new Error(`seed-demo.ts exited with code ${String(code)}\n${output}`));
    });
  });
}

/* ------------------------------------------------------------------------- */
/* Browser capture (Obscura CDP by default, Chromium fallback)               */
/* ------------------------------------------------------------------------- */

const cdpPort = Number.parseInt(process.env.OBSCURA_CDP_PORT ?? '9333', 10);
if (!Number.isInteger(cdpPort) || cdpPort <= 0 || cdpPort > 65_535) {
  throw new Error('OBSCURA_CDP_PORT must be a valid TCP port');
}
const cdpOrigin = `http://127.0.0.1:${cdpPort}`;

function obscuraBinary() {
  const bundled = join(homedir(), '.local', 'bin', 'obscura');
  return process.env.OBSCURA_BIN ?? (existsSync(bundled) ? bundled : 'obscura');
}

async function readObscuraVersion(binary) {
  // CDP reports the emulated Chrome version, not the Obscura release. The CLI
  // version is the tripwire that tells us when the matched rendering check must
  // be repeated.
  const { stdout } = await execFileAsync(binary, ['--version'], { cwd: ROOT, timeout: 5000 });
  const match = /\bobscura\s+v?(\d+\.\d+\.\d+(?:[-+][\w.-]+)?)/i.exec(stdout);
  if (!match?.[1]) throw new Error(`Unable to parse Obscura version from: ${stdout.trim()}`);
  return match[1];
}

function startObscura(binary) {
  const child = spawn(binary, ['serve', '--port', String(cdpPort), '--allow-private-network'], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', (chunk) => verbose('[obscura]', String(chunk).trimEnd()));
  child.stderr.on('data', (chunk) => verbose('[obscura:err]', String(chunk).trimEnd()));
  return child;
}

async function waitForObscura(child, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) return false;
    try {
      const response = await fetch(`${cdpOrigin}/json/version`, { signal: AbortSignal.timeout(1000) });
      if (response.ok) return true;
    } catch {
      /* CDP is still starting. */
    }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 250));
  }
  return false;
}

let chromium;
try {
  ({ chromium } = await import('playwright'));
} catch {
  throw new Error('playwright is not installed — run `npm ci` first (CDP client or Chromium fallback).');
}

const captures = [];

function pngDimensions(bytes) {
  if (bytes.length < 24 || bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') {
    throw new Error('capture is not a valid PNG');
  }
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

async function capturePage(browser, origin, spec) {
  const { name, path: pagePath, lang, scale, orgId, waitForText, clickTab, clickTabEn } = spec;
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: scale,
    locale: lang === 'fr' ? 'fr-FR' : 'en-US',
  });
  await context.addInitScript(
    ([language, organisationId]) => {
      try {
        localStorage.setItem('astree.lang', language);
        if (organisationId) localStorage.setItem('astree.orgId', organisationId);
      } catch {
        /* ignore */
      }
    },
    [lang, orgId ?? null],
  );
  const page = await context.newPage();
  try {
    await page.goto(`${origin}/${pagePath}`, { waitUntil: 'domcontentloaded', timeout: 20_000 });
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});
    if (waitForText) {
      await page.getByText(waitForText, { exact: false }).first().waitFor({ timeout: 10_000 });
    } else {
      await page.locator('main').waitFor({ timeout: 10_000 }).catch(() => {});
    }
    if (clickTab) {
      const tabName = lang === 'en' ? (clickTabEn ?? clickTab) : clickTab;
      await page.getByRole('tab', { name: tabName }).first().click();
      await page.waitForTimeout(400);
    }
    await page.waitForTimeout(250);
    const metrics = await page.evaluate(() => ({
      width: Math.max(1440, document.documentElement.scrollWidth),
      height: Math.max(900, document.documentElement.scrollHeight),
    }));
    // Obscura rejects very large bitmaps. Keep every output edge <= 4096 px and
    // emit ordered tiles for long records instead of dropping the capture.
    const chunkHeight = Math.max(1, Math.floor(4096 / scale));
    const parts = Math.max(1, Math.ceil(metrics.height / chunkHeight));
    for (let index = 0; index < parts; index += 1) {
      const y = index * chunkHeight;
      const height = Math.min(chunkHeight, metrics.height - y);
      const suffix = parts === 1 ? '' : `.part${index + 1}`;
      const file = join(outDir, `${name}.${lang}@${scale}x${suffix}.png`);
      await page.screenshot({
        path: file,
        fullPage: true,
        ...(parts > 1 ? { clip: { x: 0, y, width: metrics.width, height } } : {}),
      });
      const bytes = readFileSync(file);
      const { width, height: pngHeight } = pngDimensions(bytes);
      captures.push({
        file: file.slice(outDir.length + 1),
        page: name,
        lang,
        scale,
        ...(parts > 1 ? { part: index + 1, parts } : {}),
        bytes: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex'),
        width,
        height: pngHeight,
      });
      log(`  ✔ ${name}.${lang}@${scale}x${suffix}.png (${bytes.length} bytes)`);
    }
  } catch (error) {
    log(`  ✖ ${name}.${lang}@${scale}x.png failed: ${error instanceof Error ? error.message : String(error)}`);
    captures.push({ file: null, page: name, lang, scale, error: String(error) });
  } finally {
    await context.close();
  }
}

/* ------------------------------------------------------------------------- */
/* Main                                                                      */
/* ------------------------------------------------------------------------- */

const managedServers = [];
const throwawayDirs = [];
let engineVersion = 'unknown';

async function run() {
  let obscuraServer = null;
  let browser;
  try {
    if (options.engine === 'obscura') {
      const binary = obscuraBinary();
      engineVersion = await readObscuraVersion(binary);
      obscuraServer = startObscura(binary);
      if (!(await waitForObscura(obscuraServer))) {
        throw new Error(`Obscura CDP did not start on ${cdpOrigin} — check OBSCURA_BIN and the port`);
      }
      browser = await chromium.connectOverCDP(cdpOrigin);
      log(`Connected to Obscura ${engineVersion} CDP at ${cdpOrigin}.`);
    } else {
      // Explicit fallback permitted by the workspace when Obscura and a real
      // browser render the same page differently. No browser is downloaded.
      browser = await chromium.launch({ headless: true });
      engineVersion = browser.version();
      log(`Launched Playwright Chromium ${engineVersion} (explicit rendering fallback).`);
    }
    if (options.baseUrl) {
      const origin = options.baseUrl.replace(/\/$/, '');
      const health = await healthOrigin(origin);
      if (!health) throw new Error(`no LEGAT instance answers on ${origin}/health`);
      log(`Capturing against the running instance at ${origin} (single phase).`);
      await captureDemoPages(browser, origin, null);
      writeManifest();
      return;
    }

    const occupied = await healthOrigin(DEFAULT_ORIGIN);
    if (occupied) {
      throw new Error(
        `a LEGAT instance already answers on ${DEFAULT_ORIGIN} — stop it first, or pass --base-url ${DEFAULT_ORIGIN} to capture against it.`,
      );
    }

    /* Phase A: onboarding on a throwaway empty data directory. */
    const onboardingDir = join(tmpdir(), `astree-capture-onboarding-${process.pid}`);
    throwawayDirs.push(onboardingDir);
    log(`\nPhase A — onboarding (empty data dir: ${onboardingDir})`);
    const onboardingServer = startServer(onboardingDir, false);
    managedServers.push(onboardingServer);
    const onboardingHealth = await waitForHealth(DEFAULT_ORIGIN, onboardingServer);
    if (!onboardingHealth) throw new Error('onboarding server did not become healthy');
    const browserA = browser;
    for (const lang of options.langs) {
      for (const scale of options.scales) {
        await capturePage(browserA, DEFAULT_ORIGIN, {
          name: '01-onboarding',
          path: '',
          lang,
          scale,
          waitForText: lang === 'fr' ? 'Bienvenue dans LEGAT' : 'Welcome to LEGAT',
        });
      }
    }
    await stopServer(onboardingServer);
    managedServers.splice(managedServers.indexOf(onboardingServer), 1);

    /* Phase B: demo dataset on a throwaway directory. */
    const demoDir = join(tmpdir(), `astree-capture-demo-${process.pid}`);
    throwawayDirs.push(demoDir);
    log(`\nPhase B — demo dataset (clock frozen at ${DEMO_CLOCK})`);
    log(`  seeding ${demoDir} …`);
    await seedDemoData(demoDir);
    const demoServer = startServer(demoDir, true);
    managedServers.push(demoServer);
    const demoHealth = await waitForHealth(DEFAULT_ORIGIN, demoServer);
    if (!demoHealth) throw new Error('demo server did not become healthy');
    log(`  server healthy (schema v${demoHealth.schemaVersion}, content ${demoHealth.contentVersion})`);
    await captureDemoPages(browser, DEFAULT_ORIGIN, demoDir);
  } finally {
    if (browser) await browser.close();
    if (obscuraServer) await stopServer(obscuraServer);
    for (const server of managedServers) await stopServer(server);
    if (!options.keep) {
      for (const dir of throwawayDirs) rmSync(dir, { recursive: true, force: true });
    } else {
      log(`\nKept throwaway data directories: ${throwawayDirs.join(', ')}`);
    }
  }

  writeManifest();
}

function writeManifest() {
  const manifest = {
    createdAt: new Date().toISOString(),
    engine: options.engine,
    engineVersion,
    cdpOrigin: options.engine === 'obscura' ? cdpOrigin : null,
    ...(options.engine === 'chromium'
      ? { renderingNote: 'Explicit --engine chromium fallback; see docs/VERIFICATION.md for the matched Obscura/Chromium rendering check.' }
      : {}),
    baseUrl: options.baseUrl ?? DEFAULT_ORIGIN,
    demoClock: DEMO_CLOCK,
    timezone: 'Europe/Paris',
    outDir,
    captures,
  };
  writeFileSync(join(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  const failures = captures.filter((capture) => capture.error);
  log(`\n${captures.length - failures.length}/${captures.length} captures written to ${outDir}`);
  log(`Manifest: ${join(outDir, 'manifest.json')}`);
  if (failures.length > 0) process.exitCode = 1;
}

async function captureDemoPages(browser, origin, demoDir) {
  // Resolve the demo ids through the read API (loopback only).
  const orgs = await apiGet(origin, '/orgs');
  const byName = (needle) => orgs.items.find((org) => org.name.includes(needle));
  const valclair = byName('Valclair');
  const novarray = byName('Novarray');
  if (!valclair || !novarray) {
    throw new Error('demo organisations not found via /api/v1/orgs — was the dataset seeded?');
  }
  const controllerRecords = await apiGet(origin, `/orgs/${valclair.id}/controller-records?limit=100`);
  const canteen = controllerRecords.items.find((record) => (record.data?.name ?? '').includes('cantine'));
  const processorRecords = await apiGet(origin, `/orgs/${novarray.id}/processor-records?limit=100`);
  const payroll = processorRecords.items[0];
  const breaches = await apiGet(origin, `/orgs/${novarray.id}/breaches?limit=100`);
  const breach = breaches.items[0];

  const pages = [
    { name: '02-dashboard', path: '#/', orgId: valclair.id, waitForText: 'Tableau de bord' },
    { name: '03-organisation', path: '#/organisation', orgId: valclair.id, waitForText: 'Mon organisation' },
    {
      name: '03b-organisation-members',
      path: '#/organisation',
      orgId: valclair.id,
      waitForText: 'Mon organisation',
      clickTab: 'Membres',
      clickTabEn: 'Members',
    },
    {
      name: '03c-organisation-audit',
      path: '#/organisation',
      orgId: novarray.id,
      waitForText: 'Mon organisation',
      clickTab: 'Journal d’audit',
      clickTabEn: 'Audit log',
    },
    { name: '04-records-controller', path: '#/records/controller', orgId: valclair.id, waitForText: 'cantine' },
    ...(canteen
      ? [{ name: '05-record-controller-dpia', path: `#/records/controller/${canteen.id}`, orgId: valclair.id, waitForText: 'Criblage AIPD' }]
      : []),
    { name: '06-records-processor', path: '#/records/processor', orgId: novarray.id, waitForText: 'paie' },
    ...(payroll
      ? [{ name: '07-record-processor', path: `#/records/processor/${payroll.id}`, orgId: novarray.id, waitForText: 'Paie' }]
      : []),
    { name: '08-obligations', path: '#/obligations', orgId: valclair.id, waitForText: 'Mes obligations' },
    { name: '09-breaches', path: '#/breaches', orgId: novarray.id, waitForText: 'paie' },
    ...(breach
      ? [
          { name: '10-breach-qualification', path: `#/breaches/${breach.id}`, orgId: novarray.id, waitForText: 'Comptes à rebours' },
          { name: '11-breach-notification', path: `#/breaches/${breach.id}`, orgId: novarray.id, waitForText: 'Comptes à rebours', clickTab: 'Notification CNIL', clickTabEn: 'CNIL notification' },
          { name: '12-breach-alerts', path: `#/breaches/${breach.id}`, orgId: novarray.id, waitForText: 'Comptes à rebours', clickTab: 'Alertes clients', clickTabEn: 'Client alerts' },
        ]
      : []),
    { name: '13-keys', path: '#/keys', orgId: valclair.id, waitForText: 'Clés d’API' },
    { name: '13b-accounts', path: '#/accounts', orgId: valclair.id, waitForText: 'Comptes de l’instance' },
    { name: '14-definitions', path: '#/definitions', orgId: valclair.id, waitForText: 'Définitions' },
    { name: '15-retention', path: '#/retention', orgId: valclair.id, waitForText: 'Conservation' },
    { name: '16-search', path: '#/search', orgId: valclair.id, waitForText: 'Recherche' },
  ];

  log(`\nCapturing ${pages.length} pages × ${options.langs.length} lang(s) × ${options.scales.length} scale(s) …`);
  for (const spec of pages) {
    for (const lang of options.langs) {
      // Wait texts above are French; in EN the same screens render English copy,
      // so fall back to the generic main landmark for non-FR captures.
      const waitForText = lang === 'fr' ? spec.waitForText : undefined;
      for (const scale of options.scales) {
        await capturePage(browser, origin, { ...spec, lang, scale, waitForText });
      }
    }
  }
  void demoDir;
}

run().catch((error) => {
  console.error(`\nCapture failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
