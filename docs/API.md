# LEGAT — API reference

LEGAT is **API-first**: every feature is an operation of the `/api/v1` API, and the
web interface, the MCP server and the exports are clients of it (SPEC §16). The
OpenAPI catalog declares **101 operations** (`src/server/openapi/catalog.ts`).

- **Base URL**: `http://127.0.0.1:4318` by default (port **4318**, loopback).
- **OpenAPI 3.1**: `GET /api/v1/openapi.json`, generated from the zod schemas.
- **Canonical prefix**: `/api/v1/…`. The server rewrites `/api/v1/*` to its internal
  `/api/*` routes; calling the unversioned alias directly answers with `Deprecation: true`
  and a `Link: </api/v1/…>; rel="successor-version"` header (RFC 9745 / RFC 8288).
  Every `/api` response carries `API-Version: v1`.

## 1. Conventions

| Rule | Behaviour |
| --- | --- |
| **Strict validation** | Every body, query and import passes a strict zod schema; an unknown field is refused (`422 validation_error` with a `fields` map); genuinely malformed JSON is `400 invalid_json`, an empty JSON body maps to `{}` |
| **Errors** | `application/problem+json` (RFC 9457): `status`, `code`, `title`/`detail`, `fields`. Messages in FR or EN following `Accept-Language` (default FR) |
| **Optimistic concurrency** | Reads return an `ETag` (the resource `revision`); writes require `If-Match`. Absent → `428 Precondition Required`; mismatch → `412 Precondition Failed` |
| **Idempotency** | `Idempotency-Key` header on creations; records kept 24 h (`IDEMPOTENCY_TTL_MS`) |
| **Pagination** | Cursor-based: `?cursor=…&limit=…`, default page size **50**, maximum **100**; responses carry `nextCursor` |
| **Rate limiting** | **120 requests / 60 s** per API key (or per IP when anonymous), configurable via `ASTREE_RATE_LIMIT_MAX_REQUESTS` / `ASTREE_RATE_LIMIT_WINDOW_MS`; login additionally limited to **10/min/IP**; `429` beyond |
| **Body / upload limits** | JSON body **10 MiB**; multipart upload **10 MiB**, 1 file |
| **Guidance** | Every write response and `GET …/guidance` returns the didactic object (SPEC §15.2): `missing`, `warnings` (with `blocking` flag), `next`, `terms` |
| **Events, not webhooks** | `GET /api/v1/events?since=<cursor>` streams events (record validated, breach opened, deadline near, key expiring…). **LEGAT never calls out** |
| **Injectable server clock** | Responses carry `X-Astree-Server-Time` from the server clock and `X-Astree-Clock-Frozen` (`1` / `0`). The web client uses an offset for a normal ticking clock and an absolute instant for a frozen demo/test clock; `Date` remains a compatibility fallback |

### Guidance object

```json
{
  "missing": [{ "field": "purposes", "label": "Finalités", "article": "30.1.b" }],
  "warnings": [{ "code": "vague_purpose", "field": "purposes", "message": "…", "rule": "…", "article": "30.1.b", "blocking": false }],
  "next": { "field": "legalBases", "question": "…", "help": "…" },
  "terms": ["finalite"]
}
```

The same object serves the interface, the API and MCP, so an AI can conduct the
interview with the same pedagogy as the step-by-step assistant.

## 2. Authentication

Three credential types (see [AUTH.md](AUTH.md) for configuration):

- **No-login mode (default)**: loopback single-user; the local identity is
  instance administrator. No credential needed.
- **Session cookie** (team mode): sign in via `POST /api/v1/auth/login` (LDAP) or
  the OIDC redirect flow (`/auth/oidc/start` → `/auth/oidc/callback`). The
  `astree_session` cookie carries an opaque 256-bit token; only its SHA-256 hash is
  stored. Identity is rebuilt from memberships on every request, with
  **per-organisation roles**.
- **API keys**: `Authorization: Bearer astree_k1_…`. The key's **scopes are its
  permissions**, restricted to its organisations. Keys are shown **once** at
  creation; the server stores only a SHA-256 fingerprint. Expiry: **default 1 year,
  maximum 1 year**; immediate revocation; no escalation (a key cannot hold more
  rights than its creator or create a more powerful key).

Browser-reachable writes additionally require a correct `Origin` header and
`X-Astree-Request: 1` (anti-CSRF guards, SPEC §25); `Host` is verified against the
allowed hosts. Cross-site requests are refused except top-level page navigation
(which is what the OIDC callback relies on — no guard was weakened).

## 3. Scopes

Format `domain:action`, restricted per organisation. The scopes
(`ApiScopeSchema`, `src/shared/gdpr.ts`):

| Domain | Actions |
| --- | --- |
| `organisations` | `read`, `write` |
| `parties` | `read`, `write` |
| `controller_records` | `read`, `write`, `validate`, `close` |
| `processor_records` | `read`, `write`, `validate`, `close` |
| `breaches` | `read`, `write`, `close` |
| `cnil_notifications` | `prepare`, `record` |
| `processor_alerts` | `prepare`, `record` |
| `obligations` | `read`, `override` |
| `dpia_screening` | `read`, `write` |
| `definitions` | `read` |
| `exports` | `pdf`, `csv`, `json` (XLSX uses `exports:csv`, spreadsheet family; export routes select the scope from the requested `format`) |
| `imports` | `write` |
| `retention` | `read` |
| `events` | `read` |
| `audit` | `read` |
| `proposals` | `read`, `approve` |
| `members` | `read`, `write` |
| `accounts` | `read`, `write` (instance accounts; integration API/UI only, never Assistant IA/MCP) |
| `keys` | `manage` |
| `backups` | `create`, `restore` |

**Assistant IA keys** (MCP) cannot hold `keys:manage`, `members:write`,
`accounts:read`, `accounts:write`, `backups:restore` or `proposals:approve`;
`breaches:read` is unticked by default at
creation (confidentiality warning, SPEC §18.5). For each write scope, the key carries
a mode: **direct** or **approval**, and an approval location
(`assistant_or_astree` default, or `astree_only` — both selectable in the key
creation UI).

**Roles** (team mode) map to scope sets: *reader* (organisation reads, exports,
events, definitions) → *writer* (+ draft writes) → *validator* (+ validate, close,
record sent notifications, approve proposals, override obligations) → *org_admin*
(+ organisation profile, members, audit, retention settings) → *instance_admin*
(all, including accounts, keys, backups). Session identities are authorised **per
organisation** from their membership rows; the matrix is enforced server-side and
covered by security tests (including a cross-org escalation regression test); see
[docs/DECISIONS.md](DECISIONS.md).

## 4. Endpoint reference

Organisation-scoped resources live under `/api/v1/orgs/{orgId}/…`; the `orgId` stays
explicit even in single-organisation mode.

### System, instance and auth

| Method | Path | Scope | Notes |
| --- | --- | --- | --- |
| GET | `/health` | public | `{status, schemaVersion, contentVersion}`; also `/api/v1/health` |
| GET | `/api/v1/meta` | public | `{apiVersion, authMode, contentVersion}` |
| GET | `/api/v1/openapi.json` | public | OpenAPI 3.1 document |
| GET | `/api/v1/content/version` | `definitions:read` | Legal content version in service |
| GET | `/api/v1/instance` | `organisations:read` | Instance settings; also exposed as MCP `instance.get` with the same scope |
| PUT | `/api/v1/instance` | instance admin over HTTP; `organisations:write` through MCP | HTTP guard unchanged; MCP `instance.update` requires `expectedRevision` and uses the key's direct/approval mode |
| GET | `/api/v1/parity` | `definitions:read` | Declared parity exceptions |
| GET | `/api/v1/auth/config` | public | `{ mode, providers, loginUrl, oidcStartUrl }` |
| POST | `/api/v1/auth/login` | public | LDAP password sign-in → session cookie (10/min/IP) |
| POST | `/api/v1/auth/logout` | public (own session only) | Destroys the presented session |
| GET | `/api/v1/auth/me` | public | Current identity + memberships |
| GET | `/api/v1/accounts` | `accounts:read` | Instance-admin UI/session or explicitly delegated integration key; cursor pagination, `limit`, `search`, `total`; never MCP |
| PATCH | `/api/v1/accounts/{id}` | `accounts:write` | Disable/enable with `If-Match`; `409 cannot_disable_self`, `422 last_instance_admin`; disabling revokes sessions atomically; never MCP |
| POST | `/api/v1/accounts/{id}/sessions/revoke` | `accounts:write` | Revoke all sessions with `If-Match`; does not disable the account; never MCP |
| GET | `/auth/oidc/start`, `/auth/oidc/callback` | public | OIDC redirect flow (outside `/api` by design) |

### Organisations, members, parties, dashboard, search

| Method | Path | Scope |
| --- | --- | --- |
| GET | `/api/v1/orgs` | `organisations:read` |
| POST | `/api/v1/orgs` | instance admin over HTTP; `organisations:write` through MCP (key direct/approval mode; no MCP `Idempotency-Key` channel) |
| GET / PATCH | `/api/v1/orgs/{orgId}` | `organisations:read` / `organisations:write` (update is also dispatched through MCP) |
| GET | `/api/v1/orgs/{orgId}/members` | `members:read` |
| POST | `/api/v1/orgs/{orgId}/members` | `members:write` (UI/API only) |
| PATCH / DELETE | `/api/v1/orgs/{orgId}/members/{id}` | `members:write` (UI/API only, `If-Match`) |
| GET / POST | `/api/v1/orgs/{orgId}/parties` | `parties:read` / `parties:write` |
| GET / PATCH | `/api/v1/orgs/{orgId}/parties/{id}` | `parties:read` / `parties:write` |
| GET | `/api/v1/dashboard` | `organisations:read` |
| GET | `/api/v1/search` | `organisations:read` |
| GET | `/api/v1/definitions`, `/api/v1/definitions/{id}` | `definitions:read` (`?lang=fr|en&search=…`) |
| GET | `/api/v1/events` | `events:read` (`?since=<cursor>&orgId=…`) |
| GET | `/api/v1/orgs/{orgId}/audit-events` | `audit:read` |

### Records (controller and processor)

Prefixes: `/api/v1/orgs/{orgId}/controller-records` and `…/processor-records`
(scopes `controller_records:*` / `processor_records:*`).

| Method | Path | Scope |
| --- | --- | --- |
| GET / POST | `{prefix}` | `:read` / `:write` |
| GET / PATCH / DELETE | `{prefix}/{id}` | `:read` / `:write` / `:write` (DELETE removes a **never-validated draft** only) |
| POST | `{prefix}/{id}/validate` | `:validate` (art. 30 required fields enforced) |
| POST | `{prefix}/{id}/close` | `:close` |
| POST | `{prefix}/{id}/review` | `:validate` — mark as human-reviewed (removes the « Validated via AI » badge, audited) |
| GET | `{prefix}/{id}/guidance` | `:read` |
| GET | `{prefix}/{id}/versions` | `:read` — all validated versions |
| GET | `{prefix}/{id}/export` | `exports:*` by format — single-record PDF |
| GET / PUT | `/api/v1/orgs/{orgId}/controller-records/{id}/dpia` (controller only) | `dpia_screening:read` / `:write` |

### Breaches, notifications, alerts

| Method | Path | Scope |
| --- | --- | --- |
| GET / POST | `/api/v1/orgs/{orgId}/breaches` | `breaches:read` / `breaches:write` |
| GET / PATCH | `/api/v1/orgs/{orgId}/breaches/{id}` | `breaches:read` / `breaches:write` (PATCH corrects with history) |
| GET | `…/breaches/{id}/guidance`, `…/breaches/{id}/events` | `breaches:read` |
| POST | `…/breaches/{id}/events` | `breaches:write` |
| POST | `…/breaches/{id}/close`, `…/breaches/{id}/reopen` | `breaches:close` (reopen with audited reason) |
| GET | `…/breaches/{id}/export` | `breaches:read` + `exports:*` by format |
| GET / POST | `…/breaches/{id}/notifications` | `cnil_notifications:prepare` |
| GET / PATCH | `/api/v1/orgs/{orgId}/notifications/{notificationId}` | `cnil_notifications:prepare` |
| POST | `…/notifications/{notificationId}/send` | `cnil_notifications:record` — records a **human-sent** notification |
| GET | `…/notifications/{notificationId}/export` | `exports:*` — French CNIL dossier PDF |
| GET / POST | `…/breaches/{id}/alerts` | `processor_alerts:prepare` |
| GET | `/api/v1/orgs/{orgId}/alerts/{alertId}` | `processor_alerts:prepare` |
| GET | `…/alerts/{alertId}/package` | `processor_alerts:prepare` — JSON `astree.processor-alert/v1` |
| POST | `…/alerts/{alertId}/send` | `processor_alerts:record` |
| GET | `…/alerts/{alertId}/export` | `exports:*` — alert PDF |

### Obligations, retention, imports, AI copy-paste

| Method | Path | Scope |
| --- | --- | --- |
| GET | `/api/v1/orgs/{orgId}/obligations` | `obligations:read` (computed, not stored) |
| POST | `…/obligations/{id}/override` | `obligations:override` (written justification, audited) |
| DELETE | `…/obligations/{id}/override` | `obligations:override` (`If-Match` required; withdraws the override, audited) |
| GET | `…/obligations/export` | `exports:*` by format — obligations report |
| GET | `/api/v1/orgs/{orgId}/retention/candidates` | `retention:read` |
| GET | `…/retention/erasures`, `…/retention/erasures/{erasureId}/export` | `retention:read` / `exports:pdf` — reports without erased content |
| POST | `/api/v1/orgs/{orgId}/imports/processor-alert` | `imports:write` — creates a pre-filled breach; controller awareness defaults to reception date (also wired in the breaches UI, `ImportAlertPanel`) |
| POST | `/api/v1/orgs/{orgId}/imports/organisation` | `imports:write` — complete organisation JSON, `mode: preview\|apply` (migration between instances) |
| POST | `/api/v1/orgs/{orgId}/imports/controller-records` | `imports:write` — CNIL spreadsheet (CSV/XLSX) preview then apply, as drafts with an error report |
| POST | `/api/v1/orgs/{orgId}/ai/prepare` | `definitions:read` — copy-paste package for an AI |
| POST | `/api/v1/orgs/{orgId}/ai/paste` | `imports:write` — strict AI JSON saved as a **draft**, never validated |

### Exports

| Method | Path | Scope |
| --- | --- | --- |
| GET | `/api/v1/orgs/{orgId}/exports/organisation` | `exports:json` — full organisation JSON (versioned schema) |
| GET | `/api/v1/orgs/{orgId}/exports/{kind}?format=pdf\|csv\|xlsx\|json&language=fr\|en` | `exports:*` by format; `kind` = `controller-records` or `processor-records` |

PDFs follow the brand charter (cover, article boxes, tabular figures) and end with
the SHA-256 fingerprint of the source data, the legal content version and the mention
« ne constitue pas un conseil juridique ».

### API keys, proposals, backups

| Method | Path | Scope | Notes |
| --- | --- | --- | --- |
| GET / POST | `/api/v1/keys` | `keys:manage` | Create returns the secret **once**; UI/API only |
| POST | `/api/v1/keys/{id}/revoke` | `keys:manage` | Immediate; UI/API only |
| GET | `/api/v1/proposals`, `/api/v1/proposals/{id}` | `proposals:read` | AI proposals (TTL 7 days, max 20 pending per key); **lists are isolated per Assistant IA key** |
| POST | `/api/v1/proposals/{id}/approve`, `…/reject` | `proposals:approve` | **Human** action, UI/API only; rejected if the data changed since (revision check) |
| GET | `/api/v1/backups`, `/api/v1/backups/{id}` | `backups:create` | Manifest metadata (SHA-256, size, schema version) |
| POST | `/api/v1/backups` | `backups:create` | Manual backup; **also available through MCP** (direct or human approval, `orgId` null, instance revision check) |
| POST | `/api/v1/backups/{id}/restore` | `backups:restore` | Integrity + schema checks, maintenance mode, API keys preserved; **forbidden through MCP** |

### MCP transport endpoints

Used by the stdio adapter (see [MCP.md](MCP.md)): `GET /api/v1/mcp/catalog`
(operations allowed by the key's scopes), `POST /api/v1/mcp/dispatch`,
`POST /api/v1/mcp/elicitation/{id}` (Assistant IA keys only).

## 5. Parity exceptions

The parity test tolerates only the declared set (also served at
`GET /api/v1/parity`); the full reasoning is recorded in
[docs/DECISIONS.md](DECISIONS.md):

| Action | UI | API | MCP |
| --- | --- | --- | --- |
| Instance settings read/update (`instance.get`, `instance.update`) | Yes | Yes | **Yes** — `organisations:read` / `organisations:write`, key mode; update requires `expectedRevision` |
| Organisation creation (`organisations.create`) | Yes | Yes | **Yes** — `organisations:write`, key mode; no MCP `Idempotency-Key` channel |
| Instance accounts (`accounts.*`) | Yes | Yes | **No** |
| Member writes (`members.create/update/delete`) | Yes | Yes | **No** |
| Key management (`keys.*`) | Yes | Yes | **No** |
| Proposal approve/reject | Yes | Yes | **No** (human only) |
| Backup restore (`backups.restore`) | Yes | Yes | **No** |
| Purge after retention | Yes | **No** | **No** |
| Organisation deletion | Yes | **No** | **No** |

> **Owner arbitration, 2026-12-19.** Instance MCP parity was aligned on SPEC using
> the existing organisation scopes and each key's direct/approval mode; no
> `instance:*` scope was created and HTTP guards were not changed. The UI warns
> that `organisations:write` has global effect for an Assistant IA key. Accepted
> limits: direct mode and elicitation auto-acceptance can reach global writes, and
> MCP has no `Idempotency-Key` channel. Account administration remains UI/API only.
> See [docs/DECISIONS.md](DECISIONS.md). Public auth endpoints (`auth.config`,
> `auth.me`, `auth.login`, `auth.logout`) are marked `parity: false` and excluded
> from the parity test entirely.

Purge and organisation deletion use loopback **internal UI routes**
(`POST /internal/ui/orgs/{orgId}/retention/purge` with confirmations `EFFACER` +
`CONFIRMED`; `POST /internal/ui/orgs/{orgId}/delete` with the organisation name +
`DELETE`), guarded for browsers, excluded from the OpenAPI document and the MCP
catalog; the public `/api/v1` routes for them return **404**.

## 6. Limits

From `src/shared/limits.ts` and `src/server/config.ts`:

| Limit | Value |
| --- | --- |
| Page size | 50 default, 100 max |
| JSON body / upload | 10 MiB / 10 MiB |
| Audit snapshot | 64 KiB (capped before/after snapshots) |
| Proposal TTL / pending per key | 7 days / 20 |
| Idempotency record TTL | 24 h |
| Rate limit | 120 requests / 60 s (configurable via `ASTREE_RATE_LIMIT_*`); login 10/min/IP |
| Export / import rows | 10 000 / 5 000 |
| Demo clock | `2028-04-15T10:00:00Z` (`ASTREE_DEMO=1`) |
| Content version | `2026.12.20-brand.1` |
| Schema version | 6 (migrations `001`–`006`; next free migration `007`) |

## 7. Examples

```sh
# Health and API metadata (no credential in default loopback mode)
curl -s http://127.0.0.1:4318/health
curl -s http://127.0.0.1:4318/api/v1/meta

# List organisations with an API key
curl -s -H "Authorization: Bearer $ASTREE_KEY" \
  http://127.0.0.1:4318/api/v1/orgs

# Team mode: sign in with LDAP, then use the session cookie
curl -s -X POST -H "Content-Type: application/json" \
  -H "Origin: https://astree.example.com" -H "X-Astree-Request: 1" \
  -d '{"provider":"ldap","username":"jdupont","password":"…"}' \
  -c cookies.txt https://astree.example.com/api/v1/auth/login
curl -s -b cookies.txt https://astree.example.com/api/v1/auth/me

# Create a party (idempotent), then read it back with its ETag
curl -s -X POST -H "Authorization: Bearer $ASTREE_KEY" \
  -H "Content-Type: application/json" -H "Idempotency-Key: $(uuidgen)" \
  -d '{"name":"Acme Hosting","types":["processor"],"country":"FR"}' \
  http://127.0.0.1:4318/api/v1/orgs/$ORG/parties

# Update with optimistic concurrency
curl -s -X PATCH -H "Authorization: Bearer $ASTREE_KEY" \
  -H "Content-Type: application/json" -H "If-Match: \"3\"" \
  -d '{"country":"BE"}' \
  http://127.0.0.1:4318/api/v1/orgs/$ORG/parties/$PARTY

# Event stream for integrations (polling; there are no webhooks)
curl -s -H "Authorization: Bearer $ASTREE_KEY" \
  "http://127.0.0.1:4318/api/v1/events?since=$CURSOR"
```

Browser-originated writes additionally need `Origin` (allowed origin) and
`X-Astree-Request: 1`; script clients using a Bearer key are exempt from the
anti-CSRF header check.
