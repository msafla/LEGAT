-- Preserve the self-declared MCP client name with its proposal so elicitation,
-- fallback and approval audits do not replace it with a generic channel label.
-- The column is internal: the public ProposalDto contract is unchanged.
ALTER TABLE proposals ADD COLUMN client_name TEXT;

-- Best-effort deterministic backfill from the original proposal.create audit.
-- Proposals without that audit keep NULL and are reported as "unknown" rather
-- than inventing a client identity.
UPDATE proposals
SET client_name = (
  SELECT audit_events.mcp_client
  FROM audit_events
  WHERE audit_events.entity_type = 'proposal'
    AND audit_events.entity_id = proposals.id
    AND audit_events.action = 'create'
    AND audit_events.mcp_client IS NOT NULL
  ORDER BY audit_events.created_at DESC, audit_events.rowid DESC
  LIMIT 1
)
WHERE EXISTS (
  SELECT 1
  FROM audit_events
  WHERE audit_events.entity_type = 'proposal'
    AND audit_events.entity_id = proposals.id
    AND audit_events.action = 'create'
    AND audit_events.mcp_client IS NOT NULL
);
