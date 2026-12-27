# AGENTS.md — LEGAT repository guide for coding agents

LEGAT is a local-first GDPR records tool: Fastify 5 + SQLite backend, React 19 web
client, MCP stdio server. The specification is [SPEC.md](SPEC.md); implementation
choices are logged in [docs/DECISIONS.md](docs/DECISIONS.md). **Read both before
changing anything.** In case of conflict, SPEC.md wins; record minor choices in
`docs/DECISIONS.md` (SPEC §30.5).

## Non-negotiable rules (SPEC §2)

1. **Local-first.** No telemetry, no outbound network call at runtime except
   configured LDAP/OIDC. Fonts and assets embedded. No webhooks, ever.
2. **API-first.** Every feature is an `/api/v1` operation first; UI, MCP and exports
   are clients. Exceptions only as declared in the catalog and
   [docs/DECISIONS.md](docs/DECISIONS.md).
3. **Three equivalent surfaces** (UI, API, MCP). Parity is enforced by the operation
   catalog (`src/server/openapi/catalog.ts`, 101 operations) and tested; any new
   operation must declare its `ui` / `api` / `mcp` / `parity` flags honestly. The
   catalog parity test covers every MCP dispatch branch.
4. **Strict validation.** Every input (body, query, MCP args, imports, pasted JSON)
   goes through a strict zod schema; unknown fields are rejected.
5. **Everything is audited.** Each business mutation writes an audit event
   (before/after, actor, channel, API key, MCP client) in the same transaction.
   Actor and source come from the server context, never from the request body.
6. **Four-layer guidance** on every field; no mode hides the technique.
7. **The tool warns, it does not block** legal choices; only art. 30 required fields
   and security rules block.
8. **Transparent calculations**: delays, scores, conclusions show inputs, rule,
   formula and source.
9. **One migration per schema change**; never edit a published migration.
10. **Exact dependency versions**, fictional test/demo data, no secrets in the repo.
11. User-visible strings in **French and English**; code, identifiers, comments in
    **English**.

## Repository map

| Path | Content |
| --- | --- |
| `src/shared/` | Zod schemas, DTOs, scopes (`gdpr.ts` → `ApiScopeSchema`), limits (`limits.ts`) |
| `src/server/core/` | Organisations, API keys, authz, audit, activity/events, proposals, backups, retention, dashboard, content, accounts, members |
| `src/server/auth/` | Team sign-in: providers (LDAP/OIDC), sessions, service, cookies + `INTEGRATION.md` notes |
| `src/server/modules/gdpr/` | GDPR domain: records, breaches, DPIA, obligations, notifications, alerts, parties, rules |
| `src/server/routes/` | Thin routes: validate, delegate to domain (incl. `auth.ts`, `accounts.ts`, `members.ts`, `organisation-transfer.ts`) |
| `src/server/db/migrations/` | `NNN_name.sql` — `001_initial`, `002_mcp_payload`, `003_auth`, `004_instance_proposals`, `005_session_absolute_expiry`, `006_proposal_client_name`, `007_erasure_redaction` (schema v7) |
| `src/server/reports/` | Pure PDF templates + deterministic renderer (`takumi-pdf`) + shared HTTP/MCP builder |
| `src/server/openapi/` | Operation catalog + OpenAPI document generation |
| `src/server/http/` | Guards (Host/Origin/CSRF), security headers, errors (problem+json), versioning |
| `src/mcp/` | MCP stdio server, backend client, catalog, Code Mode (QuickJS sandbox), rate limit, sanitize |
| `src/web/` | React interface; single API client `src/web/lib/api.ts`; i18n `src/web/lib/i18n/{fr,en}.ts` |
| `content/` | Versioned legal and didactic content + offline sources (see [docs/CONTENT.md](docs/CONTENT.md)) |
| `tests/` | `unit`, `integration`, `security`, `mcp`, `content`, `e2e` (Playwright), `reference/pdf/` (17 fixtures / 67 PNG + manifest) |
| `scripts/` | `dev.ts`, `demo-data.ts`, `seed-demo.ts`, `reset-demo.ts`, `diagnose.mjs`, `capture-screenshots.mjs`, `capture-pdf.ts`, `generate-api-client.ts`, `prepare-e2e.mjs`, `copy-assets.mjs`, `healthcheck.mjs`, `mcp-stdio.sh` |
| `deploy/` | `legat.env.example`, `compose.public.yaml` (Caddy + auth) |
| `docs/brand/` | Logo/symbol SVG, favicon, brand README |
| `docs/BACKUPS.md` | Disk/volume encryption, key management, backup and restore runbook |
| `docs/VERIFICATION.md` | Dated local verification evidence; `docs/screenshots/` contains README selections and the complete 88-PNG reference set |

## Commands

State verified 2026-12-22 on Node 24.21.0 (re-run before relying on them):

| Command | State | Meaning |
| --- | --- | --- |
| `npm ci` | works | Install exact dependencies; post-rename Docker and fresh-copy runs each installed **606 packages** with 0 vulnerabilities |
| `npm run typecheck` | **green** | `tsc` on node and web configs (pretypecheck regenerates the API client) |
| `npm run lint` | **green** | Biome lint |
| `npm run check` | **green** | typecheck + lint + vitest — **283 tests in 33 files** (unit, integration, security, mcp, content) |
| `npm run check:contrast` | **green** | 11 published brand-token pairs; thresholds + exact DESIGN.md ratios, with a negative control |
| `npm run smoke` | **green** | **2 dependency tests**: static route discovery through glob + real XLSX write/read through archiver/uuid |
| `npm run test:e2e` | **green** | **15 Playwright tests** in `tests/e2e/` (pretest:e2e builds first), including members CRUD and account administration |
| `npm run build` | **green** | typecheck + Vite web build + esbuild API/MCP bundle + asset copy |
| `npm start` | works | Serves `dist/server/index.js` on port **4318**; automatic backup at startup then every `LEGAT_BACKUP_INTERVAL_MS` |
| `npm run mcp` | works after build | MCP stdio server (`dist/mcp/server.js`) |
| `npm run dev` / `dev:demo` | works | `scripts/dev.ts` (demo variant freezes the clock) |
| `npm run seed:demo` / `demo:reset` | works, live-tested | Seed/reset/reseed the demo dataset; reset is protected by the `demo-seed.json` marker |
| `npm run diagnose` | works | `scripts/diagnose.mjs` environment/data diagnosis |
| `npm run capture` | **green 2026-12-22** | LEGAT campaign **88/88 Chromium 153.0.8010.12** in `tmp-captures/20261222-legat/`, 19 screens × FR/EN × 1x/2x with long-page tiles; hashes/dimensions validated and French 1x set reviewed on contact sheets (EN not reviewed). The **88 PNG** reference set and portable manifest are versioned in `docs/screenshots/reference/`; explicit Chromium fallback after the matched Obscura rendering check |
| `npm run capture:pdf` | **green 2026-12-20** | Deliberate regeneration of 17 PDF fixtures / 67 reference PNGs + manifest; 21/21 visual tests green; visual tests never update references |
| `npm run audit:deps` | **green** | `npm audit --omit=dev --audit-level=high` (2026-12-19 after exact glob/uuid overrides: **0 vulnerabilities**, full audit also 0) |

Definition of done (SPEC §27): `npm run check` **and** `npm run test:e2e` green.
Brand/token changes also require `npm run check:contrast`. Both required gates are
green on 2026-12-22, with Docker, Trivy, gitleaks and a fresh copy.
All results are recorded in [docs/VERIFICATION.md](docs/VERIFICATION.md); no image,
tag or release has been published. The fresh-clone `repo-preflight` job is
configured and statically validated, but its LEGAT CI run remains pending.

## Runtime facts

- Port **4318**, loopback `127.0.0.1` by default; `LEGAT_LISTEN_HOST=0.0.0.0` inside
  Docker. CENTURION uses 4317; both tools must coexist on one machine.
- All environment variables are prefixed **`LEGAT_`**. The implemented list lives in
  `src/server/config.ts`; the definitive documentation is
  [docs/AUTH.md](docs/AUTH.md) and [docs/MAINTENANCE.md](docs/MAINTENANCE.md).
- Data directory: SQLite base `legat.sqlite`, `backups/`, instance lock
  `<dataDir>.lock` (sibling of the data dir — keep it writable).
- Schema version **7** (`CURRENT_SCHEMA_VERSION` in `src/server/db/migrate.ts`; next free migration **008**). Sessions have sliding idle expiry capped by `LEGAT_SESSION_ABSOLUTE_MS` (default 12 h, migration 005). Proposals preserve the self-declared MCP client label internally for audit (migration 006). Account administration needed no migration.
- Demo mode: `LEGAT_DEMO=1` freezes the clock at `2028-04-15T10:00:00Z`
  (`DEMO_CLOCK` in `src/shared/limits.ts`). Dataset **demo-v2** includes four
  memberships across three fictitious users. Demo **IDs are server-generated, not
  deterministic**; data/timestamps are deterministic; `demo-seed.json` protects reset.
- Content version: **`2026.12.20-brand.1`** (`CONTENT_VERSION` in
  `src/shared/limits.ts`, mirrored in `content/manifest.json`). The LEGAT display
  rename did not change source-entry versions, legal citations in offline sources
  or verification statuses.
  Any content change bumps both version locations and goes through a release.

## Recipes

### Add an API operation (mind the parity)

1. Define/extend the strict zod schema in `src/shared/`.
2. Add the domain logic in `src/server/core/` or `src/server/modules/gdpr/`, with the
   audit event written in the same transaction (`withOrgMutation` / `withInstanceMutation`).
3. Add the thin route in `src/server/routes/`.
4. Register the operation in `src/server/openapi/catalog.ts` with its scope and
   `ui`/`api`/`mcp`/`parity` flags. Parity exceptions must be declared in
   [docs/DECISIONS.md](docs/DECISIONS.md) — the parity test fails on any undeclared
   difference, and the catalog parity test covers every MCP dispatch branch.
5. If MCP-exposed, it automatically appears in the MCP catalog (`/api/mcp/catalog`)
   filtered by the key's scopes.
6. Add integration/security tests.

### Add a migration

1. Create `src/server/db/migrations/NNN_description.sql` (next free number; currently
   `008`).
2. Never modify an existing migration. Bump `CURRENT_SCHEMA_VERSION` in
   `src/server/db/migrate.ts` and register the migration in `MIGRATIONS`.
3. Every business table carries `org_id`, `revision`, `created_at`, `updated_at`;
   IDs are UUIDv7 text; timestamps ISO 8601 UTC; tables are SQLite `STRICT`.

### Add a regulatory module (DORA, CRA, NIS2 — SPEC §26)

1. New folder `src/server/modules/<module>/` with its schemas in `src/shared/`.
2. Routes under `/api/v1/orgs/{orgId}/<module>/…`; new scopes in `ApiScopeSchema`
   (`src/shared/gdpr.ts`) following the `domain:action` pattern.
3. Versioned legal content in `content/` with sources and verification status.
4. Obligation rules in the module; the breach object stays in the core and the module
   adds its own facet.
5. Do not modify the core (organisations, keys, audit, proposals, backups, MCP).

### Add or update legal content

Follow [docs/CONTENT.md](docs/CONTENT.md): every element carries id, language,
source URL, consultation date, version, verbatim citation where applicable, and a
`verificationStatus`. Offline copy in `content/sources/`. Run the content tests
(`tests/content/`). Human counter-verification happens at stop point A.

### Work on the MCP server

- The adapter (`src/mcp/`) talks to the backend **only over loopback HTTP**
  (`LEGAT_MCP_BACKEND_URL` must be loopback) with an Assistant IA key
  (`LEGAT_MCP_API_KEY`). The key's scopes **are** the MCP permissions.
- Owner-arbitrated 2026-12-19: `instance.get` uses `organisations:read`;
  `instance.update` / `organisations.create` use `organisations:write` and the
  key's direct/approval mode. Do not invent `instance:*` scopes or change HTTP
  guards. Global direct/auto-accepted writes and the missing MCP
  `Idempotency-Key` channel are accepted, documented limits.
- `accounts:*` is forbidden for Assistant IA/MCP; account administration is
  UI/API only. Do not weaken the server guard when adjusting the key UI.
- Code Mode sandbox: no network, filesystem, `require`, `process`, timers or real
  clock; quotas in `src/mcp/code-mode/sandbox.ts` (`DEFAULT_LIMITS`).
- Never weaken a guard to make a test pass (SPEC §25).

### Work on team auth

- Read `src/server/auth/INTEGRATION.md` first: API shapes, the per-organisation
  authorisation model (`orgRoles`/`orgScopes` maps), and the recorded decisions
  (last-org-admin guard, body-parsing contract, LDAP URL format, OIDC endpoints
  outside `/api`).
- Integration tests inject fictive providers through `AppDeps.authService`; the real
  app is built through `buildApp({ config, runtime, authService })`.
- The organisation **Members** UI and instance **Accounts** UI are implemented.
  Accounts use dedicated `accounts:read`/`accounts:write`, with
  `409 cannot_disable_self`, `422 last_instance_admin`, atomic session revocation
  and same-transaction audit. Password reset remains with LDAP/OIDC; do not add it
  without a new owner arbitration.

## Git and publication in this environment

- Remote: **`https://github.com/msafla/LEGAT`** (`origin`), **public** since
  2026-12-27. Anything pushed is visible to everyone at once. **No push, tag or
  release is authorized by default**; each needs an explicit request. For any Git work, use **`git.exe`** (Git for
  Windows, `/mnt/c/Program Files/Git/cmd/git.exe`), which carries the GitHub
  authentication via Git Credential Manager; the WSL `git` and `gh` are not
  authenticated here. Never extract credentials from Git Credential Manager.
- Branches + Conventional Commits; merge to `main` only after green CI.
- SemVer. **No release before the end of lot 5**; first public release is `1.0.0`.

## Stop points (SPEC §30.4) — mandatory human validation

| Point | When | What to present |
| --- | --- | --- |
| **A. Going public** | Before making the repo public | Lot balance, green CI, clean gitleaks, name check, logo, screenshots, legal-content counter-verification checklist with the status of each control |
| **B. Each release** | Before tagging `vX.Y.Z` | CHANGELOG, release notes, CI + Trivy results, legal content version |

Nothing is made public, tagged or pushed to GHCR without explicit validation at
these points. Major ambiguities (legal meaning, security weakening, SPEC
contradiction) mean **stop and ask** (SPEC §30.5).
