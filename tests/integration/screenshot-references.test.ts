import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';

interface ScreenshotCapture {
  file: string;
  bytes: number;
  sha256: string;
  width: number;
  height: number;
}

interface ScreenshotManifest {
  engine: string;
  engineVersion: string | null;
  engineVersionNote?: string;
  demoClock: string;
  outDir: string;
  captures: ScreenshotCapture[];
}

const SCREENSHOTS_DIR = join(process.cwd(), 'docs', 'screenshots');
const REFERENCE_DIR = join(SCREENSHOTS_DIR, 'reference');
const README_SELECTIONS = {
  'onboarding-fr.png': '01-onboarding.fr@1x.png',
  'dashboard-fr.png': '02-dashboard.fr@1x.png',
  'breach-alerts-fr.png': '12-breach-alerts.fr@1x.png',
  'keys-fr.png': '13-keys.fr@1x.png',
} as const;

function loadManifest(): ScreenshotManifest {
  return JSON.parse(readFileSync(join(REFERENCE_DIR, 'manifest.json'), 'utf8')) as ScreenshotManifest;
}

function referencePath(file: string): string {
  expect(file).toMatch(/^[A-Za-z0-9][A-Za-z0-9.@-]*\.png$/);
  expect(isAbsolute(file)).toBe(false);
  expect(file.includes('..')).toBe(false);
  return join(REFERENCE_DIR, file);
}

/**
 * Integrity checks for the versioned stop-point-A evidence only. These tests do
 * not claim to compare the current UI with the references; capture review and
 * any visual comparison remain deliberate, separate activities.
 */
describe('UI screenshot references', () => {
  it('manifest is complete, unique and portable', () => {
    const manifest = loadManifest();
    expect(manifest.engine).toBe('chromium');
    if (manifest.engineVersion === null) {
      expect(manifest.engineVersionNote).toContain('Not recorded');
    } else {
      expect(manifest.engineVersion.length).toBeGreaterThan(0);
    }
    expect(manifest.demoClock).toBe('2028-04-15T10:00:00.000Z');
    expect(manifest.outDir).toBe('docs/screenshots/reference');
    expect(manifest.captures).toHaveLength(88);
    expect(new Set(manifest.captures.map((capture) => capture.file)).size).toBe(88);
    for (const capture of manifest.captures) {
      referencePath(capture.file);
      expect(Number.isInteger(capture.width) && capture.width > 0).toBe(true);
      expect(Number.isInteger(capture.height) && capture.height > 0).toBe(true);
    }
    const activePatterns = readFileSync(join(process.cwd(), '.gitignore'), 'utf8')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '' && !line.startsWith('#'));
    expect(activePatterns.some((pattern) => pattern.includes('reference'))).toBe(false);
    expect(activePatterns).not.toContain('docs/');
    expect(activePatterns).not.toContain('docs/screenshots/');
  });

  it('all 88 PNGs match their recorded bytes, SHA-256 and dimensions', () => {
    for (const capture of loadManifest().captures) {
      const bytes = readFileSync(referencePath(capture.file));
      expect(bytes.length, capture.file).toBe(capture.bytes);
      expect(createHash('sha256').update(bytes).digest('hex'), capture.file).toBe(capture.sha256);
      const png = PNG.sync.read(bytes);
      expect(png.width, capture.file).toBe(capture.width);
      expect(png.height, capture.file).toBe(capture.height);
      expect(Math.max(png.width, png.height), capture.file).toBeLessThanOrEqual(4096);
    }
  });

  it('README selections are byte-identical to the reference set', () => {
    for (const [selected, reference] of Object.entries(README_SELECTIONS)) {
      const selectedBytes = readFileSync(join(SCREENSHOTS_DIR, selected));
      const referenceBytes = readFileSync(referencePath(reference));
      expect(selectedBytes.equals(referenceBytes), selected).toBe(true);
    }
  });
});
