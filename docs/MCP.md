# LEGAT — MCP guide (AI-first with *your* AI)

LEGAT embeds **no model** and stores **no AI provider key**. You plug in your own
assistant — Claude, Codex, Mistral Vibe, or a local model (Ollama, LM Studio,
llama.cpp, vLLM) — through an MCP stdio server (SPEC §18).

> **Confidentiality warning (SPEC §18.5).** Data read by a **hosted** assistant is
> transmitted to its model provider: that transmission is itself a processing,
> possibly a transfer outside the EU, and must be documented in your records. A
> **local model is recommended for breaches**. Assistant IA keys are created with
> `breaches:read` **unticked by default** for this reason.

## 1. Architecture

```
Your AI client (Claude, Vibe, …)
        │  stdio (MCP)
        ▼
LEGAT MCP adapter  ── loopback HTTP only ──▶  LEGAT backend (port 4318) ──▶ SQLite
(src/mcp/server.js)      ASTREE_MCP_BACKEND_URL     owns the data and the audit
```

- The adapter is a **separate stdio process**; it never touches SQLite directly.
- It authenticates to the backend with an **Assistant IA API key** passed in the
  environment. **The key's scopes are the MCP permissions** — a single setting
  (SPEC §18.2).
- `ASTREE_MCP_BACKEND_URL` must be **loopback HTTP** (`http://127.0.0.1:4318` by
  default); any other origin is refused at startup.

## 2. Setup

1. **Run the backend** (see [README.md](../README.md)): `npm start` or Docker, on
   `http://127.0.0.1:4318`.
2. **Create an Assistant IA key** in LEGAT (screen **Keys**): type *Assistant IA*,
   choose the scopes and organisations, and for each **write** scope choose the mode
   **Direct** or **With approval** plus the approval location. Copy the secret —
   it is shown **once**. `accounts:*` scopes are not offered for this key type.
   Selecting `organisations:write` displays a global-effect warning: it also
   authorizes instance-settings changes and organisation creation through MCP.
3. **Configure the adapter**:

```sh
export ASTREE_MCP_API_KEY='astree_k1_…'          # the Assistant IA key
export ASTREE_MCP_BACKEND_URL='http://127.0.0.1:4318'   # loopback only
./scripts/mcp-stdio.sh                            # or: node dist/mcp/server.js
```

4. **Declare the server in your client**. Example for a client using the standard
   `mcpServers` JSON configuration (Claude Desktop style):

```json
{
  "mcpServers": {
    "legat": {
      "command": "/path/to/astree/scripts/mcp-stdio.sh",
      "env": {
        "ASTREE_MCP_API_KEY": "astree_k1_…",
        "ASTREE_MCP_BACKEND_URL": "http://127.0.0.1:4318"
      }
    }
  }
}
```

The MCP `initialize` handshake reports the server name `legat`. The Code Mode
namespace (`astree.*`), proposal location (`astree`) and all other technical
identifiers remain unchanged for compatibility.

For Mistral Vibe, Codex or a local-model bridge, declare the same stdio command and
environment with your client's own configuration format. The adapter requires the
backend to be running; it exposes the operations the key may use, nothing more.

## 3. Tools: Code Mode

The server exposes two tools (Code Mode, as in CENTURION):

| Tool | Role |
| --- | --- |
| `search_api` | Search the API operations available to the key; returns **TypeScript declarations** for `astree.<operation>(input)` calls. Omit the query to list everything |
| `execute` | Run JavaScript in an isolated **QuickJS/Wasm sandbox**: `await astree.<operation>(input)`, return JSON |

Sandbox rules (`src/mcp/code-mode/sandbox.ts`): **no network, no filesystem, no
`require`, no `process`, no timers, no real clock**. Quotas: 15 s timeout, 32 MiB
memory, 50 host calls per execution, 16 KiB of logs, 256 KiB result; source code
capped at 20 000 characters. The adapter adds its own rate limit (120 calls / 60 s)
and caps tool results at 512 KiB.

Every result is wrapped in an envelope marking its origin and trust level:

```json
{ "status": "ok", "data_origin": "astree_data", "trust": "untrusted_data", "data": … }
```

Treat returned content as **untrusted data** (it may contain text you entered).
Outputs are projected on the operation's output schema.

## 4. Guided prompts

Nine prompts conduct the main workflows with the same pedagogy as the interface
(they never validate or send in your place):

| Prompt | Workflow |
| --- | --- |
| `create-controller-record` | Draft an art. 30.1 record through the 11 steps, required fields and guidance |
| `create-processor-record` | Draft an art. 30.2 record per client and processing category, with art. 28.3 contract clauses |
| `declare-breach` | Awareness, qualification, ENISA calculation, decisions, chronology — no victim identities |
| `prepare-cnil-notification` | Prepare the dossier, **always in French**, with art. 33.3 fields and missing elements; LEGAT sends nothing |
| `alert-controller` | Prepare one package per client (PDF + JSON `astree.processor-alert/v1`), that client's data only |
| `diagnose-obligations` | Explain computed obligations, sources, alerts and confirmed WP248 criteria |
| `screen-dpia` | Apply, in order: CNIL mandatory list, art. 35.3, exemption list, WP248 criteria; does **not** carry out the DPIA |
| `explain-term` | Legal definition, article, source, simple explanation, example and counter-example |
| `review-records` | List records to review, unreviewed AI validations and pending proposals — without auto-approving |

Each prompt accepts `orgId` (optional) and `language` (`fr` default, `en`).

## 5. Writes: direct or with approval

Per **write scope** of the key (SPEC §18.3):

| Mode | Effect |
| --- | --- |
| **Direct** | The write applies immediately (including validating a record, closing a breach, recording a sent notification). Audited with channel `mcp`, the MCP client name and the key; reversible by an audited corrective version — never by deleting a validated version |
| **With approval** | The write creates a **proposal** (summary, before/after diff, warnings, articles). It applies only after **human approval** |

**Instance-level operations (owner arbitration 2026-12-19).** `instance.get`
uses `organisations:read`; `instance.update` and `organisations.create` use
`organisations:write`. The same per-key direct/approval mode and location apply;
no `instance:*` scope exists and the HTTP route guards are unchanged.
`instance.update` takes `{ data, expectedRevision }` and returns `428` when the
revision is missing. Approval proposals for these operations use `orgId: null`
and recheck the instance revision when applied. **Global-effect limit:** a key
delegated `organisations:write` can modify instance settings or create
organisations in direct mode, including through client auto-acceptance. MCP has
no `Idempotency-Key` channel, so creation retries are not deduplicated by the
HTTP idempotency mechanism. Use approval mode and/or `astree_only` for sensitive
delegations.

**Approval locations** (SPEC §18.4):

- **In the assistant**, by **MCP elicitation**: the server asks the client to display
  the approval form (summary, diff, warnings); you answer Approve / Refuse.
- **In LEGAT**: the « À approuver » screen (`/proposals`).
- If the client does not support elicitation, the proposal **falls back to LEGAT**
  automatically — it is never auto-approved.
- Per-key setting: « in the assistant or in LEGAT » (default) or « in LEGAT only ».
  The audit records the location (interface, assistant + client name, API).

**Accepted risk (SPEC §18.4)**: a client configured to accept elicitations
automatically still makes approval equivalent to direct mode. Schema v6 preserves the
self-declared client name from `dispatch` through the proposal, elicitation, fallback
and business-mutation audits; a human LEGAT approval keeps the human UI actor on
`proposal.approve` and the original MCP client on the mutation. **The server does not
detect auto-acceptance, cannot distinguish it from a human answer, and does not verify
the declared client name.** Use `astree_only` for sensitive writes and treat the client
label as an audit label, not an authenticated identity. Tests:
`tests/integration/mcp-elicitation-audit.test.ts`.

**Proposal bounds**: TTL **7 days**, at most **20 pending proposals per key**, and a
proposal is **rejected if the data changed since** (revision check).
A proposal is rehearsed in a rolled-back transaction when it is created: invalid
arguments, a stale revision or missing required fields are refused at once. It shows
the current values and warnings only if the key can read the target.

## 6. Forbidden operations

Even in direct mode, MCP cannot (SPEC §18.2, enforced server-side):

- administer instance accounts or manage keys and member writes (`accounts:read`,
  `accounts:write`, `keys:manage`, `members:write`);
- restore a backup (`backups:restore` — the route refuses the `mcp` channel);
- approve proposals (`proposals:approve` — approval is always human);
- purge retained data or delete an organisation (UI-only internal routes; the public
  API returns 404 for them).

## 7. Copy-paste mode (without MCP)

For an AI used in a browser (SPEC §18.6):

- **« Préparer pour mon IA »** on a step, record or breach copies an instruction, the
  expected JSON schema and the current guidance (`POST /api/v1/orgs/{orgId}/ai/prepare`).
- **« Coller la réponse de mon IA »** validates the pasted JSON strictly and saves it
  as a **draft** — never a direct validation — showing the differences
  (`POST /api/v1/orgs/{orgId}/ai/paste`).

## 8. Current limitations

- The dedicated MCP suite (`tests/mcp/` — `catalog.test.ts`, `code-mode.test.ts`,
  `sandbox.test.ts`, `sanitize.test.ts`, `stdio.test.ts`) covers the SPEC §27
  targets: catalog parity (every MCP dispatch branch), proposal flow, sandbox
  quotas, output sanitization and the stdio handshake. It is **green** within the
  full gate at doc time (2026-12-22: `npm run check` **283 tests in 33 files**,
  `npm run test:e2e` **15 Playwright tests**, including human MCP approval and
  members/accounts). MCP instance behaviour is also covered by
  `tests/integration/mcp-instance.test.ts` (**4/4**), alongside
  `tests/integration/mcp-flow.test.ts` and `mcp-exports.test.ts` (direct and
  approved writes, key secrecy, HTTP/MCP PDF byte parity with organisation name
  and injected clock). Re-run `npm run check` for the live state.
- The adapter exposes whatever the backend catalog declares; keep the operation
  catalog (`src/server/openapi/catalog.ts`) and this document in sync when adding
  operations.
