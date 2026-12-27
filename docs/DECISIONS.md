# Decisions

This log records choices made while implementing `SPEC.md`. Minor choices follow §30.5. Major legal or parity interpretations are explicitly marked for owner review rather than presented as already validated.

## Repository location — owner decision 2026-12-27

- The owner created **`github.com/msafla/LEGAT`** as the repository. It replaces the planned `msafla/astree_ms_consulting` in links, metadata and documentation. The package name, the image `ghcr.io/msafla/astree_ms_consulting`, `ASTREE_*` variables and data paths are unchanged.
- `SPEC.md` §30 still names the planned repository, pending separate owner confirmation.

## Product rename — owner decision 2026-12-19

- The owner explicitly chose **`astree_ms_consulting`** as the product, package and repository identifier. Display name: **ASTRÉE MS CONSULTING**; short running/header form: **ASTRÉE MS**. Planned repository: `msafla/astree_ms_consulting`; planned image: `ghcr.io/msafla/astree_ms_consulting`.
- Preliminary checks are not legal clearance. `astree` already exists on npm and as the Astrée static analyzer; `astree_consulting` conflicts directly with a French RGPD consulting firm. The final MS variant returned npm E404 and no exact conflict in the preliminary web/INPI-oriented searches, but the residual risk from the Astrée root, domains and a full trademark review remain mandatory stop-A items.
- The constellation symbol is retained. The vector wordmark was regenerated from local Poppins glyphs on two lines; no SVG depends on an external font. The short header form prevents navigation crowding.
- **Compatibility boundary:** technical identifiers remain unchanged: `ASTREE_*` environment variables, `X-Astree-*` headers, `astree_session`, `astree_k1_`, `astree.orgId` / `astree.lang`, MCP `astree` location/server values, `AstreeError`, versioned `astree.*` schemas, the existing data directory and demo marker. Published migrations are untouched. Changing these would be a separate breaking-contract decision.
- Product mentions in content JSON changed without altering legal meaning or verification statuses. Content version is **`2026.12.19-brand.1`**; offline legal sources and source-entry versions are unchanged. This is a brand revision, not legal counter-verification.
- The LinkedIn carousel/post kit is generated locally from the separate forge YAML sources into gitignored/dockerignored `post/`; generated HTML is not hand-edited. It remains a **pre-release draft**, not stop-A/B approval or publication authorization. MCP copy says direct write **or** human approval per scope and retains the auto-acceptance/no-idempotency-channel limits.

## Product display rename — owner decision 2026-12-20

- The owner selected **LEGAT** alone, with the README acronym **L**ocal-first **E**ngagements, **G**DPR, **A**ccountability & **T**racking. Current UI, API, PDF, MCP, content-JSON, documentation and test display copy uses LEGAT in FR and EN; no `MS` or `MS CONSULTING` form remains in current product copy.
- The only runtime identifier exception is the visible MCP server name **`legat`** in `src/mcp/server.ts`, pinned by the stdio handshake test and documented in `docs/MCP.md`. MCP tool names, the `astree.*` Code Mode namespace, proposal location `astree`, `AstreeError` and versioned `astree.*` schemas are unchanged. `ASTREE_*` variables, `X-Astree-*` headers, `astree.sqlite`, `astree_k` / `astree_k1_`, `astree_session`, `astree.orgId` / `astree.lang`, package/repository/image names, data paths, demo marker, migrations and port **4318** are preserved.
- The constellation symbol is unchanged; the light/dark logo symbol groups were compared byte-for-byte with the pre-rename SVGs. Only the wordmark was regenerated from local Poppins Light glyphs as vector paths, on one line with a 300×128 viewBox, and accessible SVG labels now say LEGAT. Favicon geometry is unchanged. Technical `astree-*.svg` filenames and paths were not renamed.
- Product mentions in content JSON changed without altering legal meaning or verification statuses. Content version is **`2026.12.20-brand.1`**, chosen as the date-based brand revision and mirrored in `src/shared/limits.ts` and `content/manifest.json` (with the existing runtime copies synchronized). Files under `content/sources/`, source-entry versions, legal citations and verification statuses were not changed. This is a brand revision, not legal counter-verification.
- `SPEC.md` is intentionally unchanged pending separate owner confirmation. Historical sections in `CHANGELOG.md`, this log and `docs/VERIFICATION.md` are preserved. `Astrée` / `Astraea` remains only where it describes the retained constellation symbol's mythological history, not the product name; offline working-source annotations were not rewritten.
- No package, bin or CLI alias was added. The decided scope is display-only and the existing package exposes no `bin` or `legat serve` / `legat mcp` command wiring; introducing that CLI would require a separate owner decision. npm scripts, package identity and paths remain unchanged.
- Preliminary npm/PyPI/crates.io/Debian/GitHub checks are not legal clearance. INPI/EUIPO trademarks, domains, Docker Hub and the common-word risk around « légat » remain mandatory stop-A reviews.
- The forge `brand.yaml` / `launch.yaml` sources and five `post/captures/` images were updated, then brand, carousel, social preview and post outputs were regenerated without hand-editing generated HTML. The reviewed 9-slide PDF/PNG kit, social preview and FR/EN post were copied byte-for-byte into gitignored/dockerignored `post/`; old-name PDFs were removed. This remains a draft, not stop-A/B approval or publication authorization.
- Verification evidence is recorded in `docs/VERIFICATION.md` §19: 11 contrast controls, 17 PDF fixtures / 67 pages with 21/21 visual tests, 86/86 UI captures with 3/3 integrity tests, `npm run check` **252/252 tests in 29 files**, `npm run test:e2e` **10/10**, a green production build, and the reviewed launch-kit dimensions/hashes. No commit, push, remote, tag, release or publication was made.

## Major arbitrations recorded for owner review

### Role and scope matrix

The prose in §4.2 and the scope list in §17.3 are implemented as follows:

| Role | Permissions |
| --- | --- |
| Reader | All organisation-scoped reads, exports, events and definitions |
| Writer | Reader permissions plus draft writes for parties, records, breaches, DPIA screenings, imports, notification/alert preparation |
| Validator | Writer permissions plus validation, closure, sent-record registration, proposal approval and obligation overrides |
| Organisation administrator | Validator permissions plus organisation profile, members, audit and retention settings |
| Instance administrator | All permissions, including instance accounts, API keys and backups |

`members:write` manages organisation memberships only. Retention settings are fields of the organisation profile and are changed through `organisations:write`, restricted to the organisation administrator; no undefined `retention:write` scope is invented. Instance account administration remains an instance-administrator operation, separate from organisation memberships. These rules are enforced server-side and covered by security tests.

### DPO rule inputs

For Article 37.1.b/c, “large scale” and “regular and systematic monitoring” come from the **confirmed WP248 criteria 5 and 3** in the DPIA screening, crossed with records marked as core activity. ASTRÉE MS does not invent legal thresholds from volume bands or keywords. If a relevant core-activity record has no confirmed screening, the obligation is **À vérifier / To verify**, not an automatic legal conclusion. Sensitive or infringement data at large scale uses confirmed criterion 5 together with the record’s data categories.

## Minor choices

- Structured collections are stored as JSON in SQLite `STRICT` tables; every API, import and MCP input is still validated by a strict zod schema. Unknown fields are rejected.
- The browser-only purge and organisation-deletion operations use loopback internal UI routes with browser guards. They are excluded from the public OpenAPI document and MCP catalog; public `/api/v1` routes for them return 404.
- `If-Match` absence returns `428 Precondition Required`; a revision mismatch returns `412 Precondition Failed`.
- XLSX exports use the `exports:csv` scope (spreadsheet family), without adding a scope absent from §17.3.
- Proposal TTL is 7 days, with at most 20 pending proposals per key. Idempotency records are retained for 24 hours. Upload limit is 10 MiB. Default page size is 50, maximum 100.
- Direct MCP writes are reversible by an audited corrective version, never by deleting a validated version.
- Organisation timezone is optional and defaults to `Europe/Paris`; party language is optional and defaults to the organisation export language.
- Demo clock is fixed at `2028-04-15T10:00:00Z`; all people, organisations and incidents are fictitious and dated 2028. **IDs are server-generated (UUIDv7) and are NOT deterministic**; the dataset's data and timestamps are deterministic, and symbolic references in `scripts/demo-data.ts` are resolved to the generated ids by the seeder. A `demo-seed.json` marker next to the database is the only proof a database was seeded as a demo: `reset-demo.ts` refuses to touch a database without a valid marker (unless `--force` is passed explicitly). The server exposes this injectable clock through `X-Astree-Server-Time` / `X-Astree-Clock-Frozen`; browser countdowns remain frozen in demo mode and tick normally otherwise.
- Captures default to Obscura CDP. When a matched check shows rendering differences from a real browser, `--engine chromium` is the explicit fallback permitted by the workspace; the choice and evidence are recorded in `docs/VERIFICATION.md`, without hostname-specific rendering logic. Every new manifest records `engineVersion` (`obscura --version`, or `browser.version()` for Chromium) so an engine update visibly triggers a new matched check.
- English renderings of CNIL lists are modeled as translations linked to the French source, not as verbatim legal quotations. This point is included in the stop-A legal content checklist.
- The web client is generated from the OpenAPI operation catalog at build time; runtime requests still pass through the single `src/web/lib/api.ts` client.
- A validated AI badge is set only for direct Assistant IA validation. Approval by a human clears the direct-AI condition; marking a record as human-reviewed is separately audited.
- Article 10 basis missing is a pedagogical warning, not an Art. 30 validation blocker: §6.1 and §6.2 explicitly list the blocking cases and do not include it. The warning remains visible with its article and rule.
- Leap-day retention anniversaries use the platform UTC anniversary behavior (2028-02-29 + 1 year → 2029-03-01); the specification does not define a different legal anniversary rule, so this is flagged for stop-A review rather than silently presented as legal advice.

## Repository hygiene and UI references

- Instance data is excluded with root-anchored `/data/*`; only `data/.gitkeep` is whitelisted. This keeps databases, WAL files, backups and locks out of the repository without ignoring unrelated `src/**/data/` sources.
- The complete post-rename **86-PNG** stop-A UI reference campaign is deliberately versioned under `docs/screenshots/reference/`; diagnostic campaigns remain gitignored under `tmp-captures/`. It covers 18 screens in FR/EN at 1x/2x with ordered long-page tiles. Its portable manifest records Chromium **153.0.8010.12**, dimensions and hashes. Promotion followed independent 86/86 integrity validation and sampled FR/EN visual review, not manual inspection of every tile. Three integrity tests cover the manifest, PNG bytes/dimensions and README selections; they do not claim a current-UI pixel comparison. The earlier 78-PNG campaign remains historical evidence in `docs/VERIFICATION.md`.
- `scripts/contrast.py` checks both WCAG thresholds and the exact ratios published in `DESIGN.md`, exposed as `npm run check:contrast` and run in CI. `scripts/repo-preflight.sh` adapts the release-hardening kit to clone the exact committed HEAD; the CI job is configured. **No GitHub Actions or remote CI result is claimed.** Local fresh-copy and committed-HEAD clone evidence must be labelled distinctly and recorded only after the corresponding run.

## PDF rendering and visual references

- Nine pure template builders in `src/server/reports/templates.ts` feed both HTTP routes and MCP dispatch through `buildTemplatePdf`. That shared entry point resolves the organisation **name** and injects `runtime.clock.nowUtc()`; `generatedAt` is required by the renderer, so no wall-clock fallback remains. The CNIL dossier builder is always French.
- `takumi-pdf@0.15.0` renders deterministic PDF bytes for identical input. Visual references use `pdfjs-dist@6.5.438` (legacy build) + `@napi-rs/canvas@1.2.1`, with `pngjs@7.0.0` + `pixelmatch@8.0.0`: scale 1 (596×842 pages), identical dimensions/page counts, threshold `0.1`, anti-aliasing excluded, maximum diff ratio `0.001` (0.1%). Exact versions and hashes are pinned in `tests/reference/pdf/manifest.json`.
- The 17 deterministic fixtures cover the nine templates in FR/EN (CNIL always FR), producing 67 reference PNGs. Tests also assert extracted content, provenance hash/version/date, actual pagination, byte determinism and two negative controls. References are regenerated only by the deliberate `npm run capture:pdf` command, never by the test suite.
- Takumi header/footer bands occupy the margin strips; probes showed that a full-bleed cover is not reachable without breaking pagination. The cover is therefore a dark panel filling the content box. Poppins lacks several symbol glyphs, so badges use CSS-drawn icons or confirmed glyphs rather than silently missing characters.
- `unpdf` rasterisation was rejected after three documented compatibility failures. `mupdf@1.28.6` was rejected and removed because its AGPL licence is incompatible with the project's MIT distribution; `pdfjs-dist@6.5.438` replaced 6.1.200 after its HIGH advisory.

## MCP client trace (schema 006)

- **Owner arbitration 2026-12-19: “Corriger la traçabilité”, without strengthening the approval guards.** `proposals.client_name` stores the self-declared dispatch label internally; the public `ProposalDto` is unchanged. Migration `006_proposal_client_name.sql` backfills existing rows from their original `proposal.create` audit and leaves NULL when no label exists (`unknown` is reported rather than inventing an identity).
- Elicitation approval/rejection and fallback reuse that label in `mcp_client`. A human ASTRÉE MS approval keeps the human UI actor on `proposal.approve` while the business mutation retains the original MCP client. Auto-acceptance remains the accepted SPEC §18.4 risk: the server neither detects it nor distinguishes it from a human answer, and the client label is not authenticated. Regression coverage is `tests/integration/mcp-elicitation-audit.test.ts` plus the migration backfill test.

## Backup protection

- Application-level backup encryption remains explicitly out of scope (SPEC §31). The operational control is encryption of the **whole** host disk/storage volume and of off-machine copies, with separately managed recovery credentials; a Docker named volume alone is not encrypted. `docs/BACKUPS.md` is the mandatory runbook and includes restore acceptance criteria.
- Restores preserve the **current** API-key table and do not resurrect old sessions or transient approval workflows. A real `pre_restore` backup and manifest are created before the file swap. Any future application-level encryption requires explicit arbitration of keys, manifest format, old-backup compatibility and migration before implementation.

## Dependency security overrides

- The seven moderate npm advisories were remediated with exact overrides **`glob@14.0.9`** and **`uuid@11.1.1`**; the locked `minimatch` is **11.0.19**. `exceljs@4.4.0`, `archiver@5.3.2` and `@fastify/static@10.1.5` stay unchanged: no `npm audit fix --force` and no unreviewed major replacement. Glob/minimatch use **BlueOak-1.0.0** and uuid uses **MIT**; no copyleft dependency was introduced.
- Compatibility was proven first in an isolated probe (CommonJS `glob.sync`, `archiver-utils.file.expand`, uuid v4 and an XLSX write/read round trip), then pinned by `tests/integration/dependency-smoke.test.ts` for static route discovery and a real API XLSX export/readback. `npm run smoke` runs these two tests. Full and production audits report **0 vulnerabilities** after a clean `npm ci`.
- These overrides are compatibility-sensitive. Re-run `npm run smoke`, `npm run check` and `npm run test:e2e` whenever they change; do not remove them merely to simplify the dependency tree.

## Team auth and memberships (integrated lot)

Recorded from the auth integration notes (`src/server/auth/INTEGRATION.md` §7); the routes are wired into `src/server/app.ts` and covered by `tests/integration/auth-members.test.ts` and `tests/integration/auth-app.test.ts`.

- **Last-org-admin lockout guard.** Demoting or removing the **last** `org_admin` of an organisation is refused with `422 last_org_admin`, for every actor (uniform rule). Rationale: §4.2 gives member management to org admins; in team mode instance admins come from an env allowlist that may be empty, so an org that loses its last admin could become unmanageable. The guard blocks only accidents: add a successor admin first (two-step), and §4.3 organisation deletion (export + double confirmation, UI-only) remains the sanctioned way to remove everybody. Pinned at HTTP and service level in tests.
- **Body-parsing contract (shared parser, owned by `http/guards.ts`).** The shared JSON parser maps an **empty** JSON body to `{}`, so a bodyless `DELETE` reaches the route and the `If-Match`/domain checks answer `428`/`412`/`422` as designed; **genuinely malformed JSON** stays a `400 invalid_json` problem+json. Both behaviours are pinned by tests. Do not relax or remove that parser; the web client convention relies on it.
- **LDAP URL format** (RFC 4516-style): `ldaps://host:port/<baseDn>?<attribute>?<scope>`, defaults `uid`/`sub`; cleartext `ldap://` only on loopback; the username is RFC 4515-escaped into the search filter; exactly one entry must match, then a bind as that DN verifies the password. Unknown user and wrong password are indistinguishable (`401 invalid_credentials`).
- **OIDC endpoints live outside `/api`** (`/auth/oidc/start`, `/auth/oidc/callback`) so the IdP's cross-site top-level GET navigation matches the page-navigation case the existing guards already allow — **no guard was weakened**; a test pins the cross-site navigation shape. Logout is public by design: the handler only deletes the session presented in the cookie and clears that same cookie, and the guards still require `Origin` + `X-Astree-Request: 1` on the POST.
- **Sessions**: opaque 256-bit token, SHA-256 hash at rest, sliding idle expiry (`ASTREE_SESSION_IDLE_MS`, default 8 h) capped by an absolute lifetime (`ASTREE_SESSION_ABSOLUTE_MS`, default 12 h), enforced at `min(idle expiry, absolute expiry)`. Migration `005_session_absolute_expiry.sql` backfills existing rows at `created_at + 12 h`; touch is throttled to 1/min and logout/expiry delete the row. The cookie is re-issued on an idle slide with Max-Age bounded by the remaining effective lifetime. Session identity is rebuilt from `memberships` on every request, so grants, revocations and user disabling apply immediately without re-login.
- **Environment reconciliation**: `deploy/astree.env.example` now distinguishes consumed variables from unsupported legacy names. LDAP/OIDC group/email role mapping, custom CA/bind-secret files, domain allow-list/default role and hour/minute session aliases are explicitly marked not consumed. Implementing role mapping would change the authorisation model and remains a major owner arbitration; the definitive effective list is `docs/AUTH.md` §4.1.
- **Per-organisation authorisation for sessions.** `IdentityContext` carries `orgRoles`/`orgScopes` maps populated from each membership row; `hasScope`/`assertRole` use them whenever an `orgId` is given for a session identity, so org_admin in org A + reader in org B gets reader rights in B. The flat `role`/`scopes` (highest across memberships) remain only for transverse display (`/api/auth/me`) and non-org-scoped checks. API keys/MCP keep the flat scope + organisation restriction model. A regression test proves the cross-org escalation is refused (403).
- **No implicit instance-admin bootstrap**: the `ASTREE_INSTANCE_ADMINS` allowlist is empty by default; the first team login provisions a plain user with no memberships (scopes `[]`).
- **Login rate limit**: 10/min/IP on `POST /api/auth/login` in addition to the global limit; failures are always `401 invalid_credentials` (no user enumeration), disabled accounts get `403 account_disabled`.

## Instance-level proposals and backups (schema 004)

- **`004_instance_proposals.sql` makes `proposals.org_id` nullable** for genuine instance-level operations (for example `backups.create`), which need human approval without pretending they belong to one organisation. Organisation proposals keep their existing FK behavior; the table is rebuilt and data copied.
- **`backups.create` supports direct MCP writes and human approval** with `orgId` null and **instance revision checks** (the instance settings revision plays the role `If-Match` plays for organisation resources). `backups.restore` remains forbidden through MCP.
- **Backup creation uses SQLite `serialize()` synchronously**, so it can run inside the approval transaction; SHA-256 and integrity checks are kept, and there are no temp sidecar files.
- **Proposal lists are isolated per Assistant IA key**: a key only ever sees its own proposals.
- **`organisations.update` is implemented in MCP dispatch**; the catalog parity test covers every MCP dispatch branch.

## Instance accounts, members UI and MCP instance parity — owner arbitrations 2026-12-19

- **Accounts — “Socle sûr”.** The owner explicitly chose list, disable/enable and session revocation, with UI + API surfaces and dedicated `accounts:read` / `accounts:write` scopes; MCP and Assistant IA keys are forbidden. Password reset is excluded and remains an LDAP/OIDC directory responsibility. Browser sessions require the unrestricted instance-administrator role; integration keys are explicit delegations carrying the dedicated scope. The three routes are `GET /api/v1/accounts`, `PATCH /api/v1/accounts/{id}` and `POST /api/v1/accounts/{id}/sessions/revoke`. Every actual mutation is audited in the same instance transaction; no schema migration was needed.
- **Account lockout rules.** Self-disable returns `409 cannot_disable_self`. Disabling the last enabled allowlisted instance administrator returns `422 last_instance_admin`; an allowlisted but unprovisioned or disabled successor does not count. Disabling revokes sessions atomically. Revocation alone does not disable the account and therefore permits a later login. Local mode retains its unrestricted local identity and has no allowlisted user target.
- **Members — “Construire l’UI”.** The previously missing organisation-members UI is now implemented, so the existing `ui: true` catalog flags are honest: add by LDAP/OIDC subject, change role with `If-Match`, and confirmed removal, with loading/error/empty states. Server-side per-organisation role checks and the last-org-admin guard are unchanged. The fictitious demo dataset is now `demo-v2` and provisions members through the real API; IDs remain server-generated.
- **Instance MCP — “Aligner sur SPEC”, clarified as “Scope + mode de clé”.** `instance.get` uses `organisations:read`; `instance.update` and `organisations.create` use `organisations:write`. The key's existing direct/approval mode and approval location apply. No `instance:*` scope was invented, approval was not forced, and existing HTTP route guards were not changed. `instance.update` requires `expectedRevision`; instance-level proposals use `orgId: null`, and the mutation transaction rechecks both the pending proposal target and the instance base revision. The stale-revision bug that returned/audited the previous instance revision was corrected.
- **Accepted limits of that MCP decision.** An Assistant IA key delegated `organisations:write` can now perform global instance writes in direct mode; the key-creation UI warns about this explicitly. Existing elicitation auto-acceptance can reach those writes too. MCP has no `Idempotency-Key` channel, so retries of `organisations.create` are not deduplicated by that HTTP mechanism. Use `astree_only` and/or approval mode for sensitive delegations.

The remaining parity exceptions are account operations (`accounts.*`, MCP forbidden), members write (`members.create/update/delete`, MCP forbidden), key management (`keys.*`), proposal approve/reject (human only), retention purge and organisation deletion (UI-only internal routes), and backup restore (API/UI, forbidden through MCP). Public auth endpoints (`auth.config`, `auth.me`, `auth.login`, `auth.logout`) are marked `parity: false` and excluded from the parity test entirely. The parity test fails on any difference beyond this declared set.

## Full review — decisions of 2026-12-22

Minor choices recorded under SPEC §30.5. The two points marked **owner** need a decision.

- **Erasure redacts the journal.** A purge keeps audit rows, versions and proposals (what, when, who) and empties their content. Migration `007` replaces the append-only trigger with one that allows only this redaction. Backups made before the purge still contain the data: delete them according to your retention policy.
- **Owner: organisation deletion keeps the audit content.** SPEC does not say whether deleting an organisation must also empty its audit content. The behaviour is unchanged.
- **Domain scopes on cross-cutting operations.** `exports:*`, `imports:write`, search and dashboard cover a format or channel. The right to read or write the data is always required too (`additionalScopes`, shared by HTTP and MCP).
- **`null` clears a field** on `PATCH`; required fields refuse it. An absent field is unchanged.
- **`obligations.clearOverride`** is audited and available on the three surfaces.
- **Closed records** no longer feed the obligation calculation.
- **Rehearsed MCP proposals.** A write under approval first runs in a transaction that is always rolled back. `backups.create` writes a file and is not rehearsed. Current values and warnings are left out when the key cannot read the target, because the proposal is returned to the assistant.
- **OIDC callback ignores unknown parameters.** This is the only exception to strict input validation: RFC 6749 §4.1.2 requires it. Declared values stay bounded. The `astree_oidc_state` cookie (hash only) adds a guard; none was removed.
- **Field help is bundled in the web client** from `content/field-help.json`, the file the server uses, so both show the same text.
- **Times** are entered in the organisation timezone and stored in UTC. PDFs keep explicit UTC times.
- **Article 28.3 clauses** use eight fixed codes (a–h) with FR/EN labels. DPIA traces stay stored in English and are translated for display.
- **Exports** neutralise spreadsheet formulas; the register follows the CNIL template columns.
- **Unexpected errors** are traced on stderr without personal data.
- **Owner: breach PDF has no chronology.** SPEC lists the chronology for the breach screen; the PDF was left as is.
