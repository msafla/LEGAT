# LEGAT — Maintenance guide

Architecture, tests, Docker, CI, releases, backups and content updates. The
definitive `ASTREE_*` variable list is shared with [AUTH.md](AUTH.md).

> **State verified 2026-12-22 by the main agent** under Node **24.21.0**:
> `npm run check` green (283 tests, 33 files), `npm run test:e2e` green (15
> Playwright tests), `npm run build` green, clean `npm ci` succeeded (606 packages).
> The separate **fresh-copy preflight** also passed install/check/build/E2E,
> audits and gitleaks (§18; not a Git clone or remote CI). OpenAPI declares
> **100 operations**. Full/production npm
> audits report **0 vulnerabilities** and local `gitleaks detect --no-git` is
> **clean**. The post-rename local linux/amd64 image passed hardening checks;
> Trivy **0.76.2** reports **0 fixable HIGH/CRITICAL and 0 secrets** under the
> dated policy. Docker, Trivy, preflight and capture evidence is centralized in
> [VERIFICATION.md](VERIFICATION.md); no remote CI or publication is claimed.

## 1. Architecture

```
Browser (React 19 + Vite + Tailwind v4, src/web/)
   │  HTTPS/HTTP, same origin; anti-CSRF guards (Host, Origin, X-Astree-Request: 1)
   │  team mode: session cookie (astree_session) or OIDC redirect
   ▼
Fastify 5 server (src/server/)  ── port 4318, loopback by default
   ├── http/      guards, security headers, problem+json errors, /api/v1 rewriting
   ├── routes/    thin routes: validate (strict zod), delegate
   │              (core, records, breaches, obligations, exports, imports,
   │               system, mcp, backups, auth, accounts, members, organisation-transfer)
   ├── auth/      team sign-in: providers (LDAP/OIDC), sessions, service, cookies
   ├── core/      organisations, api-keys, authz, audit, activity/events,
   │              proposals, backups, retention, dashboard, content, accounts, members
   ├── modules/gdpr/  records, breaches, dpia, obligations, notifications, alerts, parties, rules
   ├── db/        better-sqlite3, STRICT tables, migrations (schema v7), append-only audit
   ├── reports/   PDF exporters (takumi-pdf)
   └── openapi/   operation catalog (100 operations) + OpenAPI 3.1 generation
   ▲
   │  loopback HTTP only, Bearer Assistant IA key
MCP stdio adapter (src/mcp/)  ── search_api + execute (QuickJS/Wasm sandbox)
```

- **Runtime** (`src/server/runtime.ts`): opens the database, creates `backups/`,
  `imports/`, `exports/`, `restores/` under the data dir, seeds `instance_settings`
  and `content_versions`, and selects the clock — **system clock**, or the **fixed
  demo clock** (`2028-04-15T10:00:00Z`) when `ASTREE_DEMO=1`. The clock is injectable
  for tests.
- **Instance lock** (`src/server/storage/instance-lock.ts`): a single instance may
  use a data directory; the lock file is a **sibling** of the data dir
  (`<dataDir>.lock`) — keep the parent writable. If the lock is compromised, the
  server shuts down.
- **No egress**: the runtime makes no outbound network call except the configured
  LDAP/OIDC providers. Fonts, assets and content are embedded.

## 2. Data model

SQLite `STRICT` tables; text IDs (UUIDv7, server-generated); ISO 8601 UTC
timestamps; every business table carries `org_id`, `revision` (optimistic
concurrency), `created_at`, `updated_at`. **Schema version 7**
(`CURRENT_SCHEMA_VERSION` in `src/server/db/migrate.ts`), migrations in
`src/server/db/migrations/`:

- `001_initial.sql` — `instance_settings`, `organisations`, `users`, `memberships`,
  `api_keys`, `parties`, `controller_records` + `controller_record_versions`,
  `processor_records` + `processor_record_versions`, `dpia_screenings`, `breaches`,
  `breach_events`, `cnil_notifications`, `processor_alerts`, `obligation_overrides`,
  `proposals`, `audit_events` (append-only), `events`, `erasures`,
  `content_versions`, `idempotency_keys`.
- `002_mcp_payload.sql` — adds `proposals.arguments_json`.
- `003_auth.sql` — `auth_sessions` (SHA-256 token hash, sliding idle expiry) and
  `auth_oidc_transactions` (single-use, expiring, hashed state).
- `004_instance_proposals.sql` — rebuilds `proposals` with **nullable `org_id`** for
  genuine instance-level operations (e.g. `backups.create` approvals); organisation
  proposals keep their FK behavior.
- `005_session_absolute_expiry.sql` — adds `auth_sessions.absolute_expires_at` and
  backfills existing sessions at `created_at + 12 h`; resolution enforces
  `min(idle_expires_at, absolute_expires_at)` and the cookie is renewed on idle slides.
- `006_proposal_client_name.sql` — adds internal `proposals.client_name` and
  backfills it from the original `proposal.create` audit; public DTOs and approval
  guards are unchanged.
- `007_erasure_redaction.sql` — lets a retention purge empty the content of audit
  rows; every other change or deletion of an audit row stays refused.

Account administration uses the existing `users` and `auth_sessions` tables and
required **no migration**; the next free migration number is **008**.

**Obligations are computed, not stored**; only « Non applicable » overrides are
persisted (`obligation_overrides`, with justification and author).

**Migration rule (SPEC §2.9)**: one migration per schema change; never edit a
published migration; bump `CURRENT_SCHEMA_VERSION` and register the migration in
`MIGRATIONS`. Migration behaviour is covered by `tests/integration/migrations.test.ts`.

## 3. Backups and restore

Implemented in `src/server/core/backups.ts`, exposed by `src/server/routes/backups.ts`
(`GET/POST /api/v1/backups`, `GET /api/v1/backups/{id}`,
`POST /api/v1/backups/{id}/restore`).

- **Create**: backup via SQLite **`serialize()`** — synchronous, so it can run inside
  the approval transaction — written with mode `0600`, plus a JSON manifest carrying
  SHA-256, size, schema version, reason and timestamp. **No temp sidecar files.**
  Audited (`backup.create`) with a `backup.created` event.
- **Automatic backups** (`src/server/index.ts`): one backup runs **at startup**, then
  every `ASTREE_BACKUP_INTERVAL_MS` (default **24 h**). The timer skips when a backup
  is already running, during maintenance, or while stopping; failures are logged, not
  fatal. After each automatic backup, `pruneAutomaticBackups` keeps the newest
  `ASTREE_BACKUP_RETENTION` (default **12**) automatic backups. Manual backups are
  not pruned by this step.
- **MCP**: `backups.create` supports **direct MCP writes and human approval** with
  `orgId` null and **instance revision checks** (schema 004); `backups.restore`
  remains **forbidden through MCP** (the route refuses the `mcp` channel).
- **Restore** (`backups:restore` scope):
  1. verifies the file's SHA-256 against the manifest and runs SQLite
     `integrity_check`;
  2. refuses a backup whose schema is **newer** than the application;
  3. creates a real **`pre_restore` backup and manifest in `backups/`** before the
     file swap;
  4. switches the instance to **maintenance mode** (all routes answer `503` except
     `/health`) and checks the candidate with `foreign_key_check`;
  5. **preserves the current `api_keys` table** across the restore, so restoring an
     old backup does not resurrect revoked keys; old sessions and transient
     approval workflows are not restored;
  6. re-opens the database and audits `backup.restore_completed` (+ event).
- **No application-level encryption** (SPEC §25, §31): encrypt the whole disk or
  storage volume and off-machine copies. See [BACKUPS.md](BACKUPS.md) for the
  LUKS2/key-management runbook, restore procedures and acceptance checklist.
  The dated local restore drill is in [VERIFICATION.md](VERIFICATION.md) §12.

## 4. Retention and erasure

- Default retention: **5 years after closure** for closed controller/processor
  records and closed breaches; editable per organisation (organisation profile).
- `GET /api/v1/orgs/{orgId}/retention/candidates` lists expired items
  (`retention:read`); `GET …/retention/erasures` lists erasure reports without the
  erased content, and `…/retention/erasures/{id}/export` exports the PDF report.
- **Purge is interface-only**: `POST /internal/ui/orgs/{orgId}/retention/purge`
  (browser guards, double confirmation `EFFACER` + `CONFIRMED`, organisation
  administrator). No public API route, no MCP operation; before the deadline nothing
  can be erased through any channel. Covered by E2E (`07-approvals-retention.spec.ts`).
- The audit keeps **what** (type and identifier), **when**, **who** — never the
  erased content: a purge also empties it in audit events, record versions and
  proposals (migration `007`). Backups made before the purge still hold it.
- Known review point: leap-day retention anniversaries follow the platform UTC
  anniversary behaviour (2028-02-29 + 1 year → 2029-03-01); flagged for stop-A
  review in [DECISIONS.md](DECISIONS.md), not presented as legal advice.

## 5. Tests

State verified 2026-12-22 by the main agent — re-run `npm run check` for the live state.

| Suite | Command | State |
| --- | --- | --- |
| Unit (GDPR rules, ENISA, DPIA, obligations, delays) | `npx vitest run tests/unit` | green |
| Integration (core, breaches, exports, MCP flow/exports/instance/elicitation audit, retention, backups, auth & members, accounts, absolute sessions, auth app, migrations, organisation transfer, dependency smoke) | `npx vitest run tests/integration` | green |
| Security (guards, isolation, keys, org roles) | `npx vitest run tests/security` | green |
| MCP (catalog, code-mode, sandbox, sanitize, stdio) | `npx vitest run tests/mcp` | green |
| Content (schemas, citations, corpus, FR/EN parity) | `npx vitest run tests/content` | green |
| **Full gate** | `npm run check` | **green — 283 tests in 33 files** |
| Brand contrast | `npm run check:contrast` | **green — 11 published pairs**, thresholds + exact DESIGN.md ratios; negative control rejected |
| Dependency smoke | `npm run smoke` | **green — 2 tests**: static route discovery + real XLSX export/readback |
| E2E (Playwright, `tests/e2e/`) | `npm run test:e2e` | **green — 15 tests**: first launch/onboarding, organisation & records, DPIA & obligations, breaches/notifications/alerts, keys & FR/EN, multi-org + UI alert import, human MCP approval, UI-only retention purge, members CRUD + account search/disable/re-enable |
| Typecheck / Lint / Build | `npm run typecheck` / `lint` / `build` | green |

Coverage highlights (SPEC §27): AIPD and obligation rules, ENISA scale, real 72 h
delays across daylight-saving changes, retention, injectable clock; every route with
`ETag`/`If-Match`, idempotency, problem+json, pagination, event stream; security
guards, organisation isolation, per-organisation roles and the cross-org escalation
regression; MCP catalog parity covering every dispatch branch, sandbox and
sanitization; content citations and FR/EN parity; surface parity with the declared
exceptions only (see [DECISIONS.md](DECISIONS.md)).

### PDF visual references

- Nine pure builders in `src/server/reports/templates.ts` cover fiches RT/ST,
  registres, violations, notification CNIL (always FR), alertes, obligations and
  PV d’effacement. HTTP and MCP both call `buildTemplatePdf`, which resolves the
  organisation name and injects the runtime clock; `generatedAt` is mandatory.
- `tests/fixtures/pdf-fixtures.ts` defines **17 deterministic fixtures** (FR/EN,
  CNIL always FR), captured as **67 PNG pages** plus SHA-256 manifest under
  `tests/reference/pdf/`. `tests/integration/pdf-visual.test.ts` compares bytes,
  rasters, extracted content and pagination, proves determinism and includes two
  negative controls. `tests/integration/mcp-exports.test.ts` proves HTTP/MCP
  byte parity for a fiche and a register.
- Rasterisation uses `pdfjs-dist@6.5.438` legacy + `@napi-rs/canvas@1.2.1`;
  comparison uses `pngjs@7.0.0` + `pixelmatch@8.0.0` at scale 1 (596×842),
  threshold `0.1`, anti-aliasing excluded, max diff ratio `0.001`.
- **Regenerate references only deliberately** after a reviewed template change:

  ```sh
  npm run capture:pdf
  npx vitest run tests/integration/pdf-visual.test.ts
  ```

  The test suite never updates references. See [DECISIONS.md](DECISIONS.md) for
  rejected renderers, licences, the content-box cover and Poppins glyph limits,
  and [VERIFICATION.md](VERIFICATION.md) §9 for dated evidence.

### UI screenshot references

- The complete post-rename **88-PNG** stop-A reference set and its portable
  manifest are versioned in `docs/screenshots/reference/`; the four README
  selections are byte-identical copies. It covers 18 screens in FR/EN at 1x/2x
  with ordered long-page tiles. Diagnostic campaigns stay gitignored in
  `tmp-captures/`.
- The manifest records Chromium **153.0.8010.12**, byte sizes, SHA-256 hashes and
  dimensions. Promotion followed independent 86/86 integrity validation and
  sampled FR/EN visual review, not manual inspection of every tile.
- `tests/integration/screenshot-references.test.ts` has **3 integrity tests** for
  the manifest, all 88 PNGs and README selections. These are not automated
  current-UI pixel comparisons. Regeneration requires a reviewed capture into a
  new temporary directory followed by a deliberate reference replacement; see
  `docs/screenshots/README.md` and [VERIFICATION.md](VERIFICATION.md) §16.

## 6. Demo dataset and developer scripts

- `scripts/demo-data.ts` — declarative, purely fictitious **demo-v2** dataset
  (SPEC §28): **two organisations** (Mairie de Valclair, a public body; Novarray
  Conseil, acting as both controller and processor), **four memberships across
  three unique users**, parties, records, a two-facet breach, a DPIA screening
  and keys. All people/data are fictitious and dated 2028; the demo clock is
  frozen at `2028-04-15T10:00:00Z`.
- **IDs are server-generated (UUIDv7), NOT deterministic**; the dataset's data and
  timestamps are deterministic and symbolic references (`key`, `*Ref`) are resolved
  to the generated ids by the seeder.
- `scripts/seed-demo.ts` seeds **through the real HTTP API stack** (`buildApp` +
  `app.inject`): guards, strict zod validation, domain rules, audit and idempotency
  all apply. It refuses to run against a database without a valid demo marker unless
  `--force` is passed.
- `scripts/reset-demo.ts` removes a demo database **only** when the
  **`demo-seed.json` marker** sits next to it; a database without a marker is treated
  as real and never removed implicitly. A held instance lock also blocks reset.
- Seed and reset were **live-tested**; the demo-v2 seed was also run successfully
  with Node 24 after adding memberships (evidence in [VERIFICATION.md](VERIFICATION.md)
  §15); `scripts/capture-screenshots.mjs` uses
  loopback-only Obscura CDP by default and an explicit Chromium fallback when
  rendering differs. Every newly generated manifest records `engine`,
  `engineVersion`, hashes and PNG dimensions so an Obscura update triggers a new
  matched check. The post-rename **86/86** reference campaign covers 18 screens
  and is versioned with a portable manifest in `docs/screenshots/reference/`;
  it records Chromium **153.0.8010.12**, hashes and dimensions. Promotion followed
  independent integrity validation and sampled FR/EN visual review (see
  [VERIFICATION.md](VERIFICATION.md) §16).
- Other scripts: `dev.ts` (`npm run dev` / `dev:demo`), `diagnose.mjs`
  (`npm run diagnose`), `generate-api-client.ts` (runs as `pretypecheck`),
  `prepare-e2e.mjs`, `copy-assets.mjs`, `healthcheck.mjs`, `mcp-stdio.sh`,
  `contrast.py` (`npm run check:contrast`) and `repo-preflight.sh` (fresh-clone CI gate).

## 7. Build and Docker

- `npm run build` = typecheck (with API client generation) + `vite build` (web) +
  esbuild bundle of `src/server/index.ts`, `src/mcp/server.ts`,
  `src/mcp/code-mode/sandbox-worker.ts` + `scripts/copy-assets.mjs` (migrations,
  `content/`, `public/`, licences into `dist/`).
- `npm start` serves `dist/server/index.js`; `npm run mcp` runs the stdio adapter.
- **Dockerfile**: multi-stage — `node:24-trixie-slim` (pinned by digest) builds and
  prunes; runtime is **distroless** `nodejs24-debian13:nonroot`, user `65532`, no
  shell, no package manager. Healthcheck: `scripts/healthcheck.mjs` (GET `/health`
  on loopback with the canonical Host header).
- **compose.yaml** (release): image `ghcr.io/msafla/astree_ms_consulting:${ASTREE_VERSION:-latest}`
  — the release asset pins version **and digest**; published on `127.0.0.1:4318`
  only; `read_only`, `cap_drop: [ALL]`, `no-new-privileges`, `pids_limit: 128`,
  `mem_limit: 512m`, tmpfs `/tmp`, named volume `astree-data` → `/data`.
- **compose.build.yaml**: builds from sources.
- **deploy/compose.public.build.yaml**: same override for the HTTPS deployment below,
  to use while no image is published.
- **deploy/compose.public.yaml**: LEGAT + Caddy (automatic TLS) for team mode with
  `deploy/astree.env` (see [AUTH.md](AUTH.md)).
- **Local image `astree_ms_consulting:ci-local` built and verified; no image
  published.** linux/amd64 OCI ID
  `sha256:7eb012029f2e2a7c78547fe7178380eab9d5528e058c2248bae6e095c368be77`.
  Trivy **0.76.2** (`vuln,secret`, HIGH/CRITICAL, `ignore-unfixed`) reports
  **0 fixable HIGH/CRITICAL and 0 secrets**; hardened-container checks passed and
  the CycloneDX 1.7 SBOM has **362 components**. Commands, results and the distinct
  fresh-copy/committed-clone evidence boundary are in
  [VERIFICATION.md](VERIFICATION.md) §17–18.

## 8. CI and releases

Workflow files exist in `.github/workflows/`. **No GitHub Actions run is claimed**:
nothing was pushed in this environment. The corresponding local build, test, Trivy,
gitleaks and container checks are recorded in [VERIFICATION.md](VERIFICATION.md).

- **On every push / PR** (`check.yml`, as configured): `npm ci`, brand contrast,
  `npm run check`, `npm run build`, dependency audit, Playwright E2E, a
  **fresh-clone `repo-preflight`** (install/check/build), **gitleaks** (full
  history), Docker build + **Trivy**, hardening assertions and MCP stdio handshake.
- **On tag `vX.Y.Z`** (`release.yml`, as configured): verifies the tag matches
  `package.json`, re-runs the gate, builds and scans the image, pushes the
  **multi-arch** image (`linux/amd64`, `linux/arm64`) to `ghcr.io/msafla/astree_ms_consulting`,
  signs it **keyless with cosign** (GitHub OIDC), attaches **SBOM** and **SLSA**
  provenance, and creates the GitHub release with notes from `CHANGELOG.md`, the
  digest-pinned `compose.yaml` and the cosign verification command.
- Actions are pinned to commit SHAs; Dependabot proposes updates
  (`.github/dependabot.yml`).
- **Stop point B (SPEC §30.4)**: a tag is created only after explicit human
  validation — present CHANGELOG, release notes, CI + Trivy results and the legal
  content version. Nothing is tagged or published otherwise. First public release:
  `1.0.0`; no release before the end of lot 5. **No tag or release exists at doc
  time.**
- **Repository state**: no remote, push, tag, release or GitHub Actions run is
  claimed. A local commit, when explicitly authorized, does not change that
  boundary. Fresh-**copy** preflight (without Git metadata) and a literal clone of
  committed HEAD are different evidence and are labelled separately in
  [VERIFICATION.md](VERIFICATION.md). The script passed `bash -n`, both workflows
  passed `actionlint`, and its clone mechanics passed against an existing Git
  fixture with no-op build steps (§14). Remote CI still requires the private
  repository and explicit push authorization.

## 9. Updating legal content

Content lives in `content/` and is versioned (`CONTENT_VERSION` in
`src/shared/limits.ts` ↔ `content/manifest.json`). Any update: edit content, run the
content tests, bump the version, ship through a release. The full format and the
counter-verification procedure are in [CONTENT.md](CONTENT.md). **Counter-verification
is still in progress** (CNIL AIPD lists `unverified`, other sources
`pending_human_review`); `content/verification-notes.json` is the explicit register
of counter-verification notes for every `unverified` / `pending_human_review`
element (SPEC §22.2) — no element may move to `verified` without the independent
double check (agent + person) recorded at release.

## 10. Dependencies

- **Exact versions** in `package.json`; `package-lock.json` committed; `npm ci`
  everywhere (SPEC §2.10) — **clean `npm ci` succeeded 2026-12-19** with the full
  `node:24-trixie` build image (Python/g++ required by `better-sqlite3`; the Slim
  image is not sufficient for a clean native install). Notable exact versions:
  **Vite 8.4.4**, **shadcn 4.24.1**.
- Node `>=24 <25`, npm `>=11`, Linux (`engines` / `os` in `package.json`).
- Security overrides are exact: **`glob@14.0.9`**, **`uuid@11.1.1`**, with locked
  **`minimatch@11.0.19`**. ExcelJS/Archiver/Fastify major versions are unchanged.
  `npm run smoke` runs **2 compatibility tests** for static route discovery and
  XLSX export/readback; re-run it whenever the overrides change.
- `npm run audit:deps` blocks on high-severity production advisories. Point-in-time
  result, **2026-12-19 after the overrides and clean install**: full `npm audit`
  and production audit both report **0 vulnerabilities**. This is not a permanent
  guarantee; continue to run audits and Dependabot.
- `gitleaks`: local `detect --no-git` **clean** (2026-12-19) after removing
  generated E2E databases and marking one deliberately fictive test fixture with
  `gitleaks:allow` (`tests/mcp/code-mode.test.ts`); gitleaks is also configured in
  CI on the full history. Never commit secrets; test and demo data are fictional.

## 11. Known limitations at doc time (2026-12-19)

1. **Legal content counter-verification in progress**: CNIL AIPD lists and CNIL
   retention referentials `unverified`; the other sources (EUR-Lex extracts,
   ENISA, WP248, CNIL notification form, CNIL register model)
   `pending_human_review`; each concern is recorded in
   `content/verification-notes.json` (see [CONTENT.md](CONTENT.md)).
2. Backups have **no application-level encryption** (automatic backups exist, §3).
   Follow [BACKUPS.md](BACKUPS.md) for whole-volume and off-machine encryption.
   The local restore drill passed (§12 of VERIFICATION.md); encrypted off-site
   restore remains an infrastructure acceptance test.
3. **No tag, release, remote CI or image publication is claimed**. Any explicitly
   authorized local Git commit is local only and does not satisfy stop point A/B.
4. Instance-account list/disable/enable/session revocation **is implemented**;
   password reset remains with LDAP/OIDC. Absolute session lifetime **is implemented**
   (migration 005, default 12 h; current schema v7) and covered by `tests/integration/auth-absolute.test.ts`.
5. Directory group/email role mapping and the other legacy variables in
   [AUTH.md](AUTH.md) §4.2 are **not implemented**; they are explicitly marked
   unsupported in `deploy/astree.env.example`, not active configuration.
6. **Accepted MCP instance limits:** the owner-aligned instance operations use
   existing organisation scopes and key modes. Direct mode or elicitation
   auto-acceptance can reach global writes through `organisations:write`, and MCP
   has no `Idempotency-Key` channel (see [DECISIONS.md](DECISIONS.md) and
   [MCP.md](MCP.md)).

This list is mirrored in [CHANGELOG.md](../CHANGELOG.md) under *Known limitations*
and must shrink release after release.
