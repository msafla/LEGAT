# LEGAT — Legal and didactic content

LEGAT's pedagogy rests on **versioned, sourced legal content** (SPEC §22). This
document describes the format, the sources, the automatic checks and the
counter-verification procedure — and states honestly **what is verified today and
what is not**.

> LEGAT **ne constitue pas un conseil juridique** / does not constitute legal
> advice. This mention appears in the interface, the PDFs and the documentation.

## 1. Where content lives

| File | Content |
| --- | --- |
| `content/manifest.json` | Content version (`2026.12.20-brand.1`), consultation date, the **source registry** (13 sources) with verification status, and the content file map |
| `content/definitions.fr.json` / `definitions.en.json` | Glossary entries (SPEC §13): legal definition quoted word for word, article, source, simple explanation, example, counter-example, related terms, fields using the term |
| `content/field-help.json` | The **four layers** per field, in FR and EN: question, exact term + article, explanation, example/counter-example |
| `content/aipd.json` | DPIA screening rules: CNIL mandatory list, art. 35.3 cases, CNIL exemption list, the nine WP248 criteria |
| `content/enisa.json` | The ENISA severity scale: formula `SE = DPC × EI + CB`, DPC bases and adjustments, EI values, CB items, level thresholds |
| `content/retention.json` | CNIL retention referentials used for duration **suggestions** (`unverified`, see §2) |
| `content/cnil-notification-map.json` | Field-by-field correspondence between the LEGAT notification dossier and the **current CNIL form** (`pending_human_review`) |
| `content/register-model.json` | Column model for register import/export at the **CNIL spreadsheet model** format (`pending_human_review`) |
| `content/verification-notes.json` | **Explicit register of counter-verification notes** for every `unverified` / `pending_human_review` element (SPEC §22.2) — see §4 |
| `content/sources/` | **Offline copies** of source texts (13 files: RGPD articles 4, 9–10, 33–35 in FR/EN, ENISA, WP248 FR/EN, CNIL AIPD lists, retention referentials, notification form, register model) |

Every element carries: **identifier, language, source (URL), consultation date,
version**, verbatim citation where applicable, and a **`verificationStatus`**.
Formats are validated by **zod at build**; the content version is displayed in the
interface and in PDFs (last page, next to the SHA-256 fingerprint of the source
data). Any content update ships through a **release**.

## 2. Source registry and current verification status

From `content/manifest.json` (consulted 2026-12-19). **No source is `verified` yet**;
statuses are preserved exactly as recorded. The `2026.12.19-brand.1` rename changed
only the top-level content version and product mentions: source-entry versions,
offline legal sources and verification statuses were not changed.

The `2026.12.20-brand.1` LEGAT display rename likewise changed only the
top-level content version and current product mentions: source-entry versions,
legal citations in offline sources and verification statuses were not changed.

| Source | Version | Offline copy | Status |
| --- | --- | --- | --- |
| EUR-Lex RGPD art. 4 (FR) | 2016/679 | `content/sources/rgpd-art4.fr.txt` | `pending_human_review` |
| EUR-Lex RGPD art. 4 (EN) | 2016/679 | `content/sources/rgpd-art4.en.txt` | `pending_human_review` |
| EUR-Lex RGPD art. 9–10 (FR) | 2016/679 | `content/sources/rgpd-art9-10.fr.txt` | `pending_human_review` |
| EUR-Lex RGPD art. 9–10 (EN) | 2016/679 | `content/sources/rgpd-art9-10.en.txt` | `pending_human_review` |
| EUR-Lex RGPD art. 33–35 (FR) | 2016/679 | `content/sources/rgpd-art33-35.fr.txt` | `pending_human_review` |
| EUR-Lex RGPD art. 33–35 (EN) | 2016/679 | `content/sources/rgpd-art33-35.en.txt` | `pending_human_review` |
| ENISA severity methodology v1.0 (Dec. 2013) | 1.0 | `content/sources/enisa-methodology.txt` | `pending_human_review` |
| WP248 rev.01 criteria (EN) | WP248rev.01 | `content/sources/wp248.en.txt` | `pending_human_review` |
| WP248 rev.01 criteria (FR) | WP248rev.01 | `content/sources/wp248.fr.txt` | `pending_human_review` |
| CNIL notification form correspondence | 2026.12.19 | `content/sources/cnil-notification-form.txt` | `pending_human_review` |
| CNIL register model (spreadsheet columns) | 2026.12.19 | `content/sources/cnil-register-model.txt` | `pending_human_review` |
| **CNIL AIPD lists** (délibérations 2018-327, 2019-118) | 2018-327 + 2019-118 | `content/sources/cnil-aipd-lists.txt` | **`unverified`** |
| **CNIL retention referentials** | 2026.12.19 | `content/sources/cnil-retention.fr.txt` | **`unverified`** |

**Reading the statuses.** `pending_human_review` = automatic checks pass (schema,
offline citation match where a copy exists, FR/EN parity) and a human must still
confirm the citation against the official source. `unverified` = the content could
not be checked against the official source at all (e.g. the CNIL form or lists
accessible only with an account — SPEC §30.6); treat it as **indicative**, and do
not present it as confirmed. Each entry's exact concern is recorded in
`content/verification-notes.json` (53 notes at doc time: 51 `pending_human_review`,
2 `unverified`).

### Known content caveats (recorded, not hidden)

- **CNIL AIPD lists** (`content/aipd.json`): the mandatory/exemption list entries
  remain placeholders marked `unverified`, even though an offline copy of the CNIL
  page now exists. The DPIA indicator therefore relies on the art. 35.3 cases and
  the WP248 criteria until the lists are counter-verified.
- **CNIL retention referentials** (`content/retention.json`): `unverified`;
  suggestions only — LEGAT imposes no duration, the person decides and documents
  (art. 5.1.e, 30.1.f). English versions are LEGAT working translations awaiting
  review. A content test pins that they stay **explicitly unverified with notes**.
- **ENISA method**: anterior to the GDPR (designed for ePrivacy); LEGAT says so in
  the interface. The source's « sensitive data → 1 » line says « decreased by 1 »
  while the obtained score is 1; LEGAT keeps the **obtained score** (1), the only
  value consistent with base 4 (SPEC §8.2 counter-verification note). The suggestion
  thresholds (notify from *Medium*, communicate from *High*) are **LEGAT's choice**,
  not ENISA's, and are labelled as such.
- **English renderings of CNIL materials** are modelled as **translations linked to
  the French source**, not as verbatim legal quotations (DECISIONS.md); included in
  the stop-A checklist.
- **Leap-day retention anniversaries** follow the platform UTC anniversary behaviour;
  flagged for stop-A review rather than presented as a legal rule.

## 3. Automatic checks (every push)

The content suite (`tests/content/content.test.ts` and `tests/content/corpus.test.ts`,
run by `npm run check`) verifies:

- every content file validates against its zod schema;
- every **verbatim citation** appears word for word in its **offline source copy**;
- every manifest source that declares an offline copy actually has one;
- every referenced term exists; every cited article exists;
- every field has its **FR and EN** help (four layers complete);
- FR/EN parity of the glossary, covering the whole SPEC §13 core;
- every CNIL notification input field maps to the form correspondence, and register
  columns map to real LEGAT schema fields;
- retention referentials stay **explicitly `unverified` with notes** (a test pins
  this — do not mark them verified without the §4 procedure).

These checks catch drift and omissions; they do **not** replace human review of
legal meaning.

**State at doc time (2026-12-22)**: the suite is **green** within the full gate
(`npm run check`: **283 tests in 33 files**; `npm run test:e2e`: **15 Playwright tests**,
both green). Green tests mean the corpus is internally consistent and citations
match the offline copies — **not** that the legal content is counter-verified:
every `unverified` / `pending_human_review` status in §2 still stands.

## 4. Counter-verification procedure (SPEC §22.2)

There is no external legal reviewer; counter-verification is internal and double:

1. **Offline copies**: each source text is downloaded and kept in
   `content/sources/` so citations can be checked without network.
2. **Automatic tests** (above) on every push.
3. **Verification notes register**: every `unverified` or `pending_human_review`
   element has an entry in **`content/verification-notes.json`** stating its target,
   status and the exact concern (e.g. a truncated citation span to confirm on
   EUR-Lex). The existing zod schemas do not allow an inline note field, so the
   register carries it. **No element may move to `verified` without the independent
   double check (agent + person) recorded at release.**
4. **Release checklist — double independent control** (one agent, one person) of:
   - citations against official sources;
   - the ENISA scale (bases, adjustments, EI, CB, thresholds);
   - the CNIL AIPD lists (mandatory, exemption);
   - the field-by-field correspondence with the **current CNIL notification form**;
   - the CNIL retention repositories.
5. **Stop point A** (before going public, SPEC §30.4): the person validates the
   counter-verification checklist with the status of each control. Content marked
   `unverified` is listed there explicitly.

### When a source is unreachable

Retry later; keep every downloaded source in the offline copy (SPEC §30.6). If the
CNIL form is only accessible with an account, build the correspondence from the
CNIL's public documentation and mark each unconfirmed field `unverified` in
`content/` — never silently.

## 5. Adding or changing content

1. Edit the relevant file in `content/` (or add one and reference it in
   `content/manifest.json`).
2. Fill every mandatory field: `id`, `language`, `source`, `consultedAt`, `version`,
   `verificationStatus`; add the offline copy under `content/sources/` when the
   source permits it.
3. For citations: quote **word for word** and make sure the offline copy contains
   the quote exactly.
4. Add or update the element's entry in **`content/verification-notes.json`** when
   its status is `unverified` or `pending_human_review`.
5. Bump `version` in `content/manifest.json` **and** `CONTENT_VERSION` in
   `src/shared/limits.ts`.
6. Run `npx vitest run tests/content` and `npm run check`.
7. Ship through a release; human counter-verification per §4 before stop point A
   and before each release (stop point B).

## 6. What LEGAT deliberately does not do with content

- No automatic fetch of legal sources at runtime (local-first, no egress).
- No « unofficial translation » disclaimer on CNIL materials: the FR original and
  the EN version each carry their source link (SPEC §21); EN renderings of CNIL
  lists are translations linked to the FR source (see §2).
- No legal conclusions presented as such: scores, thresholds and obligation
  reasonings always display their inputs, rule, formula and source.
