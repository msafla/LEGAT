import { pathToFileURL } from 'node:url';
import { buildApp } from './app';
import { createBackup, pruneAutomaticBackups } from './core/backups';
import { loadConfig } from './config';
import { createRuntime } from './runtime';
import { acquireInstanceLock } from './storage/instance-lock';
import { ensurePrivateDir } from './storage/paths';

export async function main(): Promise<void> {
  const config = loadConfig();
  ensurePrivateDir(config.dataDir);
  const lock = await acquireInstanceLock(config.dataDir);
  let runtime: ReturnType<typeof createRuntime> | undefined;
  let backupTimer: NodeJS.Timeout | undefined;
  let stopping = false;
  try {
    runtime = createRuntime(config);
    const activeRuntime = runtime;
    const app = await buildApp({ config, runtime: activeRuntime });
    await app.listen({ port: config.port, host: config.listenHost });

    let backupRunning = false;
    const automaticBackup = async () => {
      if (backupRunning || activeRuntime.maintenance || stopping) return;
      backupRunning = true;
      try {
        await createBackup(activeRuntime, 'automatic');
        pruneAutomaticBackups(activeRuntime, config.backupRetention);
      } catch (error) {
        console.error('Automatic backup failed', error instanceof Error ? error.message : error);
      } finally {
        backupRunning = false;
      }
    };
    backupTimer = setInterval(() => void automaticBackup(), config.backupIntervalMs);
    backupTimer.unref();
    void automaticBackup();

    const shutdown = async () => {
      if (stopping) return;
      stopping = true;
      if (backupTimer) clearInterval(backupTimer);
      await app.close();
      activeRuntime.close();
      await lock.release();
      process.exit(0);
    };
    process.once('SIGINT', () => void shutdown());
    process.once('SIGTERM', () => void shutdown());
    void lock.compromised.then(async (error) => {
      console.error('Instance lock compromised', error);
      await shutdown();
    });
  } catch (error) {
    if (backupTimer) clearInterval(backupTimer);
    runtime?.close();
    await lock.release();
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
