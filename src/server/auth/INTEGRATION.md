# Auth & members — integration notes for the main agent

Scope delivered (new files only, no existing file modified):

| File | Contents |
| --- | --- |
| `src/server/auth/providers.ts` | `PasswordProvider` / `OidcProviderBoundary` interfaces, `LdapPasswordProvider` (ldapts), `OpenIdConnectProvider` (openid-client v6, PKCE S256 + state + nonce), `parseLdapUrl`, `escapeLdapFilter`, `createProviderRegistry(config)` |
| `src/server/auth/sessions.ts` | Opaque 256-bit session tokens, **SHA-256 hash only at rest**, sliding idle expiry, single-use expiring OIDC transactions, `ensureAuthSchema(db)` |
| `src/server/auth/cookies.ts` | `SESSION_COOKIE` (`astree_session`), parse/serialize helpers (HttpOnly, SameSite=Lax, Secure when `config.secureCookies`) |
| `src/server/auth/service.ts` | `createAuthService(runtime, options?)`: login, OIDC begin/complete, session resolution, logout, `me`, identity building from `memberships` |
| `src/server/core/members.ts` | `listMembers` / `addMember` / `updateMemberRole` / `removeMember` + strict zod schemas + per-organisation authorisation |
| `src/server/routes/auth.ts` | `registerAuthRoutes`, `resolveRequestIdentity`, `AUTH_PUBLIC_PATHS` |
| `src/server/routes/members.ts` | `registerMemberRoutes` |
| `tests/integration/auth-members.test.ts` | 21 integration tests (fictive data only), incl. the cross-org escalation regression |

## 1. Wire `src/server/app.ts` — DONE by main (kept as reference)

Main wired `buildApp` exactly along these lines (session-cookie resolution via
`resolveRequestIdentity`, `AUTH_PUBLIC_PATHS` in the public-path check,
`registerAuthRoutes`/`registerMemberRoutes` registered, placeholders removed from
`routes/system.ts`) and added an `AppDeps.authService` injection point so
integration tests can substitute fictive providers. The test file now builds the
**real** app through `buildApp({ config, runtime, authService })` instead of a
hand-rolled mirror. Reference shape:

```ts
const authService = deps.authService ?? createAuthService(runtime);
// identity hook, enabled mode:
const sessionIdentity = resolveRequestIdentity(authService, request);
if (sessionIdentity) identity = sessionIdentity;
else if (publicPath /* incl. AUTH_PUBLIC_PATHS */) identity = ANONYMOUS;
else { done(new AppError(401, 'authentication_required', 'Authentication required')); return; }
// route registration:
registerAuthRoutes(app, runtime, authService);
registerMemberRoutes(app, runtime);
```

`AUTH_PUBLIC_PATHS` = `/api/auth/login`, `/api/auth/logout`, `/auth/oidc/start`,
`/auth/oidc/callback`. Logout is public **by design**: the handler only deletes
the session presented in the cookie and clears that same cookie, and the
existing guards still require `Origin` + `X-Astree-Request: 1` on the POST, so
cross-site logout stays impossible. `/api/auth/config` and `/api/auth/me` were
already public in `app.ts`. Local no-auth mode is untouched: the
`auth.mode === 'none'` branch still assigns `localIdentity()` and the login
route answers `409 auth_disabled`.

## 2. Placeholder auth handlers in `routes/system.ts` — DONE (removed by main)

`registerAuthRoutes` still refuses to shadow or double-register auth routes and
throws a loud error (pinned by a test); keep that guard if routes are ever
re-organised.

## 3. Promote the auth tables to a migration (SPEC §2.9)

`ensureAuthSchema` (in `auth/sessions.ts`) creates `auth_sessions` and
`auth_oidc_transactions` idempotently at service construction because migrations
are owned here. Move that DDL verbatim into `src/server/db/migrations/003_auth.sql`,
register it in `migrate.ts` and bump `CURRENT_SCHEMA_VERSION`; then `ensureAuthSchema`
becomes a no-op safety net (keep it, it is `IF NOT EXISTS`).

## 4. Move these env reads into `config.ts` when convenient

Read today outside `AuthConfig` (documented in code): `ASTREE_INSTANCE_ADMINS`
(comma-separated `<provider>:<subject>` allowlist, e.g. `oidc:01H…`,
`ldap:uid=admin,dc=example,dc=org`; empty by default — no implicit bootstrap),
`ASTREE_LDAP_BIND_DN` / `ASTREE_LDAP_BIND_PASSWORD` (optional service account
for the LDAP entry search; without them the search is anonymous). Add them to
`docs/AUTH.md` with the rest of the `ASTREE_*` list (SPEC §30.2).

## 5. API shapes

- `GET /api/v1/auth/config` → `{ mode, providers, loginUrl, oidcStartUrl }` (public)
- `POST /api/v1/auth/login` body `{ provider: 'ldap', username, password }` (strict;
  `oidc` is refused with `422 oidc_use_redirect`) → `200 { user, identity }` +
  `Set-Cookie: astree_session=…; Path=/; HttpOnly; SameSite=Lax; Max-Age=…[; Secure]`.
  Route rate limit: 10/min/IP in addition to the global limit. Failures are always
  `401 invalid_credentials` (no user enumeration); disabled accounts get
  `403 account_disabled`.
- `POST /api/v1/auth/logout` body `{}` → `{ ok: true }` + clearing cookie.
- `GET /api/v1/auth/me` → `{ authenticated: false }` or
  `{ authenticated, kind, actor, role, orgIds, scopes, user: { …, memberships: [{ orgId, orgName, role }] } }`.
- `GET /auth/oidc/start` → `302` to the IdP (redirect_uri derived from
  `config.canonicalOrigin`, never from `Host`).
- `GET /auth/oidc/callback` → `303 /` + session cookie, or `303 /login?error=oidc_failed`
  (generic; state is single-use, 10-minute TTL, stored hashed).
- `GET /api/v1/orgs/{orgId}/members` → `{ items: MemberDto[] }` (`members:read`)
- `POST /api/v1/orgs/{orgId}/members` body `{ userId | (subject + provider + displayName), role, email? }`
  (strict, exactly one of `userId`/`subject`; idempotency-key supported) → `201 MemberDto` (`members:write`)
- `PATCH /api/v1/orgs/{orgId}/members/{id}` body `{ role }` + `If-Match` → `200 MemberDto`
- `DELETE /api/v1/orgs/{orgId}/members/{id}` + `If-Match` → `{ deleted: true, id }`

`MemberDto` = `{ id, orgId, userId, subject, displayName, email, provider, role, revision, createdAt, updatedAt }`.
Roles: `reader | writer | validator | org_admin`. Every mutation writes audit
rows (`member`/`user`/`session` entity types) and `member.*` events in the same
transaction as the change (SPEC §2.5).

## 6. Authorisation model (read before reviewing)

- Sessions: identity is rebuilt from `memberships` **on every request**, so
  grants/revocations and user disabling apply immediately without re-login.
- **Per-organisation authorisation (cross-org escalation fix).**
  `IdentityContext` carries optional `orgRoles` / `orgScopes` maps (owned by
  `context.ts`); `identityForUser` in `auth/service.ts` populates both from
  **each membership row** (`orgScopes[orgId] = scopesForRole(membership.role)`).
  `hasScope` / `assertRole` in `core/authz.ts` use these maps whenever an
  `orgId` is given for a session identity, so a user who is `org_admin` in org A
  and `reader` in org B gets reader rights in B — the flat `role`/`scopes`
  (highest across memberships) remain **only for transverse display**
  (`/api/auth/me`) and non-org-scoped checks. API keys/MCP keep the flat scope +
  organisation restriction model. The regression test
  `cross-organisation escalation regression` proves org_admin-in-A + reader-in-B
  cannot write, validate or admin in B (403) while the same writes succeed in A.
- Member routes additionally verify the caller's **actual membership row** in
  the target org (`membershipRoleForIdentity`, DB lookup) — defence in depth on
  top of the per-org scope maps.
- Reads: any member of the org (readers included, matching §4.2 « tout lire »);
  writes: `org_admin` of that org or instance admin. API keys/MCP: scope +
  organisation restriction only, like the rest of the server.
- Instance admins: session users whose subject is in `ASTREE_INSTANCE_ADMINS`;
  `isUnrestrictedInstanceAdmin` then applies everywhere unchanged.

## 7. Decisions recorded (SPEC §30.5 minor ambiguities — please copy to docs/DECISIONS.md)

1. **Last-org-admin lockout guard.** Demoting or removing the **last**
   `org_admin` of an organisation is refused with `422 last_org_admin`, for every
   actor (uniform rule). Rationale: §4.2 gives member management to org admins;
   in team mode instance admins come from an env allowlist that may be empty, so
   an org that loses its last admin could become unmanageable. The guard blocks
   only accidents: add a successor admin first (two-step), and §4.3 organisation
   deletion (export + double confirmation, UI-only) remains the sanctioned way to
   remove everybody. Pinned at HTTP **and** service level in tests.
2. **Body-parsing contract (shared parser, owned by `http/guards.ts`).** The
   shared JSON parser registered in `registerGuards` maps an **empty** JSON body
   to `{}`, so a bodyless `DELETE` (with or without a JSON content-type) reaches
   the route and the `If-Match`/domain checks answer `428`/`412`/`422` as
   designed; **genuinely malformed JSON** stays a `400 invalid_json`
   problem+json. Both behaviours are pinned by tests in
   `tests/integration/auth-members.test.ts`. Do not relax or remove that parser;
   the web client convention relies on it.
3. **LDAP URL format** (RFC 4516-style): `ldaps://host:port/<baseDn>?<attribute>?<scope>`,
   defaults `uid`/`sub`; cleartext `ldap://` only on loopback; the username is
   RFC 4515-escaped into the search filter; exactly one entry must match, then a
   bind as that DN verifies the password. Unknown user and wrong password are
   indistinguishable (`401 invalid_credentials`).
4. **OIDC endpoints live outside `/api`** (`/auth/oidc/start`, `/auth/oidc/callback`)
   so the IdP's cross-site top-level GET navigation matches the page-navigation
   case the existing guards already allow — **no guard was weakened**; a test
   pins the cross-site navigation shape.
5. **Sessions**: opaque 256-bit token, SHA-256 hash at rest, expiry at
   **min(sliding idle expiry, absolute expiry)** (`ASTREE_SESSION_IDLE_MS`,
   default 8 h; `ASTREE_SESSION_ABSOLUTE_MS`, default 12 h from login, stored as
   `absolute_expires_at` since migration 005 — existing rows backfilled with
   `created_at + 12 h`), touch throttled to 1/min; logout and expiry delete the
   row. The cookie is re-issued when the server slides the idle lease, with
   Max-Age bounded by the remaining effective lifetime (see
   `tests/integration/auth-absolute.test.ts`).
6. **No implicit instance-admin bootstrap**: the allowlist is empty by default;
   the first team login provisions a plain user with no memberships (scopes `[]`).

## 8. Current limits and related decisions

- The organisation **Members** UI is implemented (`src/web/components/members-panel.tsx`
  and the `members` tab in `src/web/pages/organisation.tsx`); the catalog's
  `ui: true` flags are therefore accurate. `members:write` remains forbidden for
  Assistant IA/MCP.
- Instance-account list/disable/enable/session revocation is implemented in
  `src/server/core/accounts.ts`, `src/server/routes/accounts.ts` and
  `src/web/pages/accounts.tsx`, using `accounts:read`/`accounts:write`.
  Assistant IA/MCP is forbidden. Self-disable and last-enabled-instance-admin
  guards apply; disabling revokes sessions atomically.
- Password reset is **not** an ASTRÉE MS operation and remains with LDAP/OIDC.
  `destroyUserSessions` in `auth/sessions.ts` is now used by the accounts domain.
- MCP instance parity and its accepted global-write/no-idempotency-channel limits
  are owner-arbitrated in `docs/DECISIONS.md`; see also `docs/MCP.md` and
  `tests/integration/mcp-instance.test.ts`.

## 9. Current verification

- Node 24 `npm run typecheck` and Biome lint: green.
- Auth-members suite: 21 tests passing against the real wired `buildApp`
  (fictive providers injected through `AppDeps.authService`).
- Accounts suite: 4/4; MCP instance suite: 4/4.
- Full gates at 2026-12-19 20:36 UTC: **252 tests in 29 files**, production build
  and **10/10 Playwright tests**, including `08-members-accounts.spec.ts` (2/2).
  Evidence: `docs/VERIFICATION.md` §15.
- Wiring is complete. Legal counter-verification, Git initialization/remote CI and
  stop points A/B remain separate human steps; nothing was pushed or released.
