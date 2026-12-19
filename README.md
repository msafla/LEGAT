# ASTRÉE MS CONSULTING

**A**ide au **S**uivi des **T**raitements, des **R**egistres **E**t des **E**ngagements.
*EN: **A**ccountability **S**upport — **T**racking **R**ecords, **E**ngagements & **E**vents.*

ASTRÉE MS CONSULTING keeps the GDPR records of one or several organisations and tells you which
obligations apply, explaining every answer. It is **extremely didactic without ever
hiding the technique**: the exact legal term and its article are always visible next
to the plain-language explanation.

- **Local-first.** Self-hosted (hardened Docker image), no telemetry, **no outbound
  network call at runtime** except the LDAP/OIDC providers you configure yourself.
  Fonts and assets are embedded.
- **API-first.** Every feature is first an operation of the `/api/v1` API (100
  operations in the OpenAPI catalog); the web interface, the MCP server and the
  exports are clients of it.
- **AI-first with *your* AI.** No embedded model, no stored provider key: you plug in
  Claude, Codex, Mistral Vibe or a local model (Ollama, LM Studio, llama.cpp, vLLM)
  over MCP. Writes are either direct or held for human approval, per scope.
- **Bilingual FR/EN.** Interface, docs and API messages in French and English; the
  CNIL notification dossier is always in French, like the CNIL form itself.

> **Not legal advice.** ASTRÉE MS helps you document and decide; it does not replace a
> lawyer or your DPO's judgement. *Ne constitue pas un conseil juridique.*

## Status

Verified 2026-12-19 by the main agent:

| | |
| --- | --- |
| Version | `0.1.0` (pre-release; first public release planned as `1.0.0`) |
| Gate | `npm run check` **green** — typecheck + Biome + **252 tests in 29 files** (unit, integration, security, mcp, content) |
| E2E | `npm run test:e2e` **green** — **10 Playwright tests** (onboarding, org/records, DPIA/obligations, breaches/notifications/alerts, keys/FR-EN, multi-org + UI alert import, human MCP approval, UI-only retention purge, members CRUD + account administration) |
| Build | `npm run build` **green** |
| Dependencies | Clean `npm ci`; full + production audits **0 vulnerabilities** (2026-12-19); exact `glob`/`uuid` overrides covered by `npm run smoke` **2/2** |
| PDF references | **9 templates, 17 deterministic fixtures, 67 PNG**; visual/content/determinism/negative controls and HTTP/MCP byte parity **green** |
| UI references | **86 PNG + portable manifest** versioned in `docs/screenshots/reference/`; **3 integrity tests** green (not a current-UI pixel comparison) |
| Schema | SQLite schema **version 6** (migrations `001`–`006`) |
| Team auth | LDAP/OIDC sign-in, sliding idle + absolute session lifetimes, renewable session cookie, members UI/routes and per-organisation roles **wired and tested**; instance-account UI/API with disable/enable and session revocation |
| Repository | `github.com/msafla/astree_ms_consulting` — planned remote; **no push, remote CI, tag or release is claimed** |
| Image | `ghcr.io/msafla/astree_ms_consulting` — **no tag, no release, no image published yet** |
| Local image | `astree_ms_consulting:ci-local`, linux/amd64 — hardening checks green; Trivy **0.76.2** reports **0 fixable HIGH/CRITICAL and 0 secrets** under the dated policy; CycloneDX SBOM **362 components**; local only |
| Fresh-copy preflight | **Green** — 606 packages, 252/29 tests, build, 10/10 E2E, zero-vulnerability audits and clean gitleaks; **not a Git clone or remote CI** |
| Licence | MIT |
| Legal content | version `2026.12.19-brand.1`; counter-verification **in progress** (see [docs/CONTENT.md](docs/CONTENT.md)) |

Local `gitleaks detect --no-git` is **clean** (2026-12-19, after removing generated
E2E databases and marking one deliberately fictive test fixture `gitleaks:allow`).
Docker, Trivy, hardened-container and fresh-copy preflight results are recorded in
[docs/VERIFICATION.md](docs/VERIFICATION.md). **No tag, release or image has been
published.**

### Current limitations (honest list)

- **Legal content is not yet counter-verified**: the CNIL AIPD lists
  (`content/aipd.json`) and the CNIL retention referentials
  (`content/retention.json`) are marked `unverified`; the other sources are
  `pending_human_review`. Each concern is recorded in
  `content/verification-notes.json`. See [docs/CONTENT.md](docs/CONTENT.md).
- Backups have **no application-level encryption**: encrypt the whole disk/volume
  and off-machine copies using [docs/BACKUPS.md](docs/BACKUPS.md). A local restore
  drill passed; restoring an encrypted off-machine copy remains an infrastructure
  acceptance test.
- **No tag, release, remote CI or image publication is claimed**. The planned
  repository remains private until stop point A (SPEC §30.4); any local Git
  commit is not public availability and does not authorize a remote operation.
- Captures are generated locally; the complete 86-PNG reference set and its
  portable manifest are versioned for stop-point-A review in
  `docs/screenshots/reference/`. This is not a public release. Obscura remains
  the default capture engine; the explicit Chromium fallback was used after a
  matched rendering check showed CSS differences.
  See [docs/VERIFICATION.md](docs/VERIFICATION.md).
- Instance-account administration is implemented for list, disable/enable and
  session revocation; **password reset remains with the LDAP/OIDC directory**.
  Assistant IA/MCP cannot administer accounts. The owner-arbitrated MCP instance
  operations use `organisations:read`/`organisations:write` and the key mode:
  direct mode or auto-acceptance can therefore reach global writes, and MCP has
  no `Idempotency-Key` channel. See [docs/MCP.md](docs/MCP.md) and
  [docs/DECISIONS.md](docs/DECISIONS.md).

## Quick start

### From the published image (once released)

```sh
curl -fsSLO https://github.com/msafla/astree_ms_consulting/releases/latest/download/compose.yaml
docker compose up -d
# open http://127.0.0.1:4318
```

The release asset pins the exact version and image digest. The container is hardened
(read-only root filesystem, all capabilities dropped, `no-new-privileges`, non-root
user) and publishes **port 4318 on `127.0.0.1` only** by default. Data lives in the
`astree-data` volume (`/data`).

### From source (current way, pre-release)

Requires Node.js 24 (`>=24 <25`) and npm 11+ on Linux.

```sh
npm ci
npm run build
npm start
# open http://127.0.0.1:4318
```

Or build and run the hardened image yourself:

```sh
docker compose -f compose.yaml -f compose.build.yaml up -d --build
```

### Demo dataset

```sh
npm run seed:demo    # seeds two fictitious organisations through the real HTTP API
npm run dev:demo     # development server with the demo clock frozen
npm run demo:reset   # resets a demo database (protected by the demo-seed.json marker)
```

The demo clock is frozen at `2028-04-15T10:00:00Z` (`ASTREE_DEMO=1`). The
**demo-v2** dataset contains two fictitious organisations (a town hall and a
consultancy, one acting as both controller and processor), four memberships
across three unique users, a two-facet breach, a record needing a DPIA and a
triggered DPO obligation. All people and data are fictitious and dated 2028;
**IDs are server-generated, not deterministic** — data and timestamps are
deterministic. `reset-demo.ts` refuses to touch a database without a valid
`demo-seed.json` marker.

### Captures

Selected reference screens (fictitious demo data, French interface):

| First launch | Dashboard |
| --- | --- |
| ![First launch](docs/screenshots/onboarding-fr.png) | ![Dashboard](docs/screenshots/dashboard-fr.png) |

| Breach client alerts | API keys |
| --- | --- |
| ![Breach client alerts](docs/screenshots/breach-alerts-fr.png) | ![API keys](docs/screenshots/keys-fr.png) |

The complete reference set is versioned in `docs/screenshots/reference/`:
86 PNG files covering 18 screens × FR/EN × 1x/2x, with long pages tiled and a
portable SHA-256 `manifest.json` that also records dimensions and the Chromium
engine version. See `docs/screenshots/README.md` for provenance and the sampled
visual-review scope.
Regenerate deliberately with `npm run build` then
`npm run capture -- --engine chromium --out tmp-captures/<directory>`, review the
new campaign, and only then replace the versioned references. Obscura is the
default engine; diagnostics in `tmp-captures/` remain gitignored. The explicit
Chromium fallback and the matched rendering check are documented in
[docs/VERIFICATION.md](docs/VERIFICATION.md).

A local **pre-release LinkedIn draft** is available in `post/`: 9-page 1080×1350
PDF/PNG carousel, 1280×640 social preview, FR/EN posts, first comments and alt
texts. `post/` is gitignored and dockerignored. **Do not publish it before stop
points A/B, remote CI and release approval**; see `post/README.md`.

Useful environment variables (all prefixed `ASTREE_`, full list in
[docs/AUTH.md](docs/AUTH.md) and [docs/MAINTENANCE.md](docs/MAINTENANCE.md)):

| Variable | Default | Meaning |
| --- | --- | --- |
| `ASTREE_DATA_DIR` | `~/.local/share/astree` | Data directory (SQLite base, backups, instance lock) |
| `ASTREE_LISTEN_HOST` | `127.0.0.1` | `127.0.0.1` or `0.0.0.0` (container default: `0.0.0.0`) |
| `ASTREE_PUBLIC_URL` | `http://127.0.0.1:4318` | Public origin; non-loopback requires HTTPS **and** auth |
| `ASTREE_AUTH_PROVIDERS` | unset | `ldap`, `oidc` or `ldap,oidc` — enables team sign-in |
| `ASTREE_INSTANCE_ADMINS` | empty | Comma-separated `<provider>:<subject>` instance-admin allowlist |
| `ASTREE_SESSION_IDLE_MS` | `28800000` (8 h) | Sliding idle session expiry |
| `ASTREE_SESSION_ABSOLUTE_MS` | `43200000` (12 h) | Absolute session lifetime; expiry is min(idle, absolute) |
| `ASTREE_DEMO` | unset | `1` freezes the clock at `2028-04-15T10:00:00Z` (demo) |
| `ASTREE_BACKUP_INTERVAL_MS` | `86400000` (24 h) | Automatic backup interval (runs at startup, then periodically) |
| `ASTREE_BACKUP_RETENTION` | `12` | Number of automatic backups kept |
| `ASTREE_MCP_API_KEY` | — | Assistant IA key used by the MCP stdio adapter |
| `ASTREE_MCP_BACKEND_URL` | `http://127.0.0.1:4318` | Loopback-only backend URL for the MCP adapter |

## What ASTRÉE MS CONSULTING does — and does not do

**Does:** controller register (art. 30.1), processor register (art. 30.2), breach
register (art. 33–34) with the ENISA severity method, CNIL notification **preparation**
(always in French), processor alert packages per client (PDF + JSON
`astree.processor-alert/v1`, importable through the breaches UI), DPIA **screening**
indicator (art. 35), obligations diagnosis (DPO, representative, contracts…),
definitions glossary, exports (PDF/CSV/XLSX/JSON), organisation export/import for
migration between instances, retention with **manual-only** purge, full audit
journal, team sign-in (LDAP/OIDC) with per-organisation roles, organisation-member
management and instance-account disable/enable + session revocation.

**Does not:** carry out a DPIA, **send anything** (CNIL, people, clients — ASTRÉE MS
prepares, you send), rights-request ticketing, cookie banners, legal advice, DORA /
CRA / NIS2 (future modules), webhooks or any outbound call, application-level backup
encryption.

## Documentation

| Document | Content |
| --- | --- |
| [docs/NOTICE.md](docs/NOTICE.md) · [notice.html](docs/notice.html) | Tour of the screens, everyday usage |
| [docs/API.md](docs/API.md) | API rules, keys, scopes, examples, OpenAPI reference |
| [docs/MCP.md](docs/MCP.md) | Connect Claude / Codex / Vibe / a local model, approvals, warnings |
| [docs/AUTH.md](docs/AUTH.md) | HTTPS, LDAP, OIDC, roles, every `ASTREE_*` variable |
| [docs/MAINTENANCE.md](docs/MAINTENANCE.md) | Architecture, tests, Docker, CI, releases |
| [docs/BACKUPS.md](docs/BACKUPS.md) | Disk/volume encryption, key management and restore runbook |
| [docs/CONTENT.md](docs/CONTENT.md) | Legal content format, sources, counter-verification |
| [docs/VERIFICATION.md](docs/VERIFICATION.md) | Local gates, Docker/Trivy, preflight and capture evidence |
| [AGENTS.md](AGENTS.md) | Repository map, commands, rules, recipes for coding agents |
| [DESIGN.md](DESIGN.md) | Brand charter |
| [SECURITY.md](SECURITY.md) · [CONTRIBUTING.md](CONTRIBUTING.md) · [CHANGELOG.md](CHANGELOG.md) | Threat model, contributing, release notes |
| [SPEC.md](SPEC.md) · [docs/DECISIONS.md](docs/DECISIONS.md) | Specification and decision log |

## Security

Default listen address is `127.0.0.1`; browser writes require a correct `Origin` and
the `X-Astree-Request: 1` header; API keys are shown once, stored as SHA-256
fingerprints, expire within one year and can be revoked instantly; team sessions use
opaque 256-bit tokens stored as SHA-256 hashes with sliding idle expiry capped by
an absolute lifetime (`ASTREE_SESSION_ABSOLUTE_MS`, default 12 h). See
[SECURITY.md](SECURITY.md) for the threat model and private vulnerability reporting.

## Licence

MIT — see [LICENSE](LICENSE). Poppins font under the SIL Open Font License
(`licences/Poppins-OFL.txt`). ASTRÉE MS is developed with fictional demo data only; no
real personal data is included in this repository.
