/**
 * PDF visual-reference tests (SPEC §19.3 « Test de rendu : chaque gabarit est
 * comparé à une capture de référence » and §27 « PDF : comparaison aux
 * captures de référence »).
 *
 * For every deterministic fixture (nine gabarits, FR + EN, CNIL always FR):
 * - the fresh render must be byte-identical to the captured PDF;
 * - every page is rasterised at scale 1 and compared to the committed
 *   reference under tests/reference/pdf/ (identical dimensions and page
 *   counts, pixelmatch threshold 0.1, at most 0.1 % differing pixels);
 * - content assertions on the extracted text (title, organisation name,
 *   generation date, language, content version, source SHA-256, disclaimer,
 *   template markers) so a blank or wrong render cannot pass;
 * - pagination is verified on the actual output: the body starts on page 2
 *   and the provenance block (hash, content version, disclaimer) sits on the
 *   last page only.
 *
 * References are NEVER written here: they are regenerated deliberately with
 * `npm run capture:pdf` (scripts/capture-pdf.ts). On failure, diff PNGs are
 * written under test-results/pdf-diffs/.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { CONTENT_VERSION } from '../../src/shared/limits';
import { buildDocumentPdf } from '../../src/server/reports/pdf-document';
import { controllerRecordFicheTemplate, formatPdfDateTime, labels } from '../../src/server/reports/templates';
import {
  FIXTURE_CONTROLLER_RECORD,
  FIXTURE_GENERATED_AT,
  FIXTURE_ORG,
  PDF_FIXTURES,
  fixtureSourceHash,
  type PdfFixture,
} from '../fixtures/pdf-fixtures';
import {
  MAX_DIFF_PIXEL_RATIO,
  PDF_DIFF_DIR,
  PDF_REFERENCE_DIR,
  PDF_RENDER_SCALE,
  PIXELMATCH_THRESHOLD,
  comparePng,
  containsText,
  extractPdfPageTexts,
  rasterizePdf,
  type PdfReferenceFixture,
  type PdfReferenceManifest,
} from '../helpers/pdf-raster';

function sha256Hex(data: Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

let cachedManifest: PdfReferenceManifest | null = null;

function loadManifest(): PdfReferenceManifest {
  if (cachedManifest) return cachedManifest;
  const path = join(PDF_REFERENCE_DIR, 'manifest.json');
  if (!existsSync(path)) {
    throw new Error(`PDF references are missing (${path}). Run \`npm run capture:pdf\` once to create them deliberately.`);
  }
  cachedManifest = JSON.parse(readFileSync(path, 'utf8')) as PdfReferenceManifest;
  return cachedManifest;
}

function manifestEntry(fixture: PdfFixture): PdfReferenceFixture {
  const entry = loadManifest().fixtures.find((item) => item.id === fixture.id);
  if (!entry) {
    throw new Error(`No manifest entry for fixture ${fixture.id}. Run \`npm run capture:pdf\` deliberately.`);
  }
  return entry;
}

function disclaimerFor(language: string): string {
  return language === 'fr'
    ? 'Ne constitue pas un conseil juridique.'
    : 'This does not constitute legal advice.';
}

describe('pdf visual references', () => {
  it('manifest is complete, pinned and not git-ignored', () => {
    const manifest = loadManifest();
    expect(manifest.scale).toBe(PDF_RENDER_SCALE);
    expect(manifest.comparison.pixelmatchThreshold).toBe(PIXELMATCH_THRESHOLD);
    expect(manifest.comparison.maxDiffPixelRatio).toBe(MAX_DIFF_PIXEL_RATIO);
    expect(manifest.contentVersion).toBe(CONTENT_VERSION);
    expect(manifest.tools['takumi-pdf']).toBeDefined();
    expect(manifest.tools['pdfjs-dist']).toBeDefined();
    expect(manifest.fixtures.map((fixture) => fixture.id).sort()).toEqual(
      PDF_FIXTURES.map((fixture) => fixture.id).sort(),
    );
    for (const fixture of manifest.fixtures) {
      expect(fixture.pages.length).toBe(fixture.pageCount);
      for (const page of fixture.pages) {
        expect(existsSync(join(PDF_REFERENCE_DIR, page.file)), `missing reference ${page.file}`).toBe(true);
      }
    }
    const gitignore = readFileSync(join(process.cwd(), '.gitignore'), 'utf8');
    const activePatterns = gitignore
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '' && !line.startsWith('#'));
    expect(activePatterns.some((pattern) => pattern.includes('reference'))).toBe(false);
    expect(activePatterns).not.toContain('tests');
    expect(activePatterns).not.toContain('tests/');
  });

  for (const fixture of PDF_FIXTURES) {
    it(`matches the committed reference and content: ${fixture.id}`, async () => {
      const entry = manifestEntry(fixture);
      expect(entry.templateId).toBe(fixture.templateId);
      expect(entry.language).toBe(fixture.language);
      expect(entry.title).toBe(fixture.title);
      expect(entry.organisation).toBe(FIXTURE_ORG.name);
      expect(entry.generatedAt).toBe(FIXTURE_GENERATED_AT);

      const pdf = await fixture.render();
      // Byte-identical to the deliberately captured PDF.
      expect(sha256Hex(pdf)).toBe(entry.pdfSha256);

      const pages = await rasterizePdf(pdf);
      expect(pages.length).toBe(entry.pageCount);
      mkdirSync(PDF_DIFF_DIR, { recursive: true });
      for (const page of pages) {
        const reference = entry.pages[page.pageNumber - 1];
        expect(reference, `manifest page ${page.pageNumber} of ${fixture.id}`).toBeDefined();
        if (!reference) continue;
        const referencePng = readFileSync(join(PDF_REFERENCE_DIR, reference.file));
        // Committed reference integrity.
        expect(sha256Hex(referencePng)).toBe(reference.sha256);
        expect(page.width).toBe(reference.width);
        expect(page.height).toBe(reference.height);
        const result = comparePng(page.png, referencePng);
        if (!result.pass) {
          writeFileSync(join(PDF_DIFF_DIR, `${fixture.id}-p${page.pageNumber}-actual.png`), page.png);
          if (result.diffPng) {
            writeFileSync(join(PDF_DIFF_DIR, `${fixture.id}-p${page.pageNumber}-diff.png`), result.diffPng);
          }
        }
        expect(
          result.pass,
          `${fixture.id} page ${page.pageNumber}: ${result.diffPixels}/${result.totalPixels} pixels differ ` +
            `(ratio ${result.diffRatio.toFixed(6)}, pixelmatch threshold ${PIXELMATCH_THRESHOLD}, ` +
            `max ratio ${MAX_DIFF_PIXEL_RATIO}); diffs written to ${PDF_DIFF_DIR}`,
        ).toBe(true);
      }

      // Content assertions on the extracted text.
      const texts = await extractPdfPageTexts(pdf);
      expect(texts.length).toBe(entry.pageCount);
      const full = texts.join('\n');
      const cover = texts[0] ?? '';
      const firstBodyPage = texts[1] ?? '';
      const lastPage = texts[texts.length - 1] ?? '';
      const hash = fixtureSourceHash(fixture);
      const generatedLabel = formatPdfDateTime(FIXTURE_GENERATED_AT, fixture.language);
      const languageLabel = labels(fixture.language).cover.language;

      // Cover: organisation NAME, title, generation date, language, content version.
      expect(containsText(cover, fixture.title), 'cover title').toBe(true);
      expect(containsText(cover, FIXTURE_ORG.name), 'cover organisation name').toBe(true);
      expect(containsText(cover, generatedLabel), 'cover generation date').toBe(true);
      expect(containsText(cover, `${languageLabel} ${fixture.language.toUpperCase()}`), 'cover language').toBe(true);
      expect(containsText(cover, CONTENT_VERSION), 'cover content version').toBe(true);

      // Actual pagination: body on page 2, provenance on the last page only.
      expect(containsText(firstBodyPage, fixture.bodyMarker), 'body starts on page 2').toBe(true);
      expect(containsText(cover, hash), 'hash must not be on the cover').toBe(false);
      expect(containsText(lastPage, hash), 'source SHA-256 on the last page').toBe(true);
      expect(containsText(lastPage, CONTENT_VERSION), 'content version on the last page').toBe(true);
      expect(containsText(lastPage, fixture.templateId), 'template id on the last page').toBe(true);
      expect(containsText(lastPage, disclaimerFor(fixture.language)), 'legal disclaimer on the last page').toBe(true);

      // Template markers and forbidden text.
      for (const marker of fixture.markers) {
        expect(containsText(full, marker), `marker « ${marker} » missing in ${fixture.id}`).toBe(true);
      }
      for (const absent of fixture.absentMarkers) {
        expect(containsText(full, absent), `forbidden text « ${absent} » present in ${fixture.id}`).toBe(false);
      }

      // SPEC §21: the CNIL dossier never switches to English.
      if (fixture.templateId === 'cnil-notification') {
        expect(fixture.language).toBe('fr');
      }
    }, 180_000);
  }

  it('is deterministic: the same fixture renders byte-identical PDFs and rasters twice', async () => {
    for (const fixture of PDF_FIXTURES) {
      const first = await fixture.render();
      const second = await fixture.render();
      expect(
        Buffer.from(first).equals(Buffer.from(second)),
        `${fixture.id}: PDF bytes differ between two renders`,
      ).toBe(true);
    }
    // Full raster equality on a representative sample (fiche, register, breach).
    for (const id of ['controller-record-fiche-fr', 'controller-register-en', 'breach-fiche-fr']) {
      const fixture = PDF_FIXTURES.find((item) => item.id === id);
      if (!fixture) throw new Error(`fixture ${id} missing`);
      const firstPages = await rasterizePdf(await fixture.render());
      const secondPages = await rasterizePdf(await fixture.render());
      expect(secondPages.length).toBe(firstPages.length);
      for (let index = 0; index < firstPages.length; index += 1) {
        const firstPage = firstPages[index];
        const secondPage = secondPages[index];
        if (!firstPage || !secondPage) throw new Error('page missing');
        const result = comparePng(firstPage.png, secondPage.png, { threshold: 0, maxRatio: 0 });
        expect(result.diffPixels, `${id} page ${index + 1}: rasters differ between renders`).toBe(0);
      }
    }
  }, 300_000);

  it('negative control: the comparator fails on an intentional pixel change', async () => {
    const fixture = PDF_FIXTURES[0];
    if (!fixture) throw new Error('no fixture');
    const entry = manifestEntry(fixture);
    const reference = entry.pages[0];
    if (!reference) throw new Error('no reference page');
    const referencePng = readFileSync(join(PDF_REFERENCE_DIR, reference.file));
    const pages = await rasterizePdf(await fixture.render());
    const page = pages[0];
    if (!page) throw new Error('no raster page');

    // Sanity: the untampered render matches.
    expect(comparePng(page.png, referencePng).pass).toBe(true);

    // Intentional change: a 60x60 black square on the cover.
    const tampered = PNG.sync.read(page.png);
    for (let y = 100; y < 160; y += 1) {
      for (let x = 100; x < 160; x += 1) {
        const index = (tampered.width * y + x) * 4;
        tampered.data[index] = 0;
        tampered.data[index + 1] = 0;
        tampered.data[index + 2] = 0;
        tampered.data[index + 3] = 255;
      }
    }
    const result = comparePng(PNG.sync.write(tampered), referencePng);
    expect(result.pass).toBe(false);
    expect(result.diffRatio).toBeGreaterThan(MAX_DIFF_PIXEL_RATIO);
  }, 120_000);

  it('negative control: an intentional content change alters text, hash and raster', async () => {
    const fixture = PDF_FIXTURES.find((item) => item.id === 'controller-record-fiche-fr');
    if (!fixture) throw new Error('fixture missing');
    const modifiedRecord = {
      ...FIXTURE_CONTROLLER_RECORD,
      data: { ...FIXTURE_CONTROLLER_RECORD.data, name: 'Nom modifié intentionnellement' },
    };
    const template = controllerRecordFicheTemplate(modifiedRecord, 'fr');
    const variantPdf = await buildDocumentPdf({
      title: template.title,
      keyword: template.keyword,
      nature: template.nature,
      templateId: template.templateId,
      organisation: FIXTURE_ORG.name,
      generatedAt: FIXTURE_GENERATED_AT,
      language: 'fr',
      sections: template.sections,
      sourceData: modifiedRecord,
    });

    const texts = await extractPdfPageTexts(variantPdf);
    const full = texts.join('\n');
    const lastPage = texts[texts.length - 1] ?? '';
    const variantHash = createHash('sha256').update(JSON.stringify(modifiedRecord)).digest('hex');
    expect(variantHash).not.toBe(fixtureSourceHash(fixture));
    expect(containsText(full, 'Nom modifié intentionnellement')).toBe(true);
    expect(containsText(full, 'Gestion des candidatures')).toBe(false);
    expect(containsText(lastPage, variantHash)).toBe(true);
    expect(containsText(lastPage, fixtureSourceHash(fixture))).toBe(false);

    // The visual comparator also fails against the committed reference.
    const entry = manifestEntry(fixture);
    const reference = entry.pages[1];
    if (!reference) throw new Error('no reference page');
    const referencePng = readFileSync(join(PDF_REFERENCE_DIR, reference.file));
    const variantPages = await rasterizePdf(variantPdf);
    const variantPage = variantPages[1];
    if (!variantPage) throw new Error('no variant page');
    expect(comparePng(variantPage.png, referencePng).pass).toBe(false);
  }, 120_000);
});
