-- SPEC §20: after a purge the audit keeps what (type and identifier), when and
-- who, never the erased content. audit_events and events stay append-only: no
-- row can be deleted and no other column can change. The only permitted update
-- empties the content columns of a row registered in content_redactions, which
-- itself requires a matching erasure report.
CREATE TABLE content_redactions (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  erasure_id TEXT NOT NULL REFERENCES erasures(id) ON DELETE RESTRICT,
  source TEXT NOT NULL CHECK (source IN ('audit', 'event')),
  source_id TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (source, source_id)
) STRICT;

CREATE TRIGGER content_redactions_no_update
BEFORE UPDATE ON content_redactions
BEGIN
  SELECT RAISE(ABORT, 'redactions_append_only');
END;

CREATE TRIGGER content_redactions_no_delete
BEFORE DELETE ON content_redactions
BEGIN
  SELECT RAISE(ABORT, 'redactions_append_only');
END;

DROP TRIGGER audit_events_no_update;
CREATE TRIGGER audit_events_no_update
BEFORE UPDATE ON audit_events
WHEN NOT (
  NEW.before_json IS NULL AND NEW.after_json IS NULL
  AND NEW.id IS OLD.id AND NEW.org_id IS OLD.org_id
  AND NEW.entity_type IS OLD.entity_type AND NEW.entity_id IS OLD.entity_id
  AND NEW.action IS OLD.action AND NEW.at_utc IS OLD.at_utc
  AND NEW.source IS OLD.source AND NEW.actor IS OLD.actor
  AND NEW.api_key_id IS OLD.api_key_id AND NEW.mcp_client IS OLD.mcp_client
  AND NEW.revision IS OLD.revision AND NEW.created_at IS OLD.created_at
  AND NEW.updated_at IS OLD.updated_at
  AND EXISTS (
    SELECT 1 FROM content_redactions r
    WHERE r.source = 'audit' AND r.source_id = OLD.id AND r.org_id = OLD.org_id
  )
)
BEGIN
  SELECT RAISE(ABORT, 'audit_append_only');
END;

DROP TRIGGER events_no_update;
CREATE TRIGGER events_no_update
BEFORE UPDATE ON events
WHEN NOT (
  NEW.payload_json = '{}'
  AND NEW.seq IS OLD.seq AND NEW.id IS OLD.id AND NEW.org_id IS OLD.org_id
  AND NEW.type IS OLD.type AND NEW.at_utc IS OLD.at_utc
  AND NEW.subject_id IS OLD.subject_id AND NEW.created_at IS OLD.created_at
  AND EXISTS (
    SELECT 1 FROM content_redactions r
    WHERE r.source = 'event' AND r.source_id = OLD.id AND r.org_id = OLD.org_id
  )
)
BEGIN
  SELECT RAISE(ABORT, 'events_append_only');
END;
