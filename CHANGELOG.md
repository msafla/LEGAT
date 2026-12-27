# Changelog

All notable changes to LEGAT are documented in this file. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html) once `1.0.0` ships.

Per SPEC §30.4 (stop point B), every release is created only after explicit human
validation; per SPEC §30.1, there is **no release before the end of lot 5** and the
first public release will be `1.0.0`.

## [Unreleased]

### Changed — repository and source deployment (2026-12-27)

- The repository is `github.com/msafla/LEGAT`; links and metadata point to it. The
  package and image names are unchanged.
- `deploy/compose.public.build.yaml` serves a team over HTTPS from a local build,
  while no image is published.
- `deploy/astree.env`, which holds the real sign-in secrets, is now ignored by Git and
  Docker.

### Changed — full review before publication (2026-12-22)

**Upgrade note.** Migration `007_erasure_redaction` runs at first start (schema
**v7**). API keys that export, search, use the dashboard or call `ai.*` now also
need the read or write scope of the data involved: check existing keys.

Fixed:

- Retention purge now also empties the erased content held in audit events, record
  versions and proposals. The rows, dates and authors are kept.
- Exports, search, dashboard and AI drafts no longer return data the key or role
  cannot read.
- A field can be emptied: `null` clears it on `PATCH`. It previously kept its value.
- Times are entered and shown in the organisation timezone, including across clock
  changes. The 72-hour clock could start at the wrong time.
- List fields accept spaces and new lines while typing. Validating, closing or adding
  an event first saves pending edits, and leaving a page with unsaved edits warns.
- OIDC sign-in works with providers that add callback parameters (Keycloak, Google),
  recovers after an identity-provider outage without a restart, shows a readable
  error, and is bound to the browser that started it (login CSRF).
- AI proposals carry the target, the current values and the warnings of the
  resulting state, as SPEC §18.3 requires. They are rehearsed in a rolled-back
  transaction, so an invalid one is refused at once.
- Glossary links in the guidance pointed to two terms that did not exist.
- No screen scrolls sideways on a phone; the skip link no longer leaves the page.

Added:

- Screens to import an existing register (CSV/XLSX, CNIL template: accents, `;`,
  French dates, ignored columns listed) and an organisation, and to read the audit
  journal in plain words.
- Editors for transfers, retention periods, article 28.3 clauses and per-client
  counts, which replace raw JSON fields.
- `obligations.clearOverride` withdraws an override (**101 operations**).
- The dashboard leads with what is left to do; the approval screen compares before
  and after, field by field.

Evidence: `docs/VERIFICATION.md` §20.

### Changed — LEGAT display rename (2026-12-20)

- The owner selected **LEGAT** alone: **L**ocal-first **E**ngagements, **G**DPR,
  **A**ccountability & **T**racking. Current FR/EN UI, API, PDF, MCP, content
  JSON, documentation and test display copy was updated.
- The visible MCP server name is now **`legat`**, pinned by the stdio handshake
  test. Tool names, the `astree.*` sandbox namespace, proposal location
  `astree`, `AstreeError` and versioned schemas are unchanged. `ASTREE_*` variables,
  `X-Astree-*` headers, cookie/key/storage names, package/repository/image names,
  data paths, demo marker, published migrations and port 4318 are preserved.
- The constellation symbol is byte-identical. The local-Poppins vector wordmark
  now reads LEGAT on one line (300×128 viewBox); SVG labels and the favicon label
  were updated without changing favicon geometry or technical filenames.
- Content version is **`2026.12.20-brand.1`**. Offline source files, source-entry
  versions, legal citations and verification statuses were not changed; this is
  not legal counter-verification. `SPEC.md` remains unchanged pending separate
  owner confirmation.
- Regenerated **17 PDF fixtures / 67 pages** and the deliberate **86-PNG UI
  reference set**, including the four README selections. Contrast controls,
  PDF visual tests (**21/21**), UI integrity tests (**3/3**), `npm run check`
  (**252/252 tests in 29 files**), `npm run test:e2e` (**10/10**) and the
  production build are green. Evidence: `docs/VERIFICATION.md` §19.
- No package/bin/CLI alias was added under the display-only scope. The gitignored
  LinkedIn draft in `post/` was regenerated from the forge YAML sources: five
  updated FR 2x captures, 9 reviewed PNG slides at 1080×1350, a 9-page
  `legat-carrousel.pdf`, a 1280×640 social preview and FR **2 219** / EN **2 015**
  posts. Promoted files are byte-identical to the reviewed forge outputs and the
  old-name PDFs were removed. It remains a non-publishable draft. No commit,
  push, remote, tag, release or publication was made for this rename.

### Changed — ASTRÉE MS CONSULTING rename and local launch kit (2026-12-19)

- The owner selected **`astree_ms_consulting`**, displayed as **ASTRÉE MS
  CONSULTING** with **ASTRÉE MS** as the short header form. Package, repository,
  GHCR and user-visible product mentions were updated; preliminary name checks
  are not legal clearance and stop-A name/logo validation remains mandatory.
- Technical contracts remain unchanged: `ASTREE_*` variables, `X-Astree-*`
  headers, cookie/key/storage names, MCP values, `AstreeError`, versioned
  `astree.*` schemas, data directory and demo marker. Published migrations are
  byte-identical to their pre-rename versions.
- Content version is **`2026.12.19-brand.1`**. Offline legal sources,
  source-entry versions and verification statuses were not changed; this is not
  legal counter-verification.
- Regenerated the local-Poppins vector wordmark, **17 PDF fixtures / 67 pages**
  and the deliberate **86-PNG UI reference set** (18 screens, FR/EN, 1x/2x,
  long-page tiles). UI integrity is **86/86**, with sampled FR/EN visual review
  and 3/3 reference-integrity tests; not every tile was manually reviewed.
- Added a local forge-generated LinkedIn draft under gitignored/dockerignored
  `post/`: 9-page 1080×1350 PDF/PNG carousel, 1280×640 preview, FR/EN posts,
  first comments and 9 alt texts. It is **not publication authorization** and
  remains blocked by stop points A/B, remote CI and release approval.

### Verification status (2026-12-19, main agent)

- `npm run check` **green after the rename under Node 24.21.0**: typecheck +
  Biome + **252 tests in 29 files** (unit, integration, security, mcp, content).
- `npm run test:e2e` **green**: **10 Playwright tests**.
- `npm run build` **green**. OpenAPI catalog: **100 operations**. Schema **v6**
  (migrations `001`–`006`; next free migration `007`).
- `npm ci` **succeeded** (2026-12-19, clean install in the full `node:24-trixie`
  build image after the dependency overrides); Vite exactly **8.4.4**, shadcn
  exactly **4.24.1**.
- `npm audit` (2026-12-19, after exact `glob@14.0.9` / `uuid@11.1.1` overrides
  and a clean `npm ci`): **0 vulnerabilities** in both full and production audits.
  This is a point-in-time result, not a permanent guarantee.
- Local `gitleaks detect --no-git` **clean** (2026-12-19) after removing generated
  E2E databases and marking one deliberately fictive test fixture `gitleaks:allow`.
- Post-rename local Docker build and hardened-container checks **passed** on
  `astree_ms_consulting:ci-local` (linux/amd64). Trivy **0.76.2**
  (`vuln,secret`, HIGH/CRITICAL, `ignore-unfixed`) reports **0 fixable
  HIGH/CRITICAL and 0 secrets**; CycloneDX 1.7 SBOM has **362 components**.
  UI captures are **86/86** with validated manifests. The post-rename
  **fresh-copy preflight passed**: 606 packages, 252/29 tests, build, 10/10 E2E,
  zero-vulnerability audits and clean gitleaks (§18); it is not a Git clone or
  remote CI. Committed-HEAD clone evidence is labelled separately in
  [docs/VERIFICATION.md](docs/VERIFICATION.md). Nothing was pushed, tagged or
  published.

### Added — instance accounts, members UI and MCP instance operations

- **Accounts (“Socle sûr”, owner arbitration 2026-12-19):** paginated/searchable
  account list, disable/enable and session revocation through UI + API with
  dedicated `accounts:read`/`accounts:write`; Assistant IA/MCP is forbidden and
  password reset remains with LDAP/OIDC. Self-disable and last-enabled-instance-
  admin guards, atomic session revocation, revisions, events and same-transaction
  audit are covered by `tests/integration/accounts.test.ts` (4/4). No migration
  was required.
- **Members UI:** the organisation now has a Members tab for LDAP/OIDC subject
  provisioning, role changes with `If-Match` and confirmed removal, with
  loading/error/empty states and server-side role enforcement. The fictitious
  dataset is **demo-v2**, with four memberships across three unique users seeded
  through the real API; IDs remain server-generated.
- **MCP instance parity (“Aligner sur SPEC”, clarified “Scope + mode de clé”):**
  `instance.get` uses `organisations:read`; `instance.update` and
  `organisations.create` use `organisations:write` and the key's direct/approval
  mode. No `instance:*` scope was added and HTTP guards are unchanged. Instance
  proposals use `orgId: null` and revision rechecks; the stale instance
  revision/ETag return bug was fixed. `tests/integration/mcp-instance.test.ts`
  passes 4/4.
- **Accepted MCP limits:** `organisations:write` now has global effect for an
  Assistant IA key, including direct mode and elicitation auto-acceptance; the UI
  warns about it. MCP has no `Idempotency-Key` channel. Account scopes are hidden
  for Assistant IA in the key UI and remain forbidden server-side.
- **Verification:** full gate **252 tests/29 files + 10/10 E2E**, production build
  green; new `tests/e2e/08-members-accounts.spec.ts` passes 2/2. Evidence:
  [docs/VERIFICATION.md](docs/VERIFICATION.md) §15.

### Added — repository hygiene and versioned UI references

- Added the reproducible brand-contrast gate (`npm run check:contrast`), covering
  all 11 published token pairs and rejecting drift from the ratios in `DESIGN.md`.
- Fixed instance-data ignores with root-anchored `/data/*` and a real
  `data/.gitkeep`; added `scripts/repo-preflight.sh` and its CI job. Workflow
  syntax and clone mechanics were checked locally. **No GitHub Actions run is
  claimed**; fresh-copy and committed-HEAD clone evidence are labelled separately.
- Versioned the complete post-rename **86-PNG UI reference set** and a portable
  manifest under `docs/screenshots/reference/`; diagnostic captures remain
  gitignored. The manifest records Chromium 153.0.8010.12, PNG dimensions and
  hashes. Three integrity tests protect the references and README selections
  without claiming an automated current-UI pixel comparison. Evidence:
  [docs/VERIFICATION.md](docs/VERIFICATION.md) §16.

### Added — deterministic PDF rendering and visual references

- Nine pure FR/EN report template builders (CNIL dossier always French) shared by
  HTTP and MCP through one entry point that resolves the organisation name and
  injects the runtime clock; the renderer has no wall-clock fallback.
- **17 deterministic fixtures / 67 reference PNGs** with SHA-256 manifest under
  `tests/reference/pdf/`; 21 visual/content/pagination/determinism tests and two
  negative controls. HTTP/MCP fiche and register PDFs are tested byte-identical.
- Rendering uses `takumi-pdf@0.15.0`; raster comparison uses `pdfjs-dist@6.5.438`,
  `@napi-rs/canvas@1.2.1`, `pngjs@7.0.0` and `pixelmatch@8.0.0`. References are
  regenerated only by the explicit `npm run capture:pdf` command. Toolchain,
  licences, cover and glyph limits are recorded in [docs/DECISIONS.md](docs/DECISIONS.md).

### Added — dependency hardening

- Remediated all seven moderate npm advisories with exact `glob@14.0.9` and
  `uuid@11.1.1` overrides (locked `minimatch@11.0.19`), without forcing major
  replacements of ExcelJS, Archiver or Fastify. Full and production audits now
  report **0 vulnerabilities** after a clean `npm ci`.
- Added `tests/integration/dependency-smoke.test.ts` and restored the referenced
  `npm run smoke` target: **2 tests** cover static route discovery and real XLSX
  export/readback. Compatibility and licences are recorded in
  [docs/DECISIONS.md](docs/DECISIONS.md).

### Added — MCP client audit trace (schema 006)

- Added internal `proposals.client_name` persistence with deterministic backfill
  from the original proposal audit; the public `ProposalDto` and approval guards
  are unchanged. Elicitation, fallback and business-mutation audits now preserve
  the declared client, while human ASTRÉE MS approvals retain the human UI actor.
- Added three end-to-end audit tests and a migration backfill test. Auto-acceptance
  remains the accepted SPEC §18.4 risk: it is not detected, is indistinguishable
  from a human answer, and the client label remains self-declared. Owner selected
  the trace-only remediation on 2026-12-19; evidence is in
  [docs/VERIFICATION.md](docs/VERIFICATION.md) §13.

### Added — backup protection runbook and restore drill

- Added [docs/BACKUPS.md](docs/BACKUPS.md): whole-volume LUKS2 encryption, key
  management, encrypted off-machine copies, routine backup and two restore
  procedures. Application-level encryption remains out of scope (SPEC §31).
- Completed a dated real-HTTP restore drill with manifest/hash verification,
  post-backup change rollback, revoked-key preservation, `pre_restore` creation,
  audit verification and read-only SQLite integrity/foreign-key checks. Evidence:
  [docs/VERIFICATION.md](docs/VERIFICATION.md) §12. Encrypted off-site restore
  remains an infrastructure acceptance test.

### Added — core platform (lot 0)

- Fastify 5 + SQLite (better-sqlite3, STRICT tables) backend on **port 4318**,
  loopback by default; React 19 + Vite + Tailwind v4 web client; strict zod
  validation everywhere (unknown fields rejected).
- Organisations with **single / multiple exercise mode** chosen at first launch;
  strict per-organisation data partitioning; five roles (reader, writer, validator,
  org_admin, instance_admin) enforced server-side.
- **API keys**: integration or Assistant IA type, granular `domain:action` scopes
  restricted per organisation, shown once (SHA-256 fingerprint stored), expiry
  default and maximum 1 year, immediate revocation, no escalation, per-write-scope
  **direct / with-approval** mode and approval location (`assistant_or_astree` /
  `astree_only`, selectable in the key creation UI).
- **Append-only audit journal** (before/after snapshots capped at 64 KiB, actor,
  channel, key, MCP client, written in the same transaction) and an **event stream**
  (`GET /api/v1/events?since=…`); no webhooks.
- **AI proposals** with human approval: TTL 7 days, max 20 pending per key, revision
  check, approval in the assistant (MCP elicitation) or in ASTRÉE MS with automatic
  fallback; **lists isolated per Assistant IA key**; instance-level proposals
  supported (`proposals.org_id` nullable, schema 004).
- **OpenAPI 3.1** generated from the zod schemas (`GET /api/v1/openapi.json`,
  100 operations); `/api/v1` versioning with deprecation headers on the unversioned
  alias; problem+json errors (RFC 9457) in FR/EN; `ETag`/`If-Match` (428/412);
  `Idempotency-Key`; cursor pagination; rate limiting (120 req/min, configurable via
  `ASTREE_RATE_LIMIT_*`).
- **Guidance object** (missing fields, warnings with blocking flag, next question,
  terms) served by every write and `GET …/guidance` — shared by UI, API and MCP.
- **MCP stdio server** with Code Mode (`search_api` + `execute` in a QuickJS/Wasm
  sandbox without network, filesystem or real clock) and nine guided prompts;
  `organisations.update`, `instance.get`, `instance.update` and
  `organisations.create` are dispatched through MCP with their declared scopes;
  `backups.create` is available through MCP (direct or human approval, instance
  revision checks); catalog parity test covering every MCP dispatch branch.
- **Bilingual FR/EN** interface, API messages and exports; brand charter
  (`DESIGN.md`), local Poppins fonts, star-constellation symbol.
- **Definitions** glossary module (FR/EN) with sourced legal citations.

### Added — team auth and memberships

- **LDAP sign-in** (ldapts): RFC 4516-style URL, RFC 4515 filter escaping,
  bind-as-DN password verification, no user enumeration (`401 invalid_credentials`
  uniformly), login rate limit 10/min/IP.
- **OIDC sign-in** (openid-client v6): PKCE S256 + state + nonce, single-use
  10-minute hashed transactions, endpoints outside `/api` (`/auth/oidc/start`,
  `/auth/oidc/callback`) so no guard is weakened.
- **Sessions**: opaque 256-bit tokens in the `astree_session` cookie (HttpOnly,
  SameSite=Lax, Secure on HTTPS), SHA-256 hash only at rest, sliding idle expiry
  (`ASTREE_SESSION_IDLE_MS`, default 8 h) capped by an absolute lifetime
  (`ASTREE_SESSION_ABSOLUTE_MS`, default 12 h), touch throttled to 1/min. The
  cookie is re-issued on idle slides with Max-Age bounded by the remaining
  effective lifetime; migration 005 backfills existing sessions.
- **Members routes + UI** (`GET/POST/PATCH/DELETE /api/v1/orgs/{orgId}/members`
  and the organisation **Members** tab) with per-organisation authorisation:
  identity rebuilt from memberships on every request, per-org
  `orgRoles`/`orgScopes` maps, cross-org escalation regression test, last-org-admin
  lockout guard (`422 last_org_admin`), role revision and confirmed removal.
- **Instance admins** designated by the `ASTREE_INSTANCE_ADMINS` subject allowlist;
  no implicit bootstrap.
- Schema migrations `003_auth.sql` (session/OIDC tables),
  `004_instance_proposals.sql` (nullable `proposals.org_id`) and
  `005_session_absolute_expiry.sql` (absolute session expiry + deterministic backfill).

### Added — GDPR module (lots 1–5)

- **Mon organisation** profile (DPO, EU representative, roles, retention settings)
  and shared **parties** reference book (contracts, alert delays).
- **Controller register (art. 30.1)**: 11-step records, drafts, validation with
  art. 30 required fields, versioned revisions, review dates, closure, « Validated
  via AI » badge with audited human review, pedagogical warnings.
- **Processor register (art. 30.2)**: records per client and processing category,
  art. 28.3 contract clauses, sub-processors, contractual alert delay.
- **DPIA screening indicator (art. 35)**: CNIL mandatory list → art. 35.3 →
  exemption list → nine WP248 criteria, with displayed trace; ASTRÉE MS does not carry
  out DPIAs; art. 36 prior-consultation reminder on high residual risk.
- **Obligations diagnosis**: DPO (art. 37.1 + 37.7 declaration), EU representative
  (art. 27), registers, DPIA, prior consultation, contracts (art. 28.3), joint
  controllers (art. 26), information (art. 13–14), rights (art. 12–22), transfers
  (art. 44–49), breaches — computed with reasoning, audited « Not applicable »
  overrides.
- **Breach register (art. 33–34)**: two facets (controller/processor), real 72 h
  countdown robust to daylight-saving changes, client contractual countdowns,
  **ENISA severity method** (`SE = DPC × EI + CB`) with flags and justified
  correction, notification/communication decisions with mandatory justifications,
  timestamped chronology, closure and audited reopening.
- **CNIL notification preparation** (always in French): art. 33.3 base + CNIL form
  fields, pre-filling, « ready to notify » gauge, copy-per-block, PDF dossier,
  chained complementary notifications, sent-record registration. **Nothing is
  sent.**
- **Processor alert packages**: one per client with that client's data only, PDF in
  the client's language + JSON `astree.processor-alert/v1`; **import on the
  controller side** creates a pre-filled breach whose 72 h start at reception —
  wired in the breaches UI (`ImportAlertPanel`) and covered by E2E.
- **Exports**: records PDF/CSV/XLSX (CNIL register model), single-record and
  single-breach PDF, organisation full JSON, obligations report PDF, erasure report
  PDF; PDFs carry the SHA-256 fingerprint of source data, the content version and
  « ne constitue pas un conseil juridique ».
- **Imports**: CNIL spreadsheet (CSV/XLSX) preview + error report, lands as drafts;
  processor-alert JSON; **complete organisation JSON** (preview/apply, migration
  between instances); AI copy-paste JSON (strict, saved as draft, never validated).
- **Retention**: 5-year default after closure (editable per organisation), candidates
  list, erasure reports list + PDF, **interface-only purge** with double
  confirmation, content-free audit trace. Purge and organisation deletion are
  excluded from API and MCP (internal UI routes; public routes return 404).
- **Backups**: manual create/list/restore with SHA-256 manifest, integrity and schema
  checks, maintenance mode during restore, API keys preserved, pre-restore copy;
  creation via synchronous SQLite `serialize()` (no temp sidecars); restore forbidden
  through MCP. **Automatic backups** at startup then every
  `ASTREE_BACKUP_INTERVAL_MS` (default 24 h), pruned to `ASTREE_BACKUP_RETENTION`
  (default 12).
- **Copy-paste AI mode**: « Préparer pour mon IA » / « Coller la réponse de mon IA ».
- **Injectable clock in the browser**: `X-Astree-Server-Time` and
  `X-Astree-Clock-Frozen` keep normal countdowns ticking while demo countdowns
  stay at the frozen 2028 instant; regression-tested for both clock modes.

### Added — developer experience and demo

- Developer scripts: `dev.ts` (`npm run dev` / `dev:demo`), `diagnose.mjs`,
  `generate-api-client.ts` (pretypecheck), `prepare-e2e.mjs`,
  `capture-screenshots.mjs` (Obscura CDP by default, explicit Chromium fallback
  for rendering differences; 86/86 post-rename reference PNGs with SHA-256 manifest;
  `engineVersion` recorded to tripwire future matched rendering checks).
- **Demo dataset** (`scripts/demo-data.ts`, `seed-demo.ts`, `reset-demo.ts`):
  **demo-v2**, two fictitious organisations and four memberships across three
  unique users, seeded through the real HTTP API stack; clock frozen at
  `2028-04-15T10:00:00Z`; **IDs server-generated (not deterministic)**, data and
  timestamps deterministic; `demo-seed.json` marker protects reset. Seed/reset
  live-tested by their author; demo-v2 seed verified with Node 24 (§15).
- **E2E suite** (`tests/e2e/`, **10 Playwright tests**): onboarding, organisation &
  records, DPIA & obligations, breaches/notifications/alerts, keys & FR/EN,
  multi-org + UI alert import, human MCP approval, UI-only retention purge,
  members CRUD and account search/disable/re-enable.
- **MCP test suite** (`tests/mcp/`): catalog, code-mode, sandbox, sanitize, stdio.

### Security

- HTTP guards (Host allow-list, Origin allow-list, `X-Astree-Request: 1`,
  cross-site refusal, content-type enforcement); security headers (CSP,
  `X-Frame-Options: DENY`, `nosniff`, `no-referrer`, `Permissions-Policy`, HSTS on
  HTTPS, `no-store` on API routes).
- Startup refusal of a non-loopback public URL without HTTPS or without
  authentication.
- Hardened distroless Docker image configuration (non-root UID 65532, read-only
  rootfs, all capabilities dropped, `no-new-privileges`, pids/memory limits); CI
  workflows configured with Trivy, gitleaks and hardening assertions; **local
  build/scan/container checks passed** (see [docs/VERIFICATION.md](docs/VERIFICATION.md));
  release workflow configured for cosign (keyless), SBOM + SLSA provenance.
- Security test suites: guards, organisation isolation, per-organisation roles and
  cross-org escalation regression, key expiry and revocation, single display, no
  escalation, Assistant IA forbidden scopes, account self/last-admin and MCP
  refusal, instance-proposal revision checks, API/MCP-impossible purge and
  organisation deletion.

### Known limitations (current, honest — 2026-12-19)

- **Legal content counter-verification in progress**: CNIL AIPD lists and CNIL
  retention referentials **`unverified`**; the other sources (EUR-Lex extracts,
  ENISA, WP248, CNIL notification form, CNIL register model)
  **`pending_human_review`**; each concern is recorded in
  `content/verification-notes.json` (see [docs/CONTENT.md](docs/CONTENT.md)).
- Backups have **no application-level encryption** (automatic backups exist).
  Follow [docs/BACKUPS.md](docs/BACKUPS.md); the local restore drill passed and
  encrypted off-site restore remains an infrastructure acceptance test.
- **No tag, release, remote CI or image publication is claimed**. Any explicitly
  authorized local Git commit is local only and does not satisfy stop points A/B.
- Instance-account list/disable/enable/session revocation is implemented;
  **password reset remains with the LDAP/OIDC directory** and is not an ASTRÉE MS
  operation. Absolute session lifetime is implemented (migration 005; current
  schema v6).
- Directory group/email role mapping and the other legacy variables in
  [docs/AUTH.md](docs/AUTH.md) §4.2 are **not implemented**; they are explicitly
  marked unsupported in `deploy/astree.env.example`, not active configuration.
- **Accepted MCP instance limits:** the owner-aligned `instance.get`,
  `instance.update` and `organisations.create` operations use existing
  organisation scopes and key modes. Direct mode or elicitation auto-acceptance
  can reach global writes through `organisations:write`; MCP has no
  `Idempotency-Key` channel (see [docs/DECISIONS.md](docs/DECISIONS.md) and
  [docs/MCP.md](docs/MCP.md)).

## [0.1.0] — pre-release (not tagged)

Initial development version corresponding to the [Unreleased] section above.
`0.1.0` exists only as the `package.json` version; no tag or release has been
created.
