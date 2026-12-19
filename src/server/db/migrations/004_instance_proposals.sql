-- Instance-level MCP writes (for example backups.create) need human approval
-- without pretending that they belong to one organisation. Rebuild the table
-- so org_id is nullable; organisation proposals keep their existing FK behavior.
ALTER TABLE proposals RENAME TO proposals_v3;

CREATE TABLE proposals (
  id TEXT PRIMARY KEY,
  org_id TEXT REFERENCES organisations(id) ON DELETE CASCADE,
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
  arguments_json TEXT NOT NULL DEFAULT '{}',
  result_json TEXT,
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

INSERT INTO proposals (
  id, org_id, key_id, scope, operation, summary, diff_json, warnings_json,
  base_revision, location, state, expires_at, arguments_hash, arguments_json,
  result_json, revision, created_at, updated_at
)
SELECT
  id, org_id, key_id, scope, operation, summary, diff_json, warnings_json,
  base_revision, location, state, expires_at, arguments_hash, arguments_json,
  result_json, revision, created_at, updated_at
FROM proposals_v3;

DROP TABLE proposals_v3;
CREATE INDEX idx_proposals_key_state ON proposals(key_id, state);
