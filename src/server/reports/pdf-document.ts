/**
 * Takumi PDF renderer for ASTRÉE MS report templates (SPEC §19.3 charter).
 *
 * Layout facts verified empirically against takumi-pdf 0.15.0 under Node 24
 * (see tests/reference/pdf/manifest.json for the pinned tool versions):
 * - `breakBefore: 'page'` really forces a page break; the body and the
 *   provenance block each start on a fresh page.
 * - header/footer bands draw inside the top/bottom margin strips, so the
 *   margins reserve their space; `pages.first` removes them from the cover.
 * - a full-bleed cover is not reachable while bands are used (negative
 *   margins are clamped, absolute positioning overflows across pages), so
 *   the cover is a dark panel filling the whole content box.
 * - Poppins covers neither ✓/●/→/★ nor ⚠: badge icons are CSS-drawn
 *   (check, cross) or use confirmed glyphs (! ? + •).
 * - renders are byte-identical for identical input; `metadata.creationDate`
 *   is derived from the injected `generatedAt`, never from the wall clock.
 *
 * This module intentionally imports no database module so that deterministic
 * fixtures and the visual tests can render PDFs without opening a database.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement, type ReactNode } from 'react';
import type { Lang } from '../../shared/core';
import { contentVersion } from '../core/content';
import { AppError } from '../http/errors';
import {
  formatPdfDateTime,
  labels,
  type PdfArticleBox,
  type PdfBadge,
  type PdfBadgeIcon,
  type PdfBadgeTone,
  type PdfField,
  type PdfSection,
  type PdfTable,
  type TemplateLabels,
} from './templates';

export type BuildDocumentPdfOptions = {
  title: string;
  /** Cover keyword rendered at weight 600 (SPEC §19.3); defaults to the title. */
  keyword?: string;
  /** Document nature shown in the interior footer; defaults to the title. */
  nature?: string;
  /** Stable template identifier shown on the provenance page. */
  templateId?: string;
  /** Organisation NAME (routes resolve it via getOrganisation, never a raw UUID). */
  organisation: string;
  language: Lang;
  /** ISO generation instant injected by the runtime clock or a fixed fixture. */
  generatedAt: string;
  sections: PdfSection[];
  sourceData: unknown;
};

const PAGE_HEIGHT_PX = 1122.52; // A4 height at 96 dpi
const MARGIN = { top: 64, bottom: 64, left: 48, right: 48 } as const;
// A hair below the exact content height so the cover can never spill over.
const COVER_HEIGHT_PX = PAGE_HEIGHT_PX - MARGIN.top - MARGIN.bottom - 0.01;

const COLOR = {
  deep: '#360058',
  violet: '#451DC7',
  accent: '#04F06A',
  grid: '#E5E0F0',
  altRow: '#F7F5FC',
  headerBg: '#F0EDFB',
  articleBorder: '#D9D0F5',
  ink: '#111111',
  muted: '#625B70',
  onDarkMuted: '#D8CFE8',
  white: '#FFFFFF',
} as const;

const BADGE_TONES: Record<PdfBadgeTone, { fg: string; bg: string; border: string; text: string }> = {
  violet: { fg: '#451DC7', bg: '#F0EDFB', border: '#D9D0F5', text: '#360058' },
  green: { fg: '#0B7A45', bg: '#E6F6EE', border: '#B7E4CD', text: '#0B7A45' },
  amber: { fg: '#8A5A00', bg: '#FDF3E3', border: '#F0D9A8', text: '#8A5A00' },
  red: { fg: '#B3261E', bg: '#FDECEA', border: '#F5C6C2', text: '#B3261E' },
  grey: { fg: '#625B70', bg: '#F1EFF4', border: '#D9D4E0', text: '#625B70' },
};

const CELL_STYLE = {
  border: `1px solid ${COLOR.grid}`,
  padding: '5px 8px',
  verticalAlign: 'top',
  fontSize: 10,
  lineHeight: 1.45,
} as const;

const NUMERIC_CELL_STYLE = { fontVariantNumeric: 'tabular-nums', textAlign: 'right' } as const;

const SECTION_TITLE_STYLE = {
  color: COLOR.violet,
  fontSize: 15,
  fontWeight: 500,
  borderBottom: `1px solid ${COLOR.grid}`,
  paddingBottom: 6,
  marginTop: 0,
  marginBottom: 10,
  // takumi accepts breakInside 'avoid' but only auto/page/always/left/right
  // for breakBefore/breakAfter (verified against the renderer error messages).
  breakInside: 'avoid',
} as const;

function font(name: string, weight: number) {
  for (const path of [join(process.cwd(), 'public', 'fonts', name), join(process.cwd(), 'dist', 'web', 'fonts', name)]) {
    if (existsSync(path)) {
      return { name: 'Poppins', data: new Uint8Array(readFileSync(path)), weight, style: 'normal' };
    }
  }
  return null;
}

function glyph(char: string): ReactNode {
  return createElement(
    'span',
    { style: { color: COLOR.white, fontSize: 10, fontWeight: 600, lineHeight: 1, fontFamily: 'Poppins' } },
    char,
  );
}

function badgeIcon(icon: PdfBadgeIcon): ReactNode {
  switch (icon) {
    case 'check':
      // CSS-drawn check: Poppins has no ✓ glyph.
      return createElement('div', {
        style: {
          width: 5,
          height: 9,
          borderRight: `2px solid ${COLOR.white}`,
          borderBottom: `2px solid ${COLOR.white}`,
          transform: 'rotate(45deg)',
          marginTop: -2,
        },
      });
    case 'cross':
      return createElement(
        'div',
        { style: { position: 'relative', width: 10, height: 10 } },
        createElement('div', {
          style: {
            position: 'absolute',
            top: 4,
            left: 0,
            width: 10,
            height: 2,
            backgroundColor: COLOR.white,
            transform: 'rotate(45deg)',
          },
        }),
        createElement('div', {
          style: {
            position: 'absolute',
            top: 4,
            left: 0,
            width: 10,
            height: 2,
            backgroundColor: COLOR.white,
            transform: 'rotate(-45deg)',
          },
        }),
      );
    case 'plus':
      return glyph('+');
    case 'question':
      return glyph('?');
    case 'exclaim':
      return glyph('!');
    case 'dot':
      return glyph('•');
  }
}

function renderBadge(badge: PdfBadge, key: number): ReactNode {
  const tone = BADGE_TONES[badge.tone];
  return createElement(
    'div',
    {
      key,
      style: {
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        backgroundColor: tone.bg,
        border: `1px solid ${tone.border}`,
        borderRadius: 999,
        padding: '3px 10px 3px 4px',
      },
    },
    createElement(
      'div',
      {
        style: {
          width: 14,
          height: 14,
          borderRadius: 4,
          backgroundColor: tone.fg,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        },
      },
      badgeIcon(badge.icon),
    ),
    createElement(
      'span',
      { style: { fontFamily: 'Poppins', fontSize: 9, fontWeight: 500, color: tone.text } },
      badge.label,
    ),
  );
}

function renderArticleBox(box: PdfArticleBox, l: TemplateLabels, key: number): ReactNode {
  return createElement(
    'div',
    {
      key,
      style: {
        border: `1px solid ${COLOR.articleBorder}`,
        borderLeft: `3px solid ${COLOR.violet}`,
        backgroundColor: COLOR.altRow,
        borderRadius: 4,
        padding: '8px 12px',
        marginBottom: 8,
        breakInside: 'avoid',
      },
    },
    createElement(
      'div',
      {
        style: {
          fontSize: 8,
          letterSpacing: 1,
          color: COLOR.violet,
          fontWeight: 600,
          textTransform: 'uppercase',
        },
      },
      l.common.article,
    ),
    createElement(
      'div',
      { style: { fontSize: 11, fontWeight: 600, color: COLOR.deep, marginTop: 2 } },
      box.reference,
    ),
    box.text
      ? createElement(
          'div',
          { style: { fontSize: 10, color: COLOR.ink, marginTop: 4, lineHeight: 1.5 } },
          box.text,
        )
      : null,
  );
}

function renderFieldsTable(fields: PdfField[]): ReactNode {
  return createElement(
    'table',
    { style: { width: '100%', borderCollapse: 'collapse', marginTop: 4, marginBottom: 4 } },
    createElement(
      'tbody',
      {},
      fields.map((field, index) =>
        createElement(
          'tr',
          { key: index, style: { backgroundColor: index % 2 ? COLOR.altRow : COLOR.white } },
          createElement('td', { style: { ...CELL_STYLE, width: '34%', color: COLOR.muted } }, field.label),
          createElement(
            'td',
            { style: { ...CELL_STYLE, ...(field.numeric ? NUMERIC_CELL_STYLE : {}) } },
            field.value,
          ),
        ),
      ),
    ),
  );
}

function renderDataTable(table: PdfTable): ReactNode {
  const numeric = new Set(table.numericColumns ?? []);
  return createElement(
    'table',
    { style: { width: '100%', borderCollapse: 'collapse', marginTop: 4, marginBottom: 4 } },
    createElement(
      'tr',
      { style: { backgroundColor: COLOR.headerBg } },
      table.headers.map((header, index) =>
        createElement(
          'th',
          {
            key: index,
            style: {
              ...CELL_STYLE,
              color: COLOR.deep,
              fontWeight: 600,
              textAlign: numeric.has(index) ? 'right' : 'left',
            },
          },
          header,
        ),
      ),
    ),
    table.rows.map((row, rowIndex) =>
      createElement(
        'tr',
        { key: rowIndex, style: { backgroundColor: rowIndex % 2 ? COLOR.altRow : COLOR.white } },
        row.map((cell, cellIndex) =>
          createElement(
            'td',
            { key: cellIndex, style: { ...CELL_STYLE, ...(numeric.has(cellIndex) ? NUMERIC_CELL_STYLE : {}) } },
            cell,
          ),
        ),
      ),
    ),
  );
}

function renderSection(section: PdfSection, l: TemplateLabels, key: number): ReactNode {
  return createElement(
    'section',
    { key, style: { marginBottom: 22 } },
    createElement('h2', { style: SECTION_TITLE_STYLE }, section.title),
    section.badges?.length
      ? createElement(
          'div',
          { style: { display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 10, breakInside: 'avoid' } },
          section.badges.map((badge, index) => renderBadge(badge, index)),
        )
      : null,
    (section.paragraphs ?? []).map((paragraph, index) =>
      createElement(
        'p',
        { key: index, style: { lineHeight: 1.55, marginTop: 0, marginBottom: 8 } },
        paragraph,
      ),
    ),
    section.fields?.length ? renderFieldsTable(section.fields) : null,
    section.table ? renderDataTable(section.table) : null,
    section.articles?.length
      ? createElement(
          'div',
          { style: { marginTop: 6 } },
          section.articles.map((box, index) => renderArticleBox(box, l, index)),
        )
      : null,
  );
}

/** Render a detached document; no database or network access happens here. */
export async function buildDocumentPdf(options: BuildDocumentPdfOptions): Promise<Uint8Array> {
  const { render } = (await import('takumi-pdf')) as unknown as {
    render: (node: ReactNode, renderOptions: Record<string, unknown>) => Promise<Uint8Array>;
  };
  const { PageNumber, TotalPages } = await import('takumi-pdf/primitives');
  const lang = options.language;
  const l = labels(lang);
  const generatedAt = options.generatedAt;
  const nature = options.nature ?? options.title;
  const keyword = options.keyword ?? options.title;
  // Source-data SHA-256 semantics preserved: hash of JSON.stringify(sourceData).
  const hash = createHash('sha256').update(JSON.stringify(options.sourceData)).digest('hex');
  const version = contentVersion();
  const generatedLabel = formatPdfDateTime(generatedAt, lang);
  const creationDate = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(generatedAt)
    ? generatedAt.slice(0, 19)
    : undefined;

  const cover = createElement(
    'div',
    {
      style: {
        height: COVER_HEIGHT_PX,
        boxSizing: 'border-box',
        padding: '56px 48px',
        color: COLOR.white,
        backgroundColor: COLOR.deep,
        backgroundImage: `radial-gradient(circle at 80% 10%, ${COLOR.violet} 0%, ${COLOR.deep} 65%)`,
        fontFamily: 'Poppins',
        display: 'flex',
        flexDirection: 'column',
      },
    },
    createElement('div', { style: { color: COLOR.accent, fontSize: 40, fontWeight: 600, lineHeight: 1 } }, '*'),
    createElement('div', { style: { marginTop: 88, fontSize: 13, letterSpacing: 4, fontWeight: 500 } }, 'ASTRÉE MS'),
    createElement(
      'div',
      { style: { marginTop: 28, fontSize: 12, letterSpacing: 3, fontWeight: 600, color: COLOR.accent } },
      keyword,
    ),
    createElement(
      'h1',
      { style: { marginTop: 14, marginBottom: 0, fontSize: 34, fontWeight: 300, lineHeight: 1.25 } },
      options.title,
    ),
    createElement('div', { style: { marginTop: 36, fontSize: 16 } }, options.organisation),
    createElement('div', { style: { flexGrow: 1 } }),
    createElement(
      'div',
      { style: { fontSize: 10, lineHeight: 1.7, color: COLOR.onDarkMuted } },
      createElement('div', {}, `${l.cover.generatedOn} ${generatedLabel}`),
      createElement(
        'div',
        {},
        `${l.cover.language} ${lang.toUpperCase()} · ${l.cover.legalContent} ${version}`,
      ),
      createElement('div', {}, nature),
    ),
  );

  const body = createElement(
    'div',
    { style: { breakBefore: 'page', fontFamily: 'Poppins', fontSize: 11, color: COLOR.ink } },
    options.sections.map((section, index) => renderSection(section, l, index)),
  );

  const provenanceFields: PdfField[] = [
    { label: l.provenance.sourceHash, value: hash },
    { label: l.provenance.contentVersion, value: version },
    { label: l.provenance.generatedOn, value: generatedLabel },
    ...(options.templateId ? [{ label: l.provenance.template, value: options.templateId }] : []),
  ];
  const provenance = createElement(
    'div',
    { style: { breakBefore: 'page', fontFamily: 'Poppins', fontSize: 11, color: COLOR.ink } },
    createElement('h2', { style: SECTION_TITLE_STYLE }, l.provenance.title),
    createElement(
      'div',
      {
        style: {
          border: `1px solid ${COLOR.grid}`,
          borderLeft: `3px solid ${COLOR.violet}`,
          backgroundColor: COLOR.altRow,
          borderRadius: 4,
          padding: '16px 20px',
          breakInside: 'avoid',
        },
      },
      renderFieldsTable(provenanceFields),
    ),
    createElement(
      'p',
      { style: { marginTop: 16, fontSize: 10, color: COLOR.muted, lineHeight: 1.6 } },
      l.provenance.disclaimer,
    ),
  );

  const headerBand = createElement(
    'div',
    {
      style: {
        width: '100%',
        boxSizing: 'border-box',
        height: MARGIN.top,
        padding: `0 ${MARGIN.left}px`,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        borderBottom: `1px solid ${COLOR.violet}`,
        fontFamily: 'Poppins',
      },
    },
    createElement(
      'span',
      { style: { fontSize: 8, letterSpacing: 1, color: COLOR.violet, fontWeight: 500 } },
      nature.toUpperCase(),
    ),
    createElement(
      'span',
      { style: { fontSize: 8, letterSpacing: 1, color: COLOR.violet, fontWeight: 500 } },
      'ASTRÉE MS',
    ),
  );

  const footerBand = createElement(
    'div',
    {
      style: {
        width: '100%',
        boxSizing: 'border-box',
        height: MARGIN.bottom,
        padding: `0 ${MARGIN.left}px`,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        borderTop: `1px solid ${COLOR.grid}`,
        fontFamily: 'Poppins',
        fontSize: 8,
        color: COLOR.muted,
      },
    },
    createElement(
      'span',
      {},
      `${options.organisation} · ${nature} · ${l.footer.generatedOn} ${generatedLabel}`,
    ),
    createElement(
      'span',
      {},
      `${l.footer.page} `,
      createElement(PageNumber),
      ' / ',
      createElement(TotalPages),
    ),
  );

  const bytes = await render(
    createElement('div', {}, cover, body, provenance),
    {
      size: 'a4',
      fonts: [
        font('Poppins-Light.ttf', 300),
        font('Poppins-Regular.ttf', 400),
        font('Poppins-Medium.ttf', 500),
        font('Poppins-SemiBold.ttf', 600),
      ].filter(Boolean),
      margin: MARGIN,
      header: headerBand,
      footer: footerBand,
      pages: { first: { header: false, footer: false } },
      metadata: { title: options.title, ...(creationDate ? { creationDate } : {}) },
    },
  );
  if (bytes.byteLength > 64 * 1024 * 1024) throw new AppError(422, 'pdf_too_large', 'PDF exceeds 64 MiB');
  return bytes;
}
