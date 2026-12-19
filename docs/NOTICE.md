# ASTRÉE MS CONSULTING — Notice

*Tour of the screens and everyday usage. A printable, styled version of this notice
is available in [`notice.html`](notice.html). Interface and documents exist in French
and English; this notice is written in English, legal terms keep their French names
as shown in the interface.*

> **Not legal advice.** ASTRÉE MS helps you document your processing and prepare your
> decisions. It never sends anything for you and never replaces a human decision.
> *Ne constitue pas un conseil juridique.*

**Reference captures:** see the [README gallery](../README.md#captures) for selected
screens and [VERIFICATION.md](VERIFICATION.md) for the complete 78-PNG local campaign,
rendering-engine check and SHA-256 manifest validation. All shown data is fictitious.

## 1. What ASTRÉE MS is for

ASTRÉE MS keeps the GDPR records of your organisation(s) and tells you which obligations
apply, **explaining every answer**. Each field shows four layers, always visible:

1. **A simple question** — « Why do you collect this data? »
2. **The exact legal term and its source** — *Finalité du traitement*, art. 30.1.b,
   with the article extract.
3. **An explanation** — what the law expects, an example, a counter-example, frequent
   mistakes.
4. **A check** — a warning or a block, with the rule and the article.

There is no « expert mode » that hides the technique. Underlined terms open the
**Definitions** glossary (legal definition quoted word for word, article, source,
simple explanation, example and counter-example).

## 2. First launch

At the first start, one question:

> Are you a DPO or GDPR referent of **a single organisation**, or of **several**
> (external DPO, shared DPO, firm)?

- **Single organisation**: no selector, the simplest interface.
- **Several organisations**: an organisation selector in the header, a cross-organisation
  dashboard, and data strictly partitioned per organisation (records, breaches,
  exports, audit).

You can switch from one to several at any time. Going back to one is only possible
when a single organisation remains. Every API and MCP call names an organisation
(`/api/v1/orgs/{orgId}/…`), even in single-organisation mode.

Then fill in **Mon organisation** once per organisation: identity, public-body status,
EU establishment, workforce band, role(s) (controller, processor, both), default export
language, DPO (designated, voluntary or mandatory, internal/external, CNIL declaration
details), EU representative if applicable, and the breach contact point. **Parties**
(processors, sub-processors, clients, recipients, joint controllers) form a shared
reference book with contract references and contractual alert delays.

## 3. The screens

Navigation: **ASTRÉE MS · Dashboard · Registers (Controller, Processor) · Breaches ·
Obligations · Definitions** · organisation selector · FR/EN · profile.

| Screen | What you do there |
| --- | --- |
| **Dashboard** | Open breaches with countdowns (72 h CNIL, client contractual delays), uncovered obligations, records to review, records « validated by AI, not reviewed », DPIAs needed but not referenced, pending AI proposals, API keys expiring within 30 days, items that can be erased, register completeness |
| **Registers → Controller** (art. 30.1) | One record per processing operation, 11 steps, completeness gauge, free navigation, draft saved at any time |
| **Registers → Processor** (art. 30.2) | One record per controller client and per category of processing carried out for them |
| **Breaches** (art. 33–34) | One breach with two facets (controller / processor), ENISA severity assessment, decisions, chronology |
| **Obligations** | Computed diagnosis: DPO, representative, registers, DPIA, contracts, transfers… each with its reasoning |
| **Definitions** | Searchable glossary, linked from every underlined term |
| **Search** | Records, breaches, parties, definitions — partitioned by organisation and rights |
| **Keys** | API key creation, revocation, expiry |
| **Proposals (« À approuver »)** | AI writes waiting for human approval |
| **Retention** | Items whose retention period has elapsed, manual purge with double confirmation |
| **Settings / Organisation** | Profile, members, retention settings, instance mode |

## 4. Everyday workflows

### 4.1 Create and validate a controller record

One step per screen; save as **draft** at any time. To **validate**, the art. 30
required fields must be complete (name, ≥ 1 purpose, ≥ 1 data category, ≥ 1 recipient
or « none », ≥ 1 retention period — « unlimited » is refused, ≥ 1 security measure,
art. 9.2 condition when sensitive data, guarantee for transfers outside the EU).

- Editing a validated record opens a **revision draft**; the validated version remains
  the register's reference until the revision is validated. All validated versions
  stay readable.
- **Review date** is mandatory, defaulting to validation + 1 year. Past due, the
  record shows **« À réviser »**.
- Closing a record archives it; it is never deleted before the end of retention.

Pedagogical checks warn without blocking (vague purpose, consent as the legal basis
for employee data, legitimate interest not described, processor without a referenced
contract…). Each warning shows its message, rule, article and a link to the definition.

**« Validated via AI » badge.** When a validation comes from an Assistant IA key in
direct mode, the record carries the badge and the dashboard lists it under « validated
by AI, not reviewed ». A human review (button **« Marquer comme relue »**) removes the
badge and is audited.

### 4.2 Screen a processing for DPIA (art. 35)

ASTRÉE MS **does not carry out DPIAs**. For each controller record it computes a
conclusion with its trace, in order: CNIL mandatory list → art. 35.3 cases → CNIL
exemption list → the nine WP248 criteria (≥ 2 criteria → *Necessary*; 1 → *To
assess*; 0 → *Not required a priori*). Criteria are pre-checked from the record's
answers, then confirmed by you. If a DPIA is necessary, record its reference and date;
a declared **high residual risk** reminds you of the **prior consultation of the CNIL**
(art. 36) before implementation.

### 4.3 Declare a breach

1. **Awareness**: date and time of awareness (stored UTC, displayed in your timezone),
   detection mode, start/end. Controller facet: **72 real hours** countdown (art. 33.1),
   robust to daylight-saving changes. Processor facet: countdown on each client's
   contractual delay; failing that, a reminder « without undue delay » (art. 33.2) —
   a processor never notifies the CNIL.
2. **Qualification**: nature (confidentiality, integrity, availability), circumstances,
   origin, processes affected, approximate numbers. **Minimisation reminder**: never
   type victims' identities — categories and numbers only.
3. **Severity (ENISA method)**: `SE = DPC × EI + CB`, with the data-processing context
   score, the identification-ease factor and the circumstances bonus, each explained.
   Flags shown without changing the score: **more than 100 people**, **unintelligible
   data** (strong encryption, key not compromised → art. 34.3.a exception). The level
   is an aid: you may correct it with a written justification. The method predates the
   GDPR and its scores have no legal scope; ASTRÉE MS says so.
4. **Decisions** (controller facet), each with a suggestion and a mandatory
   justification: **notify the CNIL** (suggested from *Medium*; not notifying requires
   explaining why the breach is « unlikely to result in a risk »; past 72 h, the reason
   for the delay is mandatory) and **communicate to people** (suggested from *High*,
   art. 34.1; art. 34.3 exceptions chosen explicitly).
5. **Follow-up**: timestamped chronology, measures taken and planned, notifications
   and alerts recorded, communication to people. Status **Open → Closed** (date and
   reason); reopening is possible and audited. A breach is **never deleted** before
   the end of its retention; corrections are historised.

### 4.4 Prepare the CNIL notification (controller facet)

The « Notification CNIL » tab of the breach, **always in French** (the CNIL form is
French). Pre-filled from the breach, the profile (DPO, contact) and the processes
affected. It covers the mandatory art. 33.3 base (nature, categories and approximate
numbers, DPO/contact, likely consequences, measures) and the complementary CNIL form
fields (type: initial / complementary / complete, dates, one-stop-shop explanation,
reason for delay…).

- A **« ready to notify »** gauge lists missing fields.
- **« Copy »** button per block to paste into the CNIL online service; **PDF** of the
  dossier.
- After sending: record the date/time, type and CNIL notification number. Complementary
  notifications chain to the initial one, each with its versioned dossier.

**ASTRÉE MS sends nothing**: it prepares, you notify.

### 4.5 Alert a controller (processor facet)

One **alert package per affected client**, containing **only that client's data** (no
cross-client disclosure): processor identity and follow-up contact, processes and
contract concerned, awareness date/time, description, categories and approximate
numbers **for this client**, likely consequences, measures, sub-processors involved,
unknown elements and the date of the next complement.

- Formats: **PDF in the client's language** (FR or EN) and structured **JSON**
  (`astree.processor-alert/v1`).
- Follow-up per client: sent date, means, acknowledgement, versioned complements.
- **Import on the controller side**: the breaches screen embeds an **import panel**
  (`ImportAlertPanel`) — paste or upload a package JSON and it creates a pre-filled
  breach (controller facet); the same operation exists in the API
  (`POST /api/v1/orgs/{orgId}/imports/processor-alert`) and is covered by E2E. The
  controller's awareness defaults to the **alert reception date** (editable) — their
  72 h start then. ASTRÉE MS explains why: a controller is deemed aware when its
  processor informs it.

### 4.6 Diagnose obligations

Computed from the profile and the records, re-evaluated at each change. Each obligation
shows **Applicable / Not applicable / To verify** with its reasoning. You may force
« Not applicable » with a written justification (audited). Covered: DPO designation
(art. 37.1) and CNIL declaration (art. 37.7), EU representative (art. 27), registers
(art. 30, with the art. 30.5 explanation), DPIA (art. 35), prior consultation
(art. 36), processor contracts (art. 28.3), joint-controller agreements (art. 26),
information of people (art. 13–14), rights procedure (art. 12–22), transfers
(art. 44–49), breaches (art. 33–34).

### 4.7 Work with your AI

Two ways, described in detail in [MCP.md](MCP.md):

- **MCP**: plug your assistant (Claude, Codex, Mistral Vibe, local model). Each write
  scope of the key is **Direct** or **With approval**; approvals happen in the
  assistant (MCP elicitation) or in ASTRÉE MS (« À approuver » screen).
- **Copy-paste**: button **« Préparer pour mon IA »** copies an instruction, the
  expected JSON schema and the current guidance; zone **« Coller la réponse de mon
  IA »** validates the JSON strictly and saves it as a **draft** (never validated
  directly), showing the differences.

> **Confidentiality warning**: data read by a hosted assistant is transmitted to its
> model provider — itself a processing, possibly a transfer, to document. A local
> model is recommended for breaches.

### 4.8 API keys

Create keys of type **Integration** (scripts, third-party tools) or **Assistant IA**
(MCP connection), with granular scopes (`domain:action`), restricted organisations and
an expiry (**default 1 year, maximum 1 year** — no key without expiry). The key is
**shown once**; afterwards only the prefix and last 4 characters remain visible
(`astree_k1_7Fq…9xQ2`). Revocation is immediate; expiration alerts appear at D-30 and
D-7. Assistant IA keys cannot hold `keys:manage`, `members:write`, `backups:restore`
or `proposals:approve`, and `breaches:read` is unticked by default at creation. For
each write scope you also choose the **approval location**: « in the assistant or in
ASTRÉE MS » (`assistant_or_astree`, default) or « in ASTRÉE MS only » (`astree_only`).

### 4.9 Retention and erasure

Default retention: **5 years after closure** (closed controller/processor records,
closed breaches), editable per organisation. Once the period has elapsed, the
dashboard shows « N items can be erased ». **Erasure is never automatic**: only a
button in the interface, double confirmation, organisation administrator — **neither
API nor MCP**. Before the deadline, nothing can be erased through any channel. The
audit keeps what (type and identifier), when and who, without the erased content; an
erasure report (PDF) is produced.

### 4.10 Backups

**Automatic backups** run at startup then every 24 h by default
(`ASTREE_BACKUP_INTERVAL_MS`), keeping the newest 12 (`ASTREE_BACKUP_RETENTION`).
Manual backups from the interface or the API (`backups:create`); restore
(`backups:restore`) is framed: integrity and schema checks, maintenance mode during
the restore, API keys preserved, pre-restore copy kept. Backups are **not encrypted
by the application**: encrypt the disk or the volume. See
[MAINTENANCE.md](MAINTENANCE.md).

### 4.11 Team sign-in and members (LDAP/OIDC)

When the instance is configured with `ASTREE_AUTH_PROVIDERS` (see
[AUTH.md](AUTH.md)), people sign in with their directory account (LDAP password or
an OIDC provider button) instead of the default no-login mode. Each organisation
then has **members** with a role — Reader, Writer, Validator, Organisation
administrator — managed by the organisation administrator (screen **Organisation →
Members**). Your rights are evaluated **per organisation**: being administrator of
one client organisation gives you no rights in another. Instance administrators are
designated by the `ASTREE_INSTANCE_ADMINS` allowlist. Sessions expire after 8 h of
inactivity by default; role changes apply immediately, without re-login.

## 5. Languages

Interface FR/EN (header selector and per-user choice, remembered by the browser).
GDPR texts in their official FR and EN versions; CNIL lists and repositories in
original French and English version, each with its source link. Exports use the
chosen language, **except the CNIL notification dossier, always in French**. API
error messages follow `Accept-Language`.

## 6. Limits to keep in mind

- ASTRÉE MS **prepares, it does not send** (CNIL, people, clients).
- ASTRÉE MS **does not carry out DPIAs**; it indicates when one is necessary.
- Severity scores and obligation conclusions are **decision aids**, never legal
  conclusions; the tool says so and shows its sources.
- Legal content is versioned and counter-verified before each release; the current
  verification status is public in [CONTENT.md](CONTENT.md) — some sources are
  still `unverified` or `pending_human_review` at doc time.
- Backups are **not encrypted by the application**: encrypt the disk or volume.
- This is a **pre-release** (`0.1.0`): no tag, release or published image yet;
  first public release planned as `1.0.0` after stop point A.
