/**
 * Deliberate regeneration of the PDF visual references (SPEC §19.3/§27).
 *
 * Usage: `npm run capture:pdf` — run it ONLY when a template change is
 * intended and reviewed. The visual test never writes references; it compares
 * against what this script committed under tests/reference/pdf/.
 *
 * For every deterministic fixture (tests/fixtures/pdf-fixtures.ts) this script
 * renders the PDF, rasterises every page at scale 1 with the proven
 * pdfjs-dist + @napi-rs/canvas toolchain, writes one PNG per page plus a
 * manifest recording fixture/template ids, page files, SHA-256, dimensions,
 * page counts, exact tool versions, content version, scale and the comparison
 * threshold.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { contentVersion } from '../src/server/core/content';
import { PDF_FIXTURES } from '../tests/fixtures/pdf-fixtures';
import {
  MAX_DIFF_PIXEL_RATIO,
  PDF_REFERENCE_DIR,
  PDF_RENDER_SCALE,
  PIXELMATCH_THRESHOLD,
  rasterizePdf,
  type PdfReferenceFixture,
  type PdfReferenceManifest,
} from '../tests/helpers/pdf-raster';

function sha256Hex(data: Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

function toolVersions(): Record<string, string> {
  const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
  const all = { ...pkg.dependencies, ...pkg.devDependencies };
  const picked: Record<string, string> = { node: process.version };
  for (const name of ['takumi-pdf', 'pdfjs-dist', '@napi-rs/canvas', 'pixelmatch', 'pngjs', 'react']) {
    const version = all[name];
    if (version) picked[name] = version;
  }
  return picked;
}

async function main(): Promise<void> {
  mkdirSync(PDF_REFERENCE_DIR, { recursive: true });
  // Deliberate regeneration: remove previously captured page images only.
  for (const file of readdirSync(PDF_REFERENCE_DIR)) {
    if (file.endsWith('.png')) rmSync(join(PDF_REFERENCE_DIR, file));
  }

  const fixtures: PdfReferenceFixture[] = [];
  for (const fixture of PDF_FIXTURES) {
    const pdf = await fixture.render();
    // Hash before any pdfjs use: pdfjs detaches the ArrayBuffer it is given.
    const pdfSha256 = sha256Hex(pdf);
    const pages = await rasterizePdf(pdf);
    const pageEntries = pages.map((page) => {
      const file = `${fixture.id}-p${page.pageNumber}.png`;
      writeFileSync(join(PDF_REFERENCE_DIR, file), page.png);
      return { file, sha256: sha256Hex(page.png), width: page.width, height: page.height };
    });
    fixtures.push({
      id: fixture.id,
      templateId: fixture.templateId,
      language: fixture.language,
      title: fixture.title,
      organisation: fixture.organisation,
      generatedAt: fixture.generatedAt,
      pdfSha256,
      pageCount: pages.length,
      pages: pageEntries,
    });
    console.log(
      `captured ${fixture.id} (${fixture.templateId}, ${fixture.language}): ${pages.length} page(s), pdf sha256 ${pdfSha256.slice(0, 12)}…`,
    );
  }

  const manifest: PdfReferenceManifest = {
    schema: 'astree.pdf-references/v1',
    generatedBy: 'npm run capture:pdf (scripts/capture-pdf.ts)',
    note: 'Deliberate regeneration only. tests/integration/pdf-visual.test.ts never updates references; run this script explicitly after a reviewed template change.',
    contentVersion: contentVersion(),
    scale: PDF_RENDER_SCALE,
    comparison: {
      pixelmatchThreshold: PIXELMATCH_THRESHOLD,
      maxDiffPixelRatio: MAX_DIFF_PIXEL_RATIO,
      includeAA: false,
      description:
        'Dimensions and page counts must be identical; pixelmatch threshold 0.1 with anti-aliased pixels excluded, and at most 0.1% of pixels may differ.',
    },
    tools: toolVersions(),
    fixtures,
  };
  writeFileSync(join(PDF_REFERENCE_DIR, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);

  const pageCount = fixtures.reduce((total, fixture) => total + fixture.pageCount, 0);
  console.log(`manifest written: ${fixtures.length} fixtures, ${pageCount} reference pages in ${PDF_REFERENCE_DIR}`);
}

await main();
