import { rmSync } from 'node:fs';
import { resolve } from 'node:path';

// Playwright starts this script immediately before the disposable E2E server.
// Never generalise this cleanup to ASTREE_DATA_DIR: the fixed path is deliberate.
const dataDir = resolve(process.cwd(), 'data/e2e');
if (process.env.ASTREE_E2E_DIR && resolve(process.cwd(), process.env.ASTREE_E2E_DIR) !== dataDir) {
  throw new Error('Refusing to clean an unexpected E2E data directory');
}
rmSync(dataDir, { recursive: true, force: true });
rmSync(`${dataDir}.lock`, { recursive: true, force: true });
