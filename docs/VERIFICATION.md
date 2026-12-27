# Local verification evidence — 2026-12-19 to 2026-12-27

This record covers the local, pre-release verification of LEGAT `0.1.0`.
Sections 1–18 retain earlier dated history; section 19 records the LEGAT display
rename and the regeneration of every launch visual.
Section 21 is the current state, after the full `legat` rename. Section 20: 283 tests, 15 E2E, 101 operations, schema v7.
It is **not** a GitHub Actions result, a release approval, or a publication.

> **Names.** On 2026-12-27 every identifier was renamed to `legat`. Sections 1–20
> were recorded under earlier working names and are shown here with the current
> ones: file names, image tags and log paths in them differ from the originals.
> Hashes and results were not changed.

No tag, release, GHCR image or `GH_TOKEN` was used.
At the pre-commit documentation freeze in sections 17–18, the directory had not
yet been initialized as a Git repository. The resulting HEAD and any post-commit
clone evidence are deliberately not embedded in this file; they are reported at
handoff after they actually exist.

> **Update at 20:36 UTC:** section 15 records instance accounts, the members UI,
> demo-v2 and the owner-arbitrated MCP instance operations. The latest gates are
> **252 tests / 29 files** and **10/10 Playwright tests**, with **100 OpenAPI
> operations**, schema **v6** and a green production build. Sections 9–14 retain
> the PDF, Obscura, dependency, restore-drill, MCP-trace and hygiene records.
> Every older count, schema and audit result is historical, point-in-time
> evidence preserved in its section.
>
> **Update at 21:27 UTC:** section 16 records the owner-selected rename, targeted
> PDF/content tests and the promoted **86-PNG** UI reference set. The full source,
> E2E, Docker/Trivy, preflight and secrets gates were still pending at that
> timestamp; earlier green full-gate counts are pre-rename evidence only.
>
> **Update at 21:41 UTC:** section 17 records the post-rename full source/E2E
> gates, local Docker/Trivy/SBOM evidence, audits, gitleaks and the reviewed local
> LinkedIn draft. Section 18 separately records the fresh-copy preflight. Remote
> CI, stop points A/B and publication remain unclaimed.

## 1. Initial source gates (schema v4)

| Check | Result |
| --- | --- |
| `npm ci` | Passed; exact lockfile installed (613 packages in the clean-copy run) |
| `npm run check` | **Passed — 206 tests in 22 files**, plus typecheck and Biome lint |
| `npm run test:e2e` | **Passed — 8/8 Playwright tests**; `pretest:e2e` builds first |
| `npm run build` | Passed — typecheck, Vite web bundle, API/MCP esbuild bundles and asset copy |
| `npm run diagnose` | Passed — **33 checks, 0 failures, 0 warnings**; port 4318 was free |
| OpenAPI / schema | 97 contract operations; SQLite schema **v4** (migrations 001–004) |
| Demo cycle | `seed → reset --seed → reset` passed with exit 0 |

The final main-tree run is logged locally in `/tmp/legat-final-check-v4.log`.
The tests include normal ticking and explicitly frozen browser-clock regressions,
MCP catalog/dispatch parity, instance proposals, migration v3 → v4, security and
content suites.

## 2. Dependencies and secrets

- Full `npm audit --json`: **7 moderate, 0 high, 0 critical**.
- Production `npm audit --omit=dev --json`: **7 moderate, 0 high, 0 critical**.
  These are point-in-time results, not a claim that the tree is vulnerability-free.
- `gitleaks detect --source <repository> --no-git --no-banner --redact
  --exit-code 1 --max-target-megabytes 20`: **exit 0, no leaks found** after the
  final source/documentation changes. The deliberately fictitious code-mode fixture
  is marked `gitleaks:allow`.
- Exact notable dependency versions include Vite **8.4.4** and shadcn **4.24.1**.

## 3. Docker, Trivy and hardened runtime

- `docker build -t legat:ci .`: **exit 0**. Local image ID/digest:
  `sha256:584ab4ccfa3b4d7c90875d0b087510cacf7ba65cf6f991b7061ab5ee51be00ca`.
  The image remains local and was never pushed. It was built after the final
  runtime/code changes; subsequent edits were documentation and reference PNGs only.
- Trivy via `aquasec/trivy:latest image --scanners vuln,secret --severity
  HIGH,CRITICAL --ignore-unfixed --exit-code 1 legat:ci`: **exit 0**. The selected
  report contains no HIGH/CRITICAL finding under the CI `ignore-unfixed` policy;
  the secret scanner is clean. This does not erase the separate npm audit moderates.
- A public HTTPS URL without authentication was refused at startup (exit 1).
- The hardened container passed all of the following:
  - `/health` returned `status: ok`, schema 4, content `2026.12.19`;
  - foreign `Host: evil.example:4318` returned **403**;
  - image user **65532:65532**, read-only rootfs, `cap_drop=[ALL]`,
    `no-new-privileges`, pids limit and tmpfs `/tmp`;
  - application code could not be modified by the runtime user;
  - MCP stdio `initialize` and `tools/list` both succeeded.
- The verification container and its volume were removed afterward; `legat:ci`
  was retained locally for review.

## 4. Fresh-copy preflight

A clean copy was made at `/tmp/legat-preflight-final`, excluding `node_modules`,
`dist`, instance data, test results, captures and Git metadata. The following all
passed sequentially with exit 0:

```text
npm ci
npm run check    # 206 tests / 22 files
npm run build
npm run test:e2e # 8/8
```

This is a fresh-**copy** preflight, not a literal Git clone; the latter remains to
be run when the private repository is initialized. No publication is implied.

## 5. Capture campaign and rendering decision

### Reference set

`tmp-captures/20261219-final-chromium-v2/` was the original local reference set
for stop-point A review. The same **78 PNGs** are now versioned with a portable
manifest in `docs/screenshots/reference/` (see section 14):

- **78/78 PNG files**, exit 0; `manifest.json` records the engine, file sizes and
  SHA-256 hashes (dimensions were checked independently);
- **64 page/language/scale combinations**: 16 screens × FR/EN × 1x/2x; long pages
  produce ordered tiles, hence 78 files;
- independent validation found 78 unique files, correct sizes and SHA-256 hashes,
  valid PNG signatures, no capture errors, and no edge above 4096 px
  (maximum observed: 2880 × 4096);
- visual spot-checks covered the dashboard, DPIA record tiles and breach client
  alerts. Selected fictitious screens are present in `docs/screenshots/` and
  linked from the README.

Reproduce with:

```sh
npm run build
npm run capture -- --engine chromium --out tmp-captures/<directory>
```

### Why the explicit Chromium fallback was used

The default remains Obscura CDP, as required by the workspace. A matched check at
1440 × 900 found that Obscura 0.2.7 computed zero padding/border radius for several
Tailwind rules where Chromium computed the intended values; the resulting images
had clipped controls and differently rendered tabs. The workspace explicitly
permits Playwright Chromium as a fallback in this situation. No application CSS or
hostname-specific rendering logic was changed to accommodate Obscura.

The earlier Obscura campaign `tmp-captures/20261219-151932/` also completed 78/78
with a valid manifest, and is retained as a diagnostic artifact, **not** as the
reference set. `tmp-captures/20261219-final-chromium/` predates the demo-clock
fix and is retained only as an intermediate diagnostic. The capture script now
records `engine: "chromium"` and a rendering note in the reference manifest.

## 6. Demo clock correction verified during capture review

The first capture comparison exposed a real bug: the browser used the transport
`Date` header, so demo countdowns followed the real 2026 clock instead of the
frozen 2028 demo clock. The server now emits `X-Legat-Server-Time` from its
injectable clock and `X-Legat-Clock-Frozen` (`1` / `0`). The client uses an offset
for a normal clock and an absolute instant for a frozen clock.

Verification includes unit regressions for both modes, an integration assertion on
the headers, and a live demo response containing:

```text
x-legat-server-time: 2028-04-15T10:00:00.000Z
x-legat-clock-frozen: 1
Date: <real transport time>
```

The regenerated reference captures show the expected frozen-demo countdowns
(approximately 1 day 22 hours for the 72-hour CNIL deadline and 22 hours 30 minutes
for the 48-hour client deadline), rather than roughly 484 days.

## 7. Remaining limits and human decisions

- Legal content remains **`unverified` / `pending_human_review`**; no legal
  counter-verification or owner approval is claimed. See `CONTENT.md` and
  `content/verification-notes.json`.
- Backups have **no application-level encryption**; encrypt the disk or volume.
  The local restore drill passed (§12), but encrypted off-machine restore has not
  been exercised and remains an infrastructure acceptance test.
- The seven moderate npm advisories from the initial campaign were remediated in
  section 11; the older audit values above are historical.
- The owner arbitrated MCP instance parity on 2026-12-19: `instance.get`,
  `instance.update` and `organisations.create` now use the existing organisation
  scopes and key mode. The accepted global-write, auto-acceptance and missing
  MCP idempotency-channel limits are recorded in §15 and `DECISIONS.md`.
- MCP auto-acceptance is still not detected or distinguishable from a human answer,
  and the preserved client label is self-declared. Trace persistence was fixed in
  §13; use `legat_only` for sensitive writes.
- Stop points **A and B still require explicit human validation**. This document
  supplies evidence only; it does not authorize publication or release.

## 8. Absolute session TTL and environment reconciliation — 16:42 UTC update

This main-tree run followed migration 005 and superseded the source-gate counts
and schema version in section 1 at 16:42 UTC. Section 9 records the later PDF gate.
Sections 3–6 remain the earlier schema-v4 campaign; Docker, Trivy, gitleaks and
captures were **not** re-run for this update.

| Check | Result |
| --- | --- |
| Focused auth verification | `npm run typecheck` passed; **31 tests / 4 files** passed (`auth-absolute`, `auth-members`, `auth-app`, `migrations`) |
| `npm run check` | **Passed — 214 tests in 23 files**, plus typecheck and Biome lint |
| `npm run test:e2e` | **Passed — 8/8 Playwright tests**; the pre-E2E production build also passed |
| OpenAPI / schema | **97 contract operations**; SQLite schema **v5**, migrations `001`–`005` |
| Absolute expiry | New sessions store `absolute_expires_at`; active sessions expire at `min(idle, absolute)`; shorter-absolute and idle-first cases passed |
| Cookie consistency | Cookie re-issue occurs only on an idle slide; Max-Age is bounded by the remaining effective lifetime; HttpOnly/SameSite=Lax/Secure attributes are preserved |
| Revocation | `destroyUserSessions` revoked both sessions of one fictitious user and left another user's session valid |
| Migration 005 | A real v4 database was upgraded; existing sessions were backfilled at `created_at + 12 h`, stale-session refusal and `foreign_key_check` passed |
| Environment example | Consumed variables are documented in `docs/AUTH.md` §4.1 and added to `deploy/legat.env.example`; unsupported legacy names are comments only and listed in §4.2 |

`LEGAT_SESSION_ABSOLUTE_MS` defaults to **43,200,000 ms (12 h)** and rejects
non-positive/non-integer values. No LDAP/OIDC group or email role mapping was
implemented: that would change the authorisation model and remains a major human
arbitration. No push, tag, release or publication was performed.

## 9. PDF visual references and HTTP/MCP parity — 17:19 UTC update

This latest main-tree run supersedes the source-gate counts in sections 1 and 8.
The schema remains **v5**. Sections 3–6 remain the earlier schema-v4 campaign:
Docker, Trivy, gitleaks, fresh-copy preflight and UI captures were **not** re-run
for this PDF update.

| Check | Result |
| --- | --- |
| Focused visual suite | `npx vitest run tests/integration/pdf-visual.test.ts` passed **twice — 21/21 tests each run** under Node 24.24.0 |
| Reference coverage | **9 templates, 17 deterministic fixtures, 67 PNG pages** (about 3.9 MiB), FR + EN variants and CNIL always FR; manifest records PDF/PNG SHA-256, dimensions, page counts and exact tool versions |
| Comparison | Fresh PDF hash equals the captured hash; every raster has identical dimensions/page count, pixelmatch threshold `0.1`, `includeAA:false`, maximum diff ratio `0.001`; content, provenance, pagination, byte determinism and two negative controls passed |
| HTTP/MCP parity | `npx vitest run tests/integration/mcp-exports.test.ts` passed **4/4**; fiche and register PDFs are byte-identical between HTTP and MCP, with organisation name (not UUID) and fixed `2028-04-15T10:00:00.000Z` clock visible on the cover |
| Full source gate | `npm run check` **passed — 236 tests in 24 files**, plus typecheck and Biome lint |
| E2E / build | `npm run test:e2e` **passed — 8/8 Playwright tests**; the pre-E2E production build passed |
| Dependency audits | Full `npm audit --audit-level=high` and production `npm run audit:deps` both exited 0: **7 moderate, 0 high, 0 critical**; no `audit fix --force` was run |
| Manual visual review | Cover, body and provenance pages of `controller-record-fiche-fr`, plus the EN register body, were inspected from the committed PNG references |

The final E2E run used `mcr.microsoft.com/playwright:v1.63.0-noble` (Node
**24.20.0**, matching Playwright **1.63.0** and bundled Chromium). The plain
`node:24-trixie-slim` image is suitable for Vitest/build but lacks Chromium's
shared libraries; the first Slim E2E attempts therefore did not execute browser
tests and are not counted as evidence.

References are regenerated only by `npm run capture:pdf`
(`scripts/capture-pdf.ts`); the visual test never writes them. The recorded
capture toolchain is Node **24.24.0**, `takumi-pdf` **0.15.0**, `pdfjs-dist`
**6.5.438**, `@napi-rs/canvas` **1.2.1**, `pixelmatch` **8.0.0**, `pngjs`
**7.0.0** and React **19.3.1**. No push, tag, release or publication was performed.

## 10. Obscura version tripwire — 17:25 UTC update

- Installed engine: `obscura --version` returns **0.2.7**, identical to the
  version used for the matched Obscura/Chromium check recorded in section 5.
  There is no engine update, so this check does **not** claim that a new full
  matched rendering campaign was required or performed.
- `scripts/capture-screenshots.mjs` now writes `engineVersion` in every new
  manifest. Obscura uses its CLI release (CDP only reports the emulated
  `Chrome/145.0.0.0`); Chromium uses Playwright `browser.version()`. A future
  engine or UI change therefore has an explicit revalidation tripwire.
- Partial smoke captures, FR at 1x only, completed **17/17 with Obscura 0.2.7**
  in `tmp-captures/20261219-obscura-027-manifest-check/` and **17/17 with
  Chromium 153.0.8010.12** in `tmp-captures/20261219-chromium-manifest-check/`.
  Both manifests contain the expected `engineVersion`; the Obscura dashboard
  was inspected and is nonblank. These directories are gitignored diagnostics,
  **not** replacements for the 78/78 reference set in section 5 and not a new
  matched pixel comparison.
- After the script change, `npm run check` passed **236 tests in 24 files**
  (typecheck + Biome included) and `npm run test:e2e` passed **8/8**, using
  `mcr.microsoft.com/playwright:v1.63.0-noble` / Node **24.20.0** for both.
- The known Obscura padding/radius differences and the explicit Chromium
  fallback remain unchanged. No application CSS was weakened or made
  hostname-specific. No push, tag, release or publication was performed.

## 11. Dependency advisories remediated — 17:36 UTC update

- An isolated probe first tested exact overrides **`glob@14.0.9`** and
  **`uuid@11.1.1`** without changing ExcelJS/Archiver major versions. CommonJS
  `glob.sync`, `archiver-utils.file.expand`, uuid v4 and an XLSX write/read round
  trip all passed; the probe audit reported **0 vulnerabilities**.
- The same two exact overrides were applied to `package.json` and the lockfile.
  The installed tree keeps `exceljs@4.4.0`, `archiver@5.3.2` and
  `@fastify/static@10.1.5`, with `minimatch@11.0.19`. No `npm audit fix --force`
  was run. Licence details and the compatibility constraint are recorded in
  `DECISIONS.md`.
- New `tests/integration/dependency-smoke.test.ts` makes the previously missing
  `npm run smoke` target real. Its **2/2 tests passed both before and after** the
  overrides: static routes discovered through glob, and a real API XLSX export
  read back with cell values intact.
- A first clean-install attempt in `node:24-trixie-slim` failed because Python was
  absent for the `better-sqlite3` build; it is not counted as evidence. The final
  clean `npm ci` in **`node:24-trixie`** (Python **3.13.5**, g++ **14.2.0**) succeeded:
  **606 packages added, 613 audited, 0 vulnerabilities**.
- After that clean install, `npm run check` passed **238 tests in 25 files**
  (typecheck + Biome included), and `npm run test:e2e` passed **8/8** with its
  production build. Full `npm audit --audit-level=high` and production
  `npm run audit:deps` both report **0 vulnerabilities**. These are point-in-time
  results, not a permanent guarantee.
- No push, tag, release or publication was performed.

## 12. Real backup restore drill — 17:41 UTC

A real `dist/server/index.js` server ran under Node 24 with a disposable data
directory and schema **v5** / content **2026.12.19**. The first container attempt
used loopback-only listening and was unreachable through Docker's published port;
it was discarded. The successful run used `LEGAT_LISTEN_HOST=0.0.0.0`, matching
the production Dockerfile, bound only to host `127.0.0.1:4318`.

Scenario, using fictive data only:

1. created an organisation, a controller record and an API key;
2. created manual backup `e88e10d9-0265-4bf9-9227-defad7b65f97` and independently
   verified its file SHA-256
   `8943ab8108f86a0d633eb0aea0b45ff8985b001f9b73767ec2798b44942ceb41`
   and size **311,296 bytes** against the manifest;
3. revoked the key and created a second organisation after the backup;
4. restored through the real HTTP route with current `If-Match` revision **3**;
5. stopped the server and inspected SQLite read-only.

| Check | Result |
| --- | --- |
| Restore route | `restored: true`; measured route duration **11.898 ms** on this small local database |
| Organisations | **2 before → 1 after**; the post-backup organisation was removed |
| Business record | Original controller record remained present and readable |
| API key | The post-backup revocation remained effective after restore (**1 revoked key**) |
| Pre-restore copy | Real `pre_restore` manifest created: `d8468916-f9b6-4d11-b278-f6271f64ac23` |
| Audit | Exactly **1** `restore_completed` event for the restored backup id |
| SQLite | `integrity_check = ok`; **0** foreign-key errors; schema **5**; **1** organisation and **1** controller-record row |
| Health | `status: ok`, schema **5**, content **2026.12.19** |

The duration covers only the local HTTP restore on a small fictive database; it
is **not** a production RTO measurement and includes no decryption or off-site
download. No encrypted off-machine restore was performed in this drill: that
remains an infrastructure acceptance test in [BACKUPS.md](BACKUPS.md). No secret
was written to the evidence, and no push, tag, release or publication was performed.

## 13. MCP client-trace remediation — 19:57 UTC update

An initial read-only probe reproduced the trace gap: after an auto-accepted
elicitation, `proposal.create` held the declared client but the business mutation
and `proposal.approve` held `mcp_client = "elicitation"`. The proposal event still
recorded `location = "assistant"`. The client label was self-declared, and the
server could not distinguish auto-acceptance from a human answer.

Following the explicit owner choice **“Corriger la traçabilité”** on 2026-12-19,
without strengthening the approval guards:

- Migration **006** adds internal `proposals.client_name` and backfills it from
  the original `proposal.create` audit. Missing labels remain NULL and are reported
  as `unknown`; the public `ProposalDto` is unchanged.
- Elicitation approval/rejection and fallback reuse the stored label. A human
  LEGAT approval keeps the human UI actor on `proposal.approve` and the original
  MCP client on the business mutation.
- New `tests/integration/mcp-elicitation-audit.test.ts` passed **3/3** tests:
  auto-accepted elicitation, human LEGAT approval, and fallback. The migration
  test also proved a v3 proposal retains its row and backfills `legacy-mcp-client`.
- Focused verification passed **20 tests in 5 files**. The full `npm run check`
  then passed **241 tests in 26 files** (typecheck + Biome included), and
  `npm run test:e2e` passed **8/8** with its production build. Schema is **v6**.

This corrects trace persistence only. Auto-acceptance remains the accepted
SPEC §18.4 risk: it is not detected, is indistinguishable from a human answer,
and the client name remains self-declared rather than authenticated. No push,
tag, release or publication was performed.

## 14. Repository hygiene and versioned UI references — 20:08 UTC update

- **Contrast**: `npm run check:contrast` passed all **11 published token pairs**,
  including the two explicitly forbidden combinations. The script checks both
  WCAG thresholds and the exact two-decimal ratios published in `DESIGN.md`. A
  negative control that changed the published ink/surface ratio from 18.88 to
  18.87 was rejected with exit 1.
- **Ignore rules**: in a disposable clone used only as a Git fixture,
  `git check-ignore` proved that `data/e2e/legat.sqlite` is ignored by
  `/data/*`, `data/.gitkeep` is not ignored, and the root-anchored rule does not
  leak into `src/data/example.ts`. No LEGAT Git repository was initialized.
- **Preflight**: `bash -n scripts/repo-preflight.sh` passed, and **actionlint
  1.7.12** accepted both `check.yml` and `release.yml`. The clone/checkout
  mechanics passed against the existing release-hardening-kit repository at HEAD
  `dcccb0948036f5cc1bf074d0695caa370a165baa`, with install/check/build replaced
  by no-op commands, including a second pass from a **detached HEAD** like the
  one used by `actions/checkout`. This validates the script mechanics only: it is **not** an
  LEGAT fresh-clone preflight and not a GitHub Actions result. The new
  `repo-preflight` CI job remains to be executed on the private repository.
- **Versioned UI evidence**: the exact **78 PNGs** from the original reference
  campaign were copied to `docs/screenshots/reference/`. The portable manifest
  has a relative `outDir`, byte sizes, SHA-256 hashes and PNG dimensions. Its
  legacy browser version is honestly `null` with an explanatory note because the
  campaign predates `engineVersion` instrumentation. The four README selections
  remain byte-identical to their reference files. Diagnostic campaigns remain
  gitignored under `tmp-captures/` and were not promoted.
- **Capture instrumentation**: a disposable FR/1x smoke campaign completed
  **17/17 with Chromium 153.0.8010.12**; every new manifest entry contained the
  engine version and valid dimensions, with no edge above 4096 px. The diagnostic
  directory was deleted afterward and did not replace the 78 references. This
  was a manifest smoke test, not a new full matched rendering campaign.
- **Full gates**: `npm run check && npm run test:e2e` passed in
  `mcr.microsoft.com/playwright:v1.63.0-noble`: **244 tests in 27 files**,
  typecheck + Biome included, production build succeeded, then **8/8 Playwright
  tests**. The three new tests in `tests/integration/screenshot-references.test.ts`
  verify manifest completeness, all 78 hashes/bytes/dimensions and the README
  selections; they do not claim to compare the current UI pixel by pixel.

Final `gitleaks detect --no-git` exited 0 with **no leaks found**, and an
independent final artifact check re-verified all **78/78** reference hashes and
byte sizes. No Git initialization, commit, push, tag, release or publication was
performed.

## 15. Instance accounts, members UI and MCP instance operations — 20:36 UTC update

This update implements the explicit owner arbitrations recorded in
`DECISIONS.md`: accounts “Socle sûr”, members “Construire l’UI”, and instance MCP
“Aligner sur SPEC” clarified as “Scope + mode de clé”. It does not authorize Git,
publication, release or legal-content verification.

| Check | Result |
| --- | --- |
| Account integration | `tests/integration/accounts.test.ts`: **4/4 passed** — pagination/no session material, atomic disable/enable/revocation with audit/events/revisions, delegated integration-key vs Assistant IA/MCP authorization, self-disable/last-admin rollback |
| MCP instance integration | `tests/integration/mcp-instance.test.ts`: **4/4 passed** — organisation scopes and key modes, `orgId: null` human approval, stale-proposal rejection, accepted auto-acceptance trace on a global write |
| Members/accounts E2E | `tests/e2e/08-members-accounts.spec.ts`: **2/2 passed** — member create/role revision/confirmed removal; account search/disable/re-enable and API state |
| Full source gate | `npm run check` in `node:24-trixie-slim` (Node **24.24.0**): **252 tests in 29 files passed**, typecheck + Biome included |
| Full E2E / build | `npm run test:e2e` in `mcr.microsoft.com/playwright:v1.63.0-noble` (Node **24.20.0**): production build passed, then **10/10 Playwright tests passed** |
| OpenAPI / schema | **100 operations** (97 + three account operations); SQLite schema remains **v6**, next migration **007** |
| Demo seed | `demo-v2` seeded through the real API with Node **24.24.0**: two organisations, four memberships and three unique fictitious users; server-generated IDs and a valid `demo-seed.json` marker |

Logs: `/tmp/legat-check-accounts-members.log` and
`/tmp/legat-e2e-accounts-members.log`. A final
`gitleaks detect --no-git --no-banner --redact --exit-code 1 --max-target-megabytes 20`
also exited **0 — no leaks found** (`/tmp/legat-gitleaks-accounts-members.log`).
The instance-update revision/ETag fix is
covered by the MCP revision tests. The key UI now warns when an Assistant IA key
selects `organisations:write`, and hides `accounts:*` for that key type; server
guards remain authoritative.

**Proof boundary:** local-mode E2E does not prove team-role gating or revocation
of a real active browser session. Those proofs remain in the integration suites
(`auth-members`, `accounts`, and session-auth tests). Docker/Trivy, the 78-UI-PNG
reference campaign, fresh-clone CI and stop points A/B were **not** re-run for
this update and remain subject to their earlier stated limits. No Git
initialization, commit, push, tag, release or publication was performed.

## 16. LEGAT rename and 86-PNG UI references — 21:23–21:27 UTC update

This section records an earlier change of the product name, before LEGAT was
chosen. Technical identifiers and migrations did not change at that time. Content
version was **`2026.12.19-brand.1`**.

| Check | Result |
| --- | --- |
| Typecheck / lint | Passed under Node **24.21.0** (`/opt/node24/bin`); Biome checked 177 files. Log `/tmp/legat-rename-typecheck.log` |
| Production build | Passed under Node **24.21.0**; Vite retained its existing >500 kB chunk warning. Log `/tmp/legat-rename-build.log` |
| PDF regeneration | **17 fixtures / 67 pages** passed. Log `/tmp/legat-rename-capture-pdf.log` |
| Targeted PDF/MCP/content | **37/37 tests in 4 files** passed: 21 PDF-visual, 4 MCP-export and 12 content tests. Log `/tmp/legat-targeted-brand-tests.log` |
| PDF visual sample | Controller record FR pages 1 and 4 and CNIL notification FR page 1 reviewed: new signature/content version legible, no clipping observed; not a manual review of all 67 pages |
| UI capture | **86/86 PNGs**, Chromium **153.0.8010.12**, explicit documented fallback; 18 screens × FR/EN × 1x/2x = 72 combinations, with ordered long-page tiles. Log `/tmp/legat-rename-capture-ui.log` |
| UI independent integrity | **86/86** unique files; byte sizes, SHA-256, PNG signatures and dimensions valid; no edge above 4096 px |
| UI visual sample | Onboarding, dashboard, controller records, first DPIA tile and keys in FR; members and accounts in FR and EN. Short brand did not overlap navigation; no clipping observed in the reviewed images. Not every tile was manually reviewed |
| Reference promotion | The reviewed campaign deliberately replaced the old 78-PNG set (backup retained at `/tmp/legat-ui-reference-before-rename`); portable `outDir` is `docs/screenshots/reference`; four README selections updated |
| Reference integrity tests | **3/3 passed**, including all 86 hashes/bytes/dimensions and README byte identity. Log `/tmp/legat-screenshot-references-86.log` |

The five real FR 2x images selected for the local LinkedIn draft were copied to
`post/captures/`; `record-dpia.png` is explicitly the **first ordered tile** of
the long DPIA capture. Full `npm run check`, E2E, Docker/Trivy, fresh-copy
preflight and gitleaks still had to be rerun after this rename at this point in
the record. No Git initialization, commit, push, tag, release or publication was
performed for this update.

## 17. Post-rename full gates, Docker/Trivy and local launch draft — 21:41 UTC

| Check | Result |
| --- | --- |
| Full source gate | `npm run check` passed under Node **24.21.0**: typecheck + Biome + **252 tests in 29 files**. Log `/tmp/legat-rename-full-check.log` |
| E2E / build | `npm run test:e2e` passed: production build, **100 generated contract operations**, then **10/10 Playwright tests**. Log `/tmp/legat-rename-full-e2e.log` |
| Brand contrast | `npm run check:contrast` passed all **11 published pairs**, exact DESIGN.md ratios and forbidden-combination controls. Log `/tmp/legat-rename-contrast.log` |
| npm audits | Full and production audits both exited 0 with **0 vulnerabilities** (info/low/moderate/high/critical all 0). Logs `/tmp/legat-audit-prod-rename.log`, `/tmp/legat-audit-full-rename.json` |
| Local image | `legat:ci-local`, linux/**amd64**, OCI index ID `sha256:7eb012029f2e2a7c78547fe7178380eab9d5528e058c2248bae6e095c368be77`; clean Docker-build `npm ci` installed **606 packages** with 0 vulnerabilities. No arm64 or published image is claimed |
| Docker hardening | Public HTTPS URL without auth refused (exit 1); health returned schema **v6** and content **`2026.12.19-brand.1`**; foreign Host **403**; UID **65532:65532**, read-only rootfs, cap-drop ALL, no-new-privileges, pids 128; code not writable; fictitious organisation persisted after restart; healthcheck healthy; MCP initialize/tools-list passed. Disposable container and volume were removed. Log `/tmp/legat-docker-rename.log` |
| Trivy | **0.76.2**, report created `2026-12-19T21:37:06Z`: Debian 13.8 and Node results contain **0 HIGH/CRITICAL entries after `--ignore-unfixed`** and **0 secrets**. This is 0 fixable HIGH/CRITICAL under the dated policy, not proof that no unfixed/lower-severity issue exists. Report `/tmp/legat-trivy-rename.json`; summary `/tmp/legat-trivy-rename-summary.log` |
| SBOM | CycloneDX **1.7**, **362 components**, generated locally by Trivy 0.76.2 at `2026-12-19T21:37:09Z`; serial `urn:uuid:5fef62d1-c29c-40c7-b4c7-fc1031f2465f`. File `/tmp/legat-sbom-rename.cdx.json`. Not signed and not a release attestation |
| Secrets scan | `gitleaks detect --no-git --redact --exit-code 1 --max-target-megabytes 20` exited 0, **no leaks found** (about 8.73 MB scanned at this pass). Log `/tmp/legat-gitleaks-rename.log`; section 18 records the final preflight rerun |
| Local LinkedIn draft | Forge brand/post/carousel/preview controls passed. `post/carousel/legat-carrousel.pdf`: **9 pages**, SHA-256 `843eac4608830019f6ecaf8e0c6f449de54af9be3ea0bb31dd3097e8f4f984d1`; 9 PNG at **1080×1350**; preview **1280×640**; FR **2 234** / EN **2 024** characters; 9 alt texts. Log `/tmp/legat-forge-launch-final-local.log` |
| Launch visual/integrity review | Cover, capture slide 3, evidence slide 8, final slide 9 and social preview reviewed after the final local regeneration; all 9 slides had also been reviewed during draft passes. Delivered files are byte-identical to the reviewed forge outputs; dimensions/PDF page count/alt count/repository URLs validated. Log `/tmp/legat-post-final-local-validation.log` |

The launch files remain under gitignored/dockerignored `post/` with a prominent
**BROUILLON PRÉ-PUBLICATION — NE PAS PUBLIER** notice. They are not stop-A/B
approval, remote CI, a signed image or publication authorization. The first
draft exposed two YAML bullets parsed as objects; the source was quoted, a forge
lesson was recorded, and the carousel was regenerated rather than hand-editing
HTML.

At this documentation timestamp the post-rename fresh-copy preflight had not yet
run; section 18 records it separately. A literal clone of the future committed
HEAD, remote CI, linux/arm64, cosign, SLSA, legal counter-verification and stop
points A/B remain unclaimed. No Git initialization, commit, push, tag, release or
publication was performed for section 17.

## 18. Post-rename fresh-copy preflight — 21:48 UTC

A disposable copy was created at `/tmp/legat-preflight-rename-precommit` with
**450 files / 30,175,429 bytes**, including all 86 UI reference PNGs and
`data/.gitkeep`, but excluding `node_modules`, `dist`, `post/`, `tmp-captures/`,
test results and instance data. Initial SHA-256 manifests are in
`/tmp/legat-preflight-rename-files.sha256`; an independent comparison then found
**450/450 files present and byte-identical** to the main tree at copy time.

| Step | Result |
| --- | --- |
| Runtime / install | Node **24.21.0**; `npm ci` added **606 packages**, audited 613 and reported **0 vulnerabilities** |
| Source gate | `npm run check` passed: **252/252 tests in 29/29 files**, typecheck + Biome included; **100 contract operations** generated |
| Build | `npm run build` passed; existing Vite >500 kB chunk warning retained |
| E2E | `npm run test:e2e` passed after another build: **10/10 Playwright tests** |
| Contrast | `npm run check:contrast` passed all published ratios and forbidden-combination controls |
| Audits | Production and full npm audits both reported **0 vulnerabilities** across all severities |
| Secrets | Generated E2E data was removed, then gitleaks exited 0 with **no leaks found** (about 4.81 MB scanned) |

Full log: `/tmp/legat-preflight-rename-precommit.log`; full audit JSON:
`/tmp/legat-preflight-rename-audit-full.json`. An initial harness invocation was
stopped before producing evidence because its `tee` wrapped only the final echo;
the disposable copy was recreated cleanly and the complete script was rerun.
No product test failed in that harness correction.

This is a **fresh-copy** result, not a Git clone, not the exact future committed
HEAD and not remote CI. The authorized local commit had not yet been created when
this section was written. A literal clone of that HEAD, if run afterwards, is
reported separately at handoff rather than retroactively embedded here. No push,
tag, release, public repository, GHCR image or GitHub Actions run is claimed.

A final main-tree `npm run check` after the documentation freeze also passed
**252/252 tests in 29/29 files** (`/tmp/legat-final-precommit-check.log`). The
hash comparison against the fresh copy showed changes only in the six intended
post-preflight documents (`README.md`, `AGENTS.md`, `CHANGELOG.md`,
`SECURITY.md`, `docs/MAINTENANCE.md`, `docs/VERIFICATION.md`), with no source or
generated-client drift. The final post-cleanup gitleaks and committed-HEAD clone
results are reported at handoff after they run.

## 19. LEGAT display rename — 2026-12-20

This section records the owner-requested change of display name
to **LEGAT**. Work started from HEAD `eb71298bcbaa31a813cd5a77e0ae587305a0e8d2`
with only the untracked owner brief present. All rename changes remain uncommitted;
no push, remote, tag, release or publication was made.

### Scope and compatibility

- Current FR/EN display copy uses **LEGAT** alone. The README acronym is
  **L**ocal-first **E**ngagements, **G**DPR, **A**ccountability & **T**racking.
- The visible MCP server name is **`legat`**, asserted through the real stdio
  `initialize` handshake. Tool names, the `legat.*` Code Mode namespace,
  proposal location `legat`, `LegatError` and versioned `legat.*` schemas are
  unchanged.
- `SPEC.md` was not changed at that time.
- Content version is **`2026.12.20-brand.1`** in `src/shared/limits.ts` and
  `content/manifest.json`, with existing runtime copies synchronized. Files in
  `content/sources/`, source-entry versions, legal citations and verification
  statuses were not changed; this is not legal counter-verification.
- The light/dark logo symbol groups are byte-identical to their pre-rename
  versions. The LEGAT wordmark was regenerated from local Poppins Light glyphs
  as vector paths on one line, with a 300×128 viewBox. Favicon geometry and all
  technical `legat-*.svg` filenames are unchanged.
- No package/bin/CLI alias was added under the display-only scope. The gitignored
  LinkedIn kit in `post/` **was regenerated** from the forge `brand.yaml` /
  `launch.yaml` sources after replacing its five captures from
  `docs/screenshots/reference/`. Generated HTML was not hand-edited. The reviewed
  outputs were promoted byte-for-byte and the old-name PDFs were removed; the kit
  remains a non-publishable draft subject to stop points A/B.

### Commands and observed results

| Check | Observed result |
| --- | --- |
| Targeted typecheck and tests | `npm run typecheck` passed; **159/159 tests in 9 files** passed across content, MCP, GDPR rules and elicitation audit |
| PDF regeneration | `npm run capture:pdf` exited 0: **17 fixtures / 67 reference PNGs**, manifest content `2026.12.20-brand.1` |
| PDF/content verification | `tests/integration/pdf-visual.test.ts`: **21/21** passed; the post-review PDF + content rerun passed **33/33 tests in 3 files** |
| Brand contrast | `npm run check:contrast` passed all **11** published ratios and forbidden-combination controls |
| Production build | `npm run build` passed, including typecheck, Vite, API/MCP bundles and asset copy; the existing Vite >500 kB chunk warning remains non-fatal |
| UI capture | `npm run capture -- --engine chromium --out tmp-captures/20261220-legat-chromium` exited 0: **86/86**, Chromium **153.0.8010.12**, manifest created at `2026-12-20T01:40:14.610Z` |
| Independent UI validation | **86 unique manifest entries / 86 PNGs**, no capture errors, byte sizes, SHA-256 hashes, PNG signatures and dimensions all matched; maximum edge **4096 px** |
| Visual review and promotion | Sampled onboarding FR/EN, dashboard FR, controller records FR, first DPIA tile FR, members EN, accounts FR, breach alerts FR, breach notification EN and keys EN; not every tile was manually reviewed. The validated set and four README selections were promoted deliberately |
| Required source gate | `npm run check` passed: typecheck + Biome + **252/252 tests in 29/29 files**, including PDF **21/21** and UI-reference **3/3** tests |
| Required E2E gate | `npm run test:e2e` passed after its pretest build: **10/10 Playwright tests** in **22.3 s** |
| Forge launch regeneration | From `/mnt/c/Workspace/forge`, `bin/forge brand projects/legat && bin/forge carousel projects/legat && bin/forge preview projects/legat && bin/forge post projects/legat` exited 0. Contrast/token, font/image/overflow and FR/EN length controls passed. The aggregate `all` command was deliberately not used because this project has no deck configuration and unrelated deck/drift work was present |
| Launch output validation | **9 PNG at 1080×1350**, social preview **1280×640**, PDF **9 pages / 1,651,800 bytes**, SHA-256 `4a99fca53dbe1737ccb4df494c21c7fad09583e4feec9aa81209c4bcc1730988`; `POST.md` FR **2,219** / EN **2,015** characters. Generated HTML/MD/CSS contained no previous display forms |
| Launch visual review and promotion | A 3×3 contact sheet covered all 9 slides; cover (1), capture slide (3), evidence slide (8), last slide (9) and social preview were also read at full size. No clipping or overflow was observed. `POST.md`, 9 slides, PDF and preview were copied with `cmp` byte-identity checks; the two stale old-name PDFs were removed |

### Preservation and limits

- Migrations `001`–`006`, `src/server/config.ts`, `src/server/auth/cookies.ts`,
  `src/server/core/api-keys.ts`, `src/server/db/migrate.ts`, `package-lock.json`
  and `deploy/legat.env.example` were compared byte-for-byte with HEAD and are
  unchanged. Port **4318**, package/repository/image identities and data paths
  remain intact. No server was left listening on port 4318 after capture/E2E.
- Docker/Trivy, npm audits, gitleaks and fresh-copy/clone preflights were **not
  rerun** for this display-only rename. Sections 1–18 remain dated historical
  evidence and must not be presented as fresh LEGAT results.
- Preliminary name-availability checks are not legal clearance. INPI/EUIPO,
  domains, Docker Hub and the common-word risk around « légat » remain open at
  stop point A. Legal-content counter-verification also remains open.

## 20. Full review before publication — 2026-12-22

Scope: server, web client, MCP, authentication, imports, exports, launch kit.
Local evidence only: no commit, push, remote CI, tag, release or publication.

Fresh copy of the working tree (tracked and untracked files, no `node_modules`),
Linux ext4, Node **24.21.0**:

| Gate | Result |
| --- | --- |
| `npm ci`, `npm audit` | 0 vulnerabilities |
| `npm run check` | **283 tests in 33 files**, typecheck and Biome green |
| `npm run build`, `check:contrast`, `smoke`, `audit:deps` | green |
| `npm run test:e2e` | **15/15** |
| Docker image (linux/amd64) | `sha256:aad496acf7cdf0f6ad1526ed5e451900669d988ccbbd51da8903641e4b20d6c3` |
| Hardening | UID 65532, read-only root, all capabilities dropped, code not writable, foreign Host 403, public URL without authentication refused, data kept after restart, MCP handshake, `healthy` |
| Trivy 0.76.2 | 0 fixable HIGH/CRITICAL, 0 secret |
| gitleaks | no leak, working tree and history |
| actionlint | both workflows valid |
| `docker compose -f compose.yaml -f compose.build.yaml up -d --build` | starts and answers `/health` |

- The restart, code-write, public-URL and MCP checks ran on the image built earlier in
  the same review; health, foreign Host and Trivy ran again on the image above.
- **E2E timing.** On the Windows mount (`/mnt/c`), two of ten full runs had one
  test exceed the 5 s wait, in two different tests, while other heavy work was running. Five
  probed runs showed no server or disk pause over 1 s, and creating a breach takes
  about 18 ms. A disk stall is likely but not proven. The wait is now 15 s; no
  assertion changed.
  Repeating `09-forms-import-audit.spec.ts` four times first gave 2 failures, before
  the import test was made repeatable; after that change: 20/20, and 15/15 on the full suite.
- **UI references.** 88 PNG, 19 screens, FR/EN, 1x/2x, Chromium 153.0.8010.12
  (explicit fallback). The French 1x set was reviewed on contact sheets; not every
  tile was inspected at full size, and the English
  set was not reviewed by eye.
- **PDF references** were not regenerated; the visual tests pass against them.
- **Launch kit.** 8 slides (1080×1350), PDF, social preview, FR 1 818 and EN 1 692
  characters, reviewed as rendered.

## 21. Full `legat` rename and first push — 2026-12-27

Scope: every remaining identifier under an earlier working name (see
[DECISIONS.md](DECISIONS.md)). Node **24.21.0**, Linux ext4 copy.

| Gate | Result |
| --- | --- |
| `npm run check` | **283 tests in 33 files**, typecheck and Biome green |
| `npm run test:e2e` | **15/15** |
| `npm run build`, `smoke`, `check:contrast` | green |
| `npm audit` | 0 vulnerabilities, after `postcss-selector-parser` 7.1.6 → 7.2.1 (development only, GHSA-67xj-gfww-g738) |
| Container | UID 65532, read-only root, all capabilities dropped, code not writable, foreign Host 403, public URL without authentication refused, `healthy`, MCP handshake returns `legat` |
| Trivy 0.76.2 | 0 fixable HIGH/CRITICAL, 0 secret |
| gitleaks | no leak in the full history |
| UI references | 88/88 regenerated, Chromium 153.0.8010.12; FR and EN 1x sets reviewed on contact sheets, not every tile at full size |
| PDF references | not regenerated; the visual tests pass against them |

Remote CI results are on the
[Actions page](https://github.com/msafla/LEGAT/actions).
