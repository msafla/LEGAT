# ASTRÉE MS CONSULTING — Security policy

## Supported versions

ASTRÉE MS is **pre-release** (`0.1.0`, no tag, no published image). There is no
supported version yet; the first supported release will be `1.0.0`. Team sign-in
(LDAP/OIDC) is implemented and tested, but the project has not been through the
publication stop points — evaluate carefully before any real deployment.

## Reporting a vulnerability

**Please report privately** via GitHub Private Vulnerability Reporting:
<https://github.com/msafla/astree_ms_consulting/security/advisories/new>

Do not open a public issue for a vulnerability. You will receive an acknowledgement
and a coordinated disclosure timeline. (While the repository is private and not yet
pushed from this environment, contact the maintainer directly.)

## Threat model

ASTRÉE MS processes **highly sensitive personal data** (GDPR records, breach
documentation). The design assumes:

| Asset / surface | Threat | Mitigation |
| --- | --- | --- |
| **Local instance** (default) | Another local user or process reads the data | Loopback listen (`127.0.0.1`), private data dir permissions, instance lock; OS-level disk encryption recommended |
| **Browser** | Cross-site request forgery, DNS rebinding, hostile `Host` | `Host` allow-list; `Origin` allow-list; `X-Astree-Request: 1` required on browser writes; `Sec-Fetch-Site: cross-site` refused (except top-level page navigation, which the OIDC callback relies on — no guard weakened); JSON/multipart content-type enforced on writes; empty body maps to `{}`, malformed JSON stays `400` |
| **Team sign-in** | Credential theft, user enumeration, session hijack, brute force | LDAP bind verification with RFC 4515 escaping and RFC 4516 URL parsing (cleartext `ldap://` loopback-only); OIDC with PKCE S256 + state + nonce, single-use 10-minute hashed transactions, redirect_uri from the canonical origin never from `Host`; login rate-limited **10/min/IP**; failures always `401 invalid_credentials` (no enumeration), disabled accounts `403`; opaque **256-bit** session tokens, **SHA-256 hash only at rest**, HttpOnly/SameSite=Lax/Secure cookies, sliding idle expiry (default 8 h) capped by an absolute lifetime (default 12 h, `ASTREE_SESSION_ABSOLUTE_MS`), touch throttled to 1/min, cookie re-issued on idle slides with Max-Age bounded by the remaining effective lifetime |
| **Per-organisation roles** | Cross-organisation escalation | Session identity rebuilt from `memberships` on **every request** with per-org `orgRoles`/`orgScopes` maps; member routes verify the caller's actual membership row (defence in depth); cross-org escalation regression-tested; last-org-admin lockout guard (`422 last_org_admin`) |
| **Instance accounts** | Self-lockout, last-admin lockout, disabled-user or stolen-session persistence | Dedicated `accounts:read`/`accounts:write`; browser sessions require instance admin, integration keys are explicit delegations, Assistant IA/MCP forbidden; `409 cannot_disable_self`, `422 last_instance_admin` with a provisioned+enabled successor, atomic disable+session revocation, `If-Match`, same-transaction audit; password reset stays with LDAP/OIDC |
| **API keys** | Theft, over-privilege, persistence | Shown once; only SHA-256 fingerprint stored; ≥ 256-bit random secret; expiry ≤ 1 year (default 1 year); immediate revocation; per-scope + per-organisation restriction; **no escalation**; rate limiting (120 req/min, configurable); last-use display; expiry alerts D-30/D-7 |
| **Organisation isolation** | Cross-tenant access in multi-organisation mode | Strict `org_id` partitioning enforced server-side on every route; covered by security tests |
| **MCP / AI assistant** | Prompt injection through stored data; excessive agency | Tool results are marked `trust: "untrusted_data"`; Code Mode sandbox has **no network, filesystem, process or real clock**, with quotas (15 s, 32 MiB, 50 host calls); writes are direct **or** held for human approval per scope; forbidden operations (keys, members write, instance accounts, backup restore, proposal approval, purge, organisation deletion) are refused server-side even in direct mode; `backups.create` via MCP requires direct scope or human approval with instance revision checks; `instance.get`/`instance.update`/`organisations.create` use existing organisation scopes and key modes, with global-effect warning; proposal lists isolated per key |
| **MCP elicitation** | A client configured to auto-accept approvals silently turns « with approval » into direct mode | **Accepted risk** (SPEC §18.4), documented in [docs/MCP.md](docs/MCP.md); schema v6 preserves the self-declared client label and approval location through proposal, fallback and mutation audits, and keeps the human UI actor on ASTRÉE MS approvals. The server does **not** detect auto-acceptance or verify the client label; use `astree_only` for sensitive writes |
| **Hosted AI providers** | Data read by a hosted assistant is transmitted to the provider (a processing, possibly a transfer) | Documented warning at key creation and in docs; `breaches:read` unticked by default on Assistant IA keys; local models recommended for breaches |
| **Backups** | Theft of unencrypted backup files | **No application-level encryption** (SPEC §25/§31): encrypt the whole disk/volume and off-machine copies per [docs/BACKUPS.md](docs/BACKUPS.md); creation via synchronous SQLite `serialize()` with SHA-256 manifest; restore verifies SHA-256 + SQLite `integrity_check` + schema version + foreign keys, preserves current API keys, creates a `pre_restore` backup and runs in maintenance mode. Local drill passed; encrypted off-site restore remains an infrastructure acceptance test |
| **Uploads / imports** | Malicious spreadsheets, oversized files, parser exploits | 10 MiB limit, 1 file, type checks, safe spreadsheet parsing; imports land as **drafts** with an error report; organisation import supports preview before apply |
| **Dependencies / supply chain** | Vulnerable or malicious packages, leaked secrets | Exact dependency versions and lockfile; exact `glob@14.0.9` / `uuid@11.1.1` overrides with static + XLSX smoke tests; clean `npm ci` (2026-12-19); `npm audit` blocking on high (**0 vulnerabilities** in full and production audits at doc time — point-in-time, not a permanent guarantee); Dependabot, local `gitleaks detect --no-git` **clean** (2026-12-19), and CI-configured Trivy image scans, gitleaks on full history, actions pinned to commit SHAs, cosign/SBOM/SLSA at release. **Post-rename local Docker build and hardening checks passed; Trivy 0.76.2 reports 0 fixable HIGH/CRITICAL and 0 secrets under the dated policy. The post-rename fresh-copy preflight passed (§18); committed-clone evidence is labelled separately: [docs/VERIFICATION.md](docs/VERIFICATION.md)** |
| **Container** | Container escape, privilege abuse | Distroless non-root image (UID 65532), read-only root filesystem, `cap_drop: [ALL]`, `no-new-privileges`, `pids_limit`, memory limit, tmpfs `/tmp` — hardening assertions configured in CI; **local `astree_ms_consulting:ci-local` linux/amd64 image built and hardened-container checks passed; no image published** (evidence: [docs/VERIFICATION.md](docs/VERIFICATION.md) §17) |

## Security measures in place

- **HTTP guards** (`src/server/http/guards.ts`): host verification, origin
  verification, anti-CSRF header, cross-site refusal, content-type enforcement.
  *A guard is never weakened to make a test pass* (SPEC §25).
- **Security headers** (`src/server/http/headers.ts`): `X-Content-Type-Options:
  nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`,
  `Permissions-Policy: camera=(), microphone=(), geolocation=()`,
  `Cache-Control: no-store` on API/internal/exports routes, HSTS when HTTPS, and a
  strict **CSP** on HTML (`default-src 'self'`, `object-src 'none'`,
  `frame-ancestors 'none'`, `base-uri 'none'`; `frame-ancestors` also defeats
  clickjacking).
- **Startup refusals** (`src/server/config.ts`): non-loopback public URL without
  HTTPS, or without authentication, prevents startup.
- **Audit**: every business mutation writes an append-only audit event (before/after
  snapshots capped at 64 KiB, actor, channel, API key, MCP client) in the same
  transaction; actor and source come from the server context, never from the request.
- **Strict validation**: strict zod schemas everywhere; unknown fields rejected.
- **Rate limiting**: 120 requests / 60 s per key or IP (configurable via
  `ASTREE_RATE_LIMIT_*`); login 10/min/IP; MCP adapter applies its own limit on top.
- **Secrets hygiene**: no secret in the repository; local `gitleaks detect --no-git`
  **clean** (2026-12-19) after removing generated E2E databases and marking one
  deliberately fictive test fixture with `gitleaks:allow`
  (`tests/mcp/code-mode.test.ts`); gitleaks also configured in CI on full history;
  test and demo data are fictional; demo clock frozen at `2028-04-15T10:00:00Z`;
  `demo-seed.json` marker prevents resetting a non-demo database.
- **Verified gate (2026-12-19, main agent)**: `npm run check` green (252 tests,
  29 files, including security, org-roles, accounts, MCP-instance,
  absolute-session, PDF, dependency-smoke, elicitation-audit and
  screenshot-integrity suites), `npm run test:e2e` green (10 tests), build green.

## Known limitations (honest status — 2026-12-19)

- **Pre-release**: no tag, release, remote CI or published image is claimed. Any
  explicitly authorized local Git commit is local only and does not authorize a
  remote operation or satisfy stop points A/B.
- **Legal content counter-verification in progress**: CNIL AIPD lists `unverified`;
  other sources `pending_human_review` (see [docs/CONTENT.md](docs/CONTENT.md)).
- Backups are **not encrypted** by the application. Follow
  [docs/BACKUPS.md](docs/BACKUPS.md) for whole-volume and off-machine encryption;
  the local restore drill passed, but encrypted off-site restore remains an
  infrastructure acceptance test.
- Instance-account list/disable/enable/session revocation **is implemented** with
  self/last-admin guards and integration coverage. Password reset remains with
  the LDAP/OIDC directory. Absolute session lifetime **is implemented**
  (migration 005, default 12 h; current schema v6) and covered by
  `tests/integration/auth-absolute.test.ts`.
- Directory group/email role mapping and the other legacy variables listed in
  [docs/AUTH.md](docs/AUTH.md) §4.2 are **not implemented**. They are explicitly
  marked unsupported in `deploy/astree.env.example`; they are not active configuration.
- The accepted **elicitation auto-accept** risk described above now also reaches
  owner-aligned global instance writes when a key has direct/auto-accepted
  `organisations:write`; the UI warns about this scope. MCP has no
  `Idempotency-Key` channel, so use approval mode and/or `astree_only` for
  sensitive delegations.

## Security updates

Security fixes land on `main` after green CI and are released per the release
process (stop point B). Once `1.0.0` ships, supported versions and the update
cadence will be listed here.
