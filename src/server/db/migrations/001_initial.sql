PRAGMA foreign_keys = ON;

CREATE TABLE instance_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  mode TEXT NOT NULL CHECK (mode IN ('single', 'multiple')),
  language TEXT NOT NULL CHECK (language IN ('fr', 'en')),
  onboarded INTEGER NOT NULL DEFAULT 0 CHECK (onboarded IN (0, 1)),
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE organisations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  siren TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT '',
  sector TEXT NOT NULL DEFAULT '',
  public_body INTEGER NOT NULL DEFAULT 0 CHECK (public_body IN (0, 1)),
  established_in_eu INTEGER NOT NULL DEFAULT 1 CHECK (established_in_eu IN (0, 1)),
  targets_people_in_eu INTEGER NOT NULL DEFAULT 0 CHECK (targets_people_in_eu IN (0, 1)),
  workforce_band TEXT NOT NULL DEFAULT 'unknown',
  roles_json TEXT NOT NULL DEFAULT '["controller"]',
  export_language TEXT NOT NULL DEFAULT 'fr' CHECK (export_language IN ('fr', 'en')),
  dpo_json TEXT NOT NULL DEFAULT '{}',
  representative_json TEXT NOT NULL DEFAULT '{}',
  breach_contact TEXT NOT NULL DEFAULT '',
  retention_years INTEGER NOT NULL DEFAULT 5 CHECK (retention_years BETWEEN 1 AND 50),
  timezone TEXT NOT NULL DEFAULT 'Europe/Paris',
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  subject TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  email TEXT,
  provider TEXT NOT NULL DEFAULT 'local',
  disabled INTEGER NOT NULL DEFAULT 0 CHECK (disabled IN (0, 1)),
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE memberships (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('reader', 'writer', 'validator', 'org_admin')),
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (org_id, user_id)
) STRICT;

CREATE TABLE api_keys (
  id TEXT PRIMARY KEY,
  org_id TEXT,
  label TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('integration', 'assistant_ai')),
  key_hash TEXT NOT NULL UNIQUE,
  prefix TEXT NOT NULL,
  last_four TEXT NOT NULL,
  scopes_json TEXT NOT NULL,
  org_ids_json TEXT NOT NULL,
  modes_json TEXT NOT NULL DEFAULT '[]',
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  last_used_at TEXT,
  created_by TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE parties (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  types_json TEXT NOT NULL,
  data_json TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE controller_records (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('draft', 'validated', 'revision', 'to_review', 'closed')),
  version INTEGER NOT NULL DEFAULT 1,
  current_validated_version INTEGER,
  data_json TEXT NOT NULL,
  validated_data_json TEXT,
  ai_validated INTEGER NOT NULL DEFAULT 0 CHECK (ai_validated IN (0, 1)),
  human_reviewed INTEGER NOT NULL DEFAULT 0 CHECK (human_reviewed IN (0, 1)),
  review_date TEXT,
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE controller_record_versions (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  record_id TEXT NOT NULL REFERENCES controller_records(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  data_json TEXT NOT NULL,
  validated_at TEXT NOT NULL,
  validated_by TEXT NOT NULL,
  ai_validated INTEGER NOT NULL DEFAULT 0 CHECK (ai_validated IN (0, 1)),
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (record_id, version)
) STRICT;

CREATE TABLE processor_records (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('draft', 'validated', 'revision', 'to_review', 'closed')),
  version INTEGER NOT NULL DEFAULT 1,
  current_validated_version INTEGER,
  data_json TEXT NOT NULL,
  validated_data_json TEXT,
  ai_validated INTEGER NOT NULL DEFAULT 0 CHECK (ai_validated IN (0, 1)),
  human_reviewed INTEGER NOT NULL DEFAULT 0 CHECK (human_reviewed IN (0, 1)),
  review_date TEXT,
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE processor_record_versions (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  record_id TEXT NOT NULL REFERENCES processor_records(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  data_json TEXT NOT NULL,
  validated_at TEXT NOT NULL,
  validated_by TEXT NOT NULL,
  ai_validated INTEGER NOT NULL DEFAULT 0 CHECK (ai_validated IN (0, 1)),
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (record_id, version)
) STRICT;

CREATE TABLE dpia_screenings (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  record_id TEXT NOT NULL REFERENCES controller_records(id) ON DELETE CASCADE,
  input_json TEXT NOT NULL,
  conclusion TEXT NOT NULL,
  trace_json TEXT NOT NULL,
  content_version TEXT NOT NULL,
  confirmed INTEGER NOT NULL DEFAULT 0 CHECK (confirmed IN (0, 1)),
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (record_id)
) STRICT;

CREATE TABLE breaches (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  data_json TEXT NOT NULL,
  evaluation_json TEXT,
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE breach_events (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  breach_id TEXT NOT NULL REFERENCES breaches(id) ON DELETE CASCADE,
  at_utc TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'manual',
  label TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE cnil_notifications (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  breach_id TEXT NOT NULL REFERENCES breaches(id) ON DELETE CASCADE,
  parent_id TEXT REFERENCES cnil_notifications(id) ON DELETE RESTRICT,
  type TEXT NOT NULL CHECK (type IN ('initial', 'complementary', 'complete')),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'ready', 'sent')),
  data_json TEXT NOT NULL,
  sent_at TEXT,
  cnil_number TEXT,
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE processor_alerts (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  breach_id TEXT NOT NULL REFERENCES breaches(id) ON DELETE CASCADE,
  client_id TEXT NOT NULL REFERENCES parties(id) ON DELETE RESTRICT,
  language TEXT NOT NULL CHECK (language IN ('fr', 'en')),
  version INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'ready', 'sent')),
  content_json TEXT NOT NULL,
  sent_at TEXT,
  send_method TEXT,
  acknowledgement_at TEXT,
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (breach_id, client_id, version)
) STRICT;

CREATE TABLE obligation_overrides (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  obligation TEXT NOT NULL,
  justification TEXT NOT NULL,
  author TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (org_id, obligation)
) STRICT;

CREATE TABLE proposals (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  key_id TEXT NOT NULL REFERENCES api_keys(id) ON DELETE RESTRICT,
  scope TEXT NOT NULL,
  operation TEXT NOT NULL,
  summary TEXT NOT NULL,
  diff_json TEXT NOT NULL,
  warnings_json TEXT NOT NULL DEFAULT '[]',
  base_revision INTEGER NOT NULL,
  location TEXT NOT NULL CHECK (location IN ('assistant', 'astree')),
  state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'applied', 'rejected', 'expired')),
  expires_at TEXT NOT NULL,
  arguments_hash TEXT NOT NULL,
  result_json TEXT,
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE audit_events (
  id TEXT PRIMARY KEY,
  org_id TEXT,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  action TEXT NOT NULL,
  at_utc TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('api', 'mcp', 'import', 'system', 'ui')),
  actor TEXT,
  api_key_id TEXT,
  mcp_client TEXT,
  before_json TEXT,
  after_json TEXT,
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TRIGGER audit_events_no_update
BEFORE UPDATE ON audit_events
BEGIN
  SELECT RAISE(ABORT, 'audit_append_only');
END;

CREATE TRIGGER audit_events_no_delete
BEFORE DELETE ON audit_events
BEGIN
  SELECT RAISE(ABORT, 'audit_append_only');
END;

CREATE TABLE events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  org_id TEXT,
  type TEXT NOT NULL,
  at_utc TEXT NOT NULL,
  subject_id TEXT,
  payload_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
) STRICT;

CREATE TRIGGER events_no_update
BEFORE UPDATE ON events
BEGIN
  SELECT RAISE(ABORT, 'events_append_only');
END;

CREATE TRIGGER events_no_delete
BEFORE DELETE ON events
BEGIN
  SELECT RAISE(ABORT, 'events_append_only');
END;

CREATE TABLE erasures (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  at_utc TEXT NOT NULL,
  actor TEXT NOT NULL,
  pv_sha256 TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE content_versions (
  id TEXT PRIMARY KEY,
  version TEXT NOT NULL UNIQUE,
  published_at TEXT NOT NULL,
  source_count INTEGER NOT NULL,
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE idempotency_keys (
  key TEXT NOT NULL,
  org_id TEXT NOT NULL,
  operation TEXT NOT NULL,
  response_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (key, org_id, operation)
) STRICT;

CREATE INDEX idx_parties_org ON parties(org_id, name);
CREATE INDEX idx_controller_org ON controller_records(org_id, status, updated_at);
CREATE INDEX idx_processor_org ON processor_records(org_id, status, updated_at);
CREATE INDEX idx_breaches_org ON breaches(org_id, status, updated_at);
CREATE INDEX idx_audit_org ON audit_events(org_id, at_utc, id);
CREATE INDEX idx_events_org_seq ON events(org_id, seq);
CREATE INDEX idx_proposals_key_state ON proposals(key_id, state);
CREATE INDEX idx_keys_expiry ON api_keys(expires_at);
