/**
 * Shared PDF rasterisation and comparison helpers for the visual-reference
 * tests (SPEC §19.3 « chaque gabarit est comparé à une capture de référence »
 * and §27 « PDF : comparaison aux captures de référence »).
 *
 * Toolchain (pinned in tests/reference/pdf/manifest.json):
 * - rendering: pdfjs-dist legacy build + @napi-rs/canvas, scale 1 (96 dpi/72 dpi
 *   page raster of 596x842 for A4), proven byte-stable under Node 24;
 * - comparison: pngjs + pixelmatch with a small documented antialiasing
 *   tolerance (threshold 0.1, at most 0.1 % differing pixels);
 * - text extraction: pdfjs getTextContent (used for content assertions so a
 *   blank or wrong render cannot pass).
 *
 * References are only ever written by `npm run capture:pdf`
 * (scripts/capture-pdf.ts); nothing in this module writes to tests/reference.
 */
import { createCanvas } from '@napi-rs/canvas';
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const PDF_RENDER_SCALE = 1;
/** pixelmatch colour-distance threshold (0..1, smaller = more strict). */
export const PIXELMATCH_THRESHOLD = 0.1;
/** At most 0.1 % of pixels may differ (antialiasing tolerance). */
export const MAX_DIFF_PIXEL_RATIO = 0.001;

type PdfPageLike = {
  getViewport(options: { scale: number }): { width: number; height: number };
  render(options: { canvas: unknown; viewport: unknown }): { promise: Promise<void> };
  getTextContent(): Promise<{ items: Array<{ str: string }> }>;
};

type PdfDocumentLike = {
  numPages: number;
  getPage(pageNumber: number): Promise<PdfPageLike>;
  cleanup(): Promise<void>;
};

let workerConfigured = false;

function configureWorker(): void {
  if (workerConfigured) return;
  GlobalWorkerOptions.workerSrc = pathToFileURL(
    join(process.cwd(), 'node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs'),
  ).href;
  workerConfigured = true;
}

async function withPdfDocument<T>(pdf: Uint8Array, fn: (doc: PdfDocumentLike) => Promise<T>): Promise<T> {
  configureWorker();
  // pdfjs transfers (detaches) the ArrayBuffer it is given; hand it a copy so
  // the caller's bytes stay intact for hashing and determinism comparisons.
  const data = pdf.slice();
  const task = getDocument({
    data,
    standardFontDataUrl: `${pathToFileURL(join(process.cwd(), 'node_modules/pdfjs-dist/standard_fonts')).href}/`,
    cMapUrl: `${pathToFileURL(join(process.cwd(), 'node_modules/pdfjs-dist/cmaps')).href}/`,
    wasmUrl: `${pathToFileURL(join(process.cwd(), 'node_modules/pdfjs-dist/wasm')).href}/`,
    maxImageSize: 16_777_216,
  });
  const doc = (await task.promise) as unknown as PdfDocumentLike;
  try {
    return await fn(doc);
  } finally {
    await doc.cleanup();
    await task.destroy();
  }
}

export type RasterPage = {
  pageNumber: number;
  width: number;
  height: number;
  png: Buffer;
};

/** Rasterises every page of the PDF at {@link PDF_RENDER_SCALE}. */
export async function rasterizePdf(pdf: Uint8Array): Promise<RasterPage[]> {
  return withPdfDocument(pdf, async (doc) => {
    const pages: RasterPage[] = [];
    for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
      const page = await doc.getPage(pageNumber);
      const viewport = page.getViewport({ scale: PDF_RENDER_SCALE });
      const width = Math.ceil(viewport.width);
      const height = Math.ceil(viewport.height);
      const canvas = createCanvas(width, height);
      await page.render({ canvas, viewport }).promise;
      pages.push({ pageNumber, width, height, png: canvas.toBuffer('image/png') });
    }
    return pages;
  });
}

/** Extracts the text of every page (one string per page). */
export async function extractPdfPageTexts(pdf: Uint8Array): Promise<string[]> {
  return withPdfDocument(pdf, async (doc) => {
    const texts: string[] = [];
    for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
      const page = await doc.getPage(pageNumber);
      const content = await page.getTextContent();
      texts.push(content.items.map((item) => item.str).join(' '));
    }
    return texts;
  });
}

export type CompareResult = {
  pass: boolean;
  /** True when the failure comes from a dimension mismatch. */
  dimensionMismatch: boolean;
  width: number;
  height: number;
  diffPixels: number;
  totalPixels: number;
  diffRatio: number;
  /** Diff image (differing pixels highlighted), null when there is nothing to show. */
  diffPng: Buffer | null;
};

/**
 * Compares two PNG buffers. Dimensions must be identical; otherwise the
 * result fails immediately. Otherwise pixelmatch runs with the documented
 * antialiasing tolerance and the differing-pixel ratio must stay under
 * {@link MAX_DIFF_PIXEL_RATIO}.
 */
export function comparePng(
  actual: Buffer,
  expected: Buffer,
  options: { threshold?: number; maxRatio?: number } = {},
): CompareResult {
  const threshold = options.threshold ?? PIXELMATCH_THRESHOLD;
  const maxRatio = options.maxRatio ?? MAX_DIFF_PIXEL_RATIO;
  const actualPng = PNG.sync.read(actual);
  const expectedPng = PNG.sync.read(expected);
  if (actualPng.width !== expectedPng.width || actualPng.height !== expectedPng.height) {
    const totalPixels = actualPng.width * actualPng.height;
    return {
      pass: false,
      dimensionMismatch: true,
      width: actualPng.width,
      height: actualPng.height,
      diffPixels: totalPixels,
      totalPixels,
      diffRatio: 1,
      diffPng: null,
    };
  }
  const { width, height } = actualPng;
  const diff = new PNG({ width, height });
  const diffPixels = pixelmatch(actualPng.data, expectedPng.data, diff.data, width, height, {
    threshold,
    includeAA: false,
  });
  const totalPixels = width * height;
  const diffRatio = totalPixels === 0 ? 0 : diffPixels / totalPixels;
  return {
    pass: diffRatio <= maxRatio,
    dimensionMismatch: false,
    width,
    height,
    diffPixels,
    totalPixels,
    diffRatio,
    diffPng: diffPixels > 0 ? PNG.sync.write(diff) : null,
  };
}

/** Collapses whitespace so text assertions survive pdfjs run splitting. */
export function normalizeText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** Removes all whitespace so assertions survive mid-word run splits. */
export function compactText(text: string): string {
  return text.replace(/\s+/g, '');
}

export function containsText(haystack: string, needle: string): boolean {
  return (
    normalizeText(haystack).includes(normalizeText(needle)) ||
    compactText(haystack).includes(compactText(needle))
  );
}

/* ------------------------------------------------------------------------- */
/* Reference manifest (written only by scripts/capture-pdf.ts)               */
/* ------------------------------------------------------------------------- */

export const PDF_REFERENCE_DIR = join(process.cwd(), 'tests', 'reference', 'pdf');
export const PDF_DIFF_DIR = join(process.cwd(), 'test-results', 'pdf-diffs');

export type PdfReferencePage = {
  file: string;
  sha256: string;
  width: number;
  height: number;
};

export type PdfReferenceFixture = {
  id: string;
  templateId: string;
  language: string;
  title: string;
  organisation: string;
  generatedAt: string;
  pdfSha256: string;
  pageCount: number;
  pages: PdfReferencePage[];
};

export type PdfReferenceManifest = {
  schema: string;
  generatedBy: string;
  note: string;
  contentVersion: string;
  scale: number;
  comparison: {
    pixelmatchThreshold: number;
    maxDiffPixelRatio: number;
    includeAA: boolean;
    description: string;
  };
  tools: Record<string, string>;
  fixtures: PdfReferenceFixture[];
};
