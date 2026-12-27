# LEGAT — Authentication, HTTPS and roles

This document is the definitive list of `LEGAT_*` variables (with
[MAINTENANCE.md](MAINTENANCE.md)) and describes the authentication model (SPEC §4.2,
§25, §30.2).

> **State verified 2026-12-19.** Team sign-in (LDAP/OIDC), the session cookie,
> members routes + UI, instance-account administration and per-organisation roles
> **are wired into `src/server/app.ts`** and covered by real integration tests
> (`tests/integration/auth-members.test.ts`, `accounts.test.ts`, `auth-app.test.ts`,
> `tests/security/org-roles.test.ts`). The **absolute session lifetime**
> (`LEGAT_SESSION_ABSOLUTE_MS`, migration `005_session_absolute_expiry.sql`,
> current schema v7) and the cookie renewal on idle slide are implemented and
> covered by `tests/integration/auth-absolute.test.ts`. Implementation notes:
> `src/server/auth/INTEGRATION.md`; recorded decisions: [DECISIONS.md](DECISIONS.md).

## 1. Modes

| Mode | State |
| --- | --- |
| **No login (default)** — single user on loopback | Implemented and supported. The local identity is administrator of the instance and of all organisations; the login route answers `409 auth_disabled` |
| **Team mode — LDAP / OIDC** | **Implemented and wired.** Set `LEGAT_AUTH_PROVIDERS` and the related variables (§5); sessions, members and per-organisation roles apply |

### 1.1 No-login mode (default)

- Listen on `127.0.0.1:4318`; the person using the machine is **instance
  administrator** and administrator of all organisations.
- No credential, no cookie. Browser writes are still protected by the HTTP guards
  (`Host`, `Origin`, `X-Legat-Request: 1` — see [SECURITY.md](../SECURITY.md)).
- API keys can still be created for scripts and MCP.

### 1.2 Team mode (LDAP and/or OIDC)

- **LDAP** sign-in (`LdapPasswordProvider`, ldapts): the URL is RFC 4516-style
  (`ldaps://host:port/<baseDn>?<attribute>?<scope>`, defaults `uid`/`sub`);
  cleartext `ldap://` is accepted only on loopback. The username is RFC 4515-escaped
  into the search filter; exactly one entry must match, then a bind as that DN
  verifies the password. Unknown user and wrong password are indistinguishable
  (`401 invalid_credentials` — no user enumeration); disabled accounts get
  `403 account_disabled`. Login is rate-limited at **10/min/IP** in addition to the
  global limit.
- **OIDC** (`OpenIdConnectProvider`, openid-client v6, PKCE S256 + state + nonce):
  `GET /auth/oidc/start` redirects to the IdP (redirect_uri derived from the
  canonical origin, never from `Host`); `GET /auth/oidc/callback` answers `303 /`
  with the session cookie, or `303 /login?error=oidc_failed` (generic). State is
  single-use, 10-minute TTL, stored hashed, and bound to the browser that started
  the login by the short-lived `legat_oidc_state` cookie (HttpOnly, SameSite=Lax,
  path `/auth/oidc`, hash only), so a callback URL prepared elsewhere is refused.
  Extra callback parameters added by the provider are ignored (RFC 6749 §4.1.2). A
  failed discovery is retried at the next login. These endpoints live **outside `/api`**
  so the IdP's cross-site top-level navigation matches the page-navigation case the
  guards already allow — no guard was weakened.
- **Sessions**: opaque **256-bit** token in the `legat_session` cookie (HttpOnly,
  SameSite=Lax, Secure when HTTPS); only its **SHA-256 hash** is stored
  (`auth_sessions`). A session expires at **min(sliding idle expiry, absolute
  expiry)**: the idle lease (`LEGAT_SESSION_IDLE_MS`, default 8 h) slides on
  activity (touch throttled to 1/min) but never past `absolute_expires_at`
  (`LEGAT_SESSION_ABSOLUTE_MS`, default 12 h after login), **even for an active
  session**. Logout and expiry delete the row. **Cookie/server consistency**: the
  cookie Max-Age is bounded by the remaining effective lifetime, and the cookie is
  re-issued whenever the server slides the idle lease, so the browser lifetime
  tracks the server (security attributes unchanged). Logout is public by design —
  it only deletes the session presented in the cookie — and the POST still
  requires `Origin` + `X-Legat-Request: 1`.
- **Identity is rebuilt from `memberships` on every request**: role changes,
  revocations and user disabling apply immediately without re-login.
- **Per-organisation authorisation**: session identities carry `orgRoles`/`orgScopes`
  maps populated from each membership row, so a user who is `org_admin` in org A and
  `reader` in org B gets reader rights in B (cross-org escalation regression-tested).
  The flat role/scopes remain only for transverse display (`/api/auth/me`) and
  non-org-scoped checks. API keys/MCP keep the flat scope + organisation restriction
  model.
- **No implicit instance-admin bootstrap**: `LEGAT_INSTANCE_ADMINS` is empty by
  default; the first team login provisions a plain user with no memberships.

### Auth API shapes

| Route | Behaviour |
| --- | --- |
| `GET /api/v1/auth/config` | Public: `{ mode, providers, loginUrl, oidcStartUrl }` |
| `POST /api/v1/auth/login` | `{ provider: 'ldap', username, password }` (strict; `oidc` refused with `422 oidc_use_redirect`) → `200 { user, identity }` + `Set-Cookie` |
| `POST /api/v1/auth/logout` | `{}` → `{ ok: true }` + clearing cookie |
| `GET /api/v1/auth/me` | `{ authenticated: false }` or identity + `user.memberships[{ orgId, orgName, role }]` |
| `GET /auth/oidc/start` / `GET /auth/oidc/callback` | OIDC redirect flow (outside `/api`, see above) |
| `GET /api/v1/orgs/{orgId}/members` | List members (`members:read`) |
| `POST /api/v1/orgs/{orgId}/members` | Add a member by `userId` or `subject+provider+displayName` (`members:write`, idempotency-key supported) |
| `PATCH` / `DELETE /api/v1/orgs/{orgId}/members/{id}` | Change role / remove (`members:write`, `If-Match` required) |
| `GET /api/v1/accounts` | List/search instance accounts (`accounts:read`, cursor pagination; UI/session instance admin or delegated integration key; never MCP) |
| `PATCH /api/v1/accounts/{id}` | Disable/enable (`accounts:write`, `If-Match`; never MCP) |
| `POST /api/v1/accounts/{id}/sessions/revoke` | Revoke all sessions (`accounts:write`, `If-Match`; never MCP) |

Every member mutation writes audit rows and `member.*` events in the same
transaction. **Last-org-admin guard**: demoting or removing the last `org_admin` of
an organisation is refused with `422 last_org_admin` for every actor (add a
successor first; organisation deletion remains the sanctioned way to remove
everybody).

Every account mutation is audited in the same instance transaction. **Account
guards**: self-disable returns `409 cannot_disable_self`; disabling the last
enabled allowlisted instance admin returns `422 last_instance_admin` unless a
provisioned, enabled successor exists; disabling revokes sessions atomically.
Revocation alone leaves the account enabled and therefore allows a later login.
Password reset is deliberately not implemented here: credentials remain managed
by the LDAP/OIDC directory. The web UI exposes members under the organisation
**Members** tab and accounts under the instance-admin-only **Accounts** screen.

## 2. Roles (per organisation)

| Role | Rights |
| --- | --- |
| **Reader** | Read everything in the organisation, export, read events and definitions |
| **Writer** | Reader + create and modify **drafts** (parties, records, breaches, DPIA screenings), imports, prepare notifications and alerts |
| **Validator** | Writer + validate records, close breaches, record sent notifications/alerts, approve proposals, override obligations (with justification) |
| **Organisation administrator** | Validator + organisation profile (including retention settings via `organisations:write`), members, audit read |
| **Instance administrator** | All of the above, plus instance accounts, organisation creation/deletion, API keys of any scope, backups and restore, exercise-mode choice |

Notes (arbitrated in [DECISIONS.md](DECISIONS.md)):

- `members:write` manages organisation memberships only; retention settings are
  fields of the organisation profile changed through `organisations:write`,
  restricted to the organisation administrator.
- Instance account administration is separate from organisation memberships and
  uses dedicated `accounts:read` / `accounts:write` scopes. Browser sessions need
  the unrestricted instance role; integration keys are explicit delegations.
  Assistant IA/MCP is forbidden. Instance admins in team mode are designated by
  the `LEGAT_INSTANCE_ADMINS` subject allowlist.
- Member routes verify the caller's **actual membership row** in the target org
  (defence in depth on top of the per-org scope maps). Reads: any member of the org;
  writes: `org_admin` of that org or instance admin.
- End of mission with a client: the instance administrator **exports** the
  organisation (full JSON + register PDF), then deletes it with double confirmation
  (typing the name) — **interface only**, neither API nor MCP.

## 3. HTTPS and public URL rules (enforced at startup)

`src/server/config.ts` refuses to start when:

- `LEGAT_PUBLIC_URL` is not a bare origin (path, query, credentials forbidden);
- the public URL is **non-loopback** and not `https://`;
- the public URL is **non-loopback** and authentication is `none`.

In other words: **serving other machines requires HTTPS *and* authentication.**
`LEGAT_TRUST_PROXY=1` tells the server to honour `X-Forwarded-For` from your reverse
proxy (used for the login throttle); set it only when a trusted proxy actually sets
the header. Secure cookies are enabled automatically when the public URL is HTTPS.

`deploy/compose.public.yaml` shows the team deployment (LEGAT + Caddy reverse proxy
with automatic TLS, `deploy/legat.env` for secrets).

## 4. Environment variables

All variables carry the **`LEGAT_`** prefix.

### 4.1 Implemented (read by `src/server/config.ts`, `src/server/index.ts`, the auth module and the MCP adapter)

| Variable | Default | Meaning |
| --- | --- | --- |
| `LEGAT_PUBLIC_URL` | `http://127.0.0.1:4318` | Public origin users type; origin only; non-loopback requires HTTPS + auth |
| `LEGAT_LISTEN_HOST` | `127.0.0.1` | `127.0.0.1` or `0.0.0.0` (the Docker image sets `0.0.0.0`; compose publishes `127.0.0.1:4318:4318`) |
| `LEGAT_DATA_DIR` | `~/.local/share/legat` (Linux) | Data directory: SQLite base, `backups/`, imports/exports; the instance lock lives at `<dataDir>.lock` |
| `LEGAT_TRUST_PROXY` | unset | `1` = honour `X-Forwarded-For` from a trusted reverse proxy |
| `LEGAT_AUTH_PROVIDERS` | unset | Comma-separated `ldap`, `oidc`; empty = no-login mode |
| `LEGAT_LDAP_URL` | — | Required if `ldap` is listed; RFC 4516-style URL carrying the base DN |
| `LEGAT_LDAP_BIND_DN` / `LEGAT_LDAP_BIND_PASSWORD` | — | Optional service account for the LDAP entry search; without them the search is anonymous |
| `LEGAT_OIDC_ISSUER` / `LEGAT_OIDC_CLIENT_ID` / `LEGAT_OIDC_CLIENT_SECRET` | — | Required (issuer + client id) if `oidc` is listed |
| `LEGAT_INSTANCE_ADMINS` | empty | Comma-separated `<provider>:<subject>` allowlist designating instance administrators (e.g. `oidc:01H…`, `ldap:uid=admin,dc=example,dc=org`); empty = no implicit bootstrap |
| `LEGAT_SESSION_IDLE_MS` | `28800000` (8 h) | Sliding idle session expiry, in **milliseconds** (positive integer, enforced) |
| `LEGAT_SESSION_ABSOLUTE_MS` | `43200000` (12 h) | Absolute session lifetime from login, in **milliseconds** (positive integer, enforced). A session expires at **min(idle expiry, absolute expiry)**, even when active; the session cookie is re-issued on each idle slide with Max-Age bounded by the remaining absolute lifetime |
| `LEGAT_RATE_LIMIT_MAX_REQUESTS` / `LEGAT_RATE_LIMIT_WINDOW_MS` | `120` / `60000` | Global rate limit (positive integers, enforced) |
| `LEGAT_DEMO` | unset | `1` = demo mode, clock frozen at `2028-04-15T10:00:00Z` |
| `LEGAT_DEV` / `NODE_ENV=development` | unset | Development mode (adds the Vite dev origin `http://127.0.0.1:5173` to allowed origins) |
| `LEGAT_BACKUP_INTERVAL_MS` | `86400000` (24 h) | Automatic backup interval; a backup also runs at startup |
| `LEGAT_BACKUP_RETENTION` | `12` | Number of automatic backups kept by the prune step |
| `LEGAT_MCP_API_KEY` | — | **MCP adapter**: Assistant IA key used to authenticate to the backend |
| `LEGAT_MCP_BACKEND_URL` | `http://127.0.0.1:4318` | **MCP adapter**: backend origin; **loopback HTTP only**, enforced |

The Docker image sets `LEGAT_DATA_DIR=/data/app` and `LEGAT_LISTEN_HOST=0.0.0.0`.

**Session lifetime and cookie behaviour (effective):** a session expires at
`min(last_seen_at + LEGAT_SESSION_IDLE_MS, created_at + LEGAT_SESSION_ABSOLUTE_MS)`.
The `legat_session` cookie is issued at login with `Max-Age = min(idle, absolute)`
and **re-issued on every response whose request slid the idle lease**, with
`Max-Age` bounded by the remaining effective lifetime — so the browser never
outlives the server session, and an active session still dies at the absolute
TTL. Cookie attributes stay `Path=/; HttpOnly; SameSite=Lax` (+ `Secure` on
HTTPS). Existing sessions created before schema v5 were backfilled with
`absolute_expires_at = created_at + 12 h` (migration `005_session_absolute_expiry.sql`).

**Compose-level variables** (`deploy/compose.public.yaml`, **not** read by the
server): `LEGAT_DOMAIN` (DNS name Caddy serves and gets a certificate for;
exported before `docker compose up`) and `LEGAT_VERSION` (image tag, default
`latest`).

### 4.2 Unsupported variables (**not consumed** — do not set)

The following names appeared in older examples, but **no code reads them** and they
have no effect. They are listed in `deploy/legat.env.example` only as comments,
for transparency. Role mapping works through organisation **memberships** and the
`LEGAT_INSTANCE_ADMINS` allowlist, not through directory groups or email lists:

| Variable | Reality |
| --- | --- |
| `LEGAT_LDAP_CA_FILE` | Not consumed: no custom CA support for LDAPS (the system trust store is used) |
| `LEGAT_LDAP_BIND_PASSWORD_FILE` | Not consumed: only the inline `LEGAT_LDAP_BIND_PASSWORD` is read |
| `LEGAT_LDAP_USER_BASE_DN` / `LEGAT_LDAP_USER_FILTER` | Not consumed: the base DN and search attribute come from `LEGAT_LDAP_URL` (RFC 4516-style) |
| `LEGAT_LDAP_GROUP_BASE_DN` and `LEGAT_LDAP_*_GROUPS` (5 roles) | Not consumed: no group→role mapping exists |
| `LEGAT_OIDC_*_EMAILS` (5 roles) | Not consumed: no email→role mapping exists |
| `LEGAT_OIDC_ALLOWED_DOMAINS` / `LEGAT_OIDC_DEFAULT_ROLE` | Not consumed: no domain allow-list or default role; any authenticated IdP user is provisioned as a plain user with no memberships |
| `LEGAT_SESSION_TTL_HOURS` / `LEGAT_SESSION_IDLE_MINUTES` | Not consumed: the implemented variables are `LEGAT_SESSION_IDLE_MS` and `LEGAT_SESSION_ABSOLUTE_MS` (milliseconds) |

Implementing directory-group or email role mapping would **change the
authorisation model** (SPEC §4.2) and is a major arbitration (SPEC §30.5), not a
pending implementation detail. Until such an arbitration is recorded, treat §4.1
as the only effective configuration.

## 5. API keys (independent of login mode)

- Types: **Integration** (scripts, third-party tools) or **Assistant IA** (MCP).
- Shown **once** at creation; only prefix + last 4 characters remain visible
  (`legat_k1_7Fq…9xQ2`); the server stores a **SHA-256 fingerprint** of a
  ≥ 256-bit random secret.
- Expiry **default 1 year, maximum 1 year**; no key without expiry; alerts at D-30
  and D-7 (dashboard, event stream); immediate revocation; last use displayed.
- **No escalation**: a key cannot hold more rights than its creator, nor create a
  more powerful key.
- Assistant IA keys: forbidden scopes `keys:manage`, `members:write`,
  `accounts:read`, `accounts:write`, `backups:restore`, `proposals:approve`;
  per-write-scope mode **direct** / **with approval** and approval location
  **assistant_or_legat** (default) or **legat_only**, selectable in the key
  creation UI (see [MCP.md](MCP.md)). `organisations:write` also enables global
  instance updates and organisation creation through MCP; the UI warns about it.
