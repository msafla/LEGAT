// Copies the runtime assets that esbuild/vite cannot bundle into dist/:
//   - SQL migrations   src/server/db/migrations -> dist/server/db/migrations
//   - Legal content    content/                 -> dist/content
//   - Web assets       public/ (fonts, favicon)  -> dist/web
//   - Font licences    licences/ (OFL texts)     -> dist/licenses
//
// vite already copies public/ into dist/web during build:web; the copy here
// keeps the runtime tree complete even if that config changes. The OFL
// licence must ship with the Poppins fonts it covers.
//
// Every copy is guarded: a directory that does not exist yet is skipped with
// a warning instead of failing the build (content/ and migrations are still
// being authored); CI boots the image and exercises /health, which fails if
// a required asset is genuinely missing at runtime.
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const COPIES = [
  ['src/server/db/migrations', 'dist/server/db/migrations'],
  ['content', 'dist/content'],
  ['public', 'dist/web'],
  ['licences', 'dist/licenses'],
];

for (const [from, to] of COPIES) {
  const source = resolve(root, from);
  const target = resolve(root, to);
  if (!existsSync(source)) {
    console.warn(`copy-assets: skipped (not present yet): ${from}`);
    continue;
  }
  mkdirSync(dirname(target), { recursive: true });
  cpSync(source, target, { recursive: true });
  console.log(`copy-assets: ${from} -> ${to}`);
}
