-- Absolute session lifetime (hardening follow-up to 003_auth.sql).
--
-- Sessions now expire at min(idle_expires_at, absolute_expires_at): the sliding
-- idle expiry can no longer keep a session alive forever. New sessions store
-- absolute_expires_at = created_at + ASTREE_SESSION_ABSOLUTE_MS (default 12 h).
--
-- Backfill for existing sessions (deterministic): absolute_expires_at =
-- created_at + 12 hours, matching the default absolute TTL. Sessions whose
-- backfilled absolute expiry is already in the past are deleted by the normal
-- expiry check on their next resolution.
--
-- The table is rebuilt (same pattern as 004_instance_proposals.sql) so the new
-- NOT NULL column carries no bogus default.
ALTER TABLE auth_sessions RENAME TO auth_sessions_v4;

CREATE TABLE auth_sessions (
  id_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  idle_expires_at TEXT NOT NULL,
  absolute_expires_at TEXT NOT NULL,
  user_agent TEXT NOT NULL DEFAULT '',
  revision INTEGER NOT NULL DEFAULT 1
) STRICT;

INSERT INTO auth_sessions (
  id_hash, user_id, created_at, last_seen_at, idle_expires_at,
  absolute_expires_at, user_agent, revision
)
SELECT
  id_hash, user_id, created_at, last_seen_at, idle_expires_at,
  strftime('%Y-%m-%dT%H:%M:%fZ', created_at, '+12 hours'),
  user_agent, revision
FROM auth_sessions_v4;

DROP TABLE auth_sessions_v4;

CREATE INDEX idx_auth_sessions_user ON auth_sessions(user_id);
CREATE INDEX idx_auth_sessions_expiry ON auth_sessions(idle_expires_at);
CREATE INDEX idx_auth_sessions_absolute_expiry ON auth_sessions(absolute_expires_at);
