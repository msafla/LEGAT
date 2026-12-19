import type { IdentityContext } from '../context';
import { AppError } from '../http/errors';
import type { MutationDeps } from '../db/database';
import { decodeCursor, pageSlice } from './pagination';
import { identityAllowsOrg } from './authz';

export function listEvents(
  deps: MutationDeps,
  identity: IdentityContext,
  options: { orgId?: string; since?: string; limit: number },
) {
  if (options.orgId && !identityAllowsOrg(identity, options.orgId)) {
    throw new AppError(403, 'organisation_forbidden', 'Organisation access forbidden');
  }
  const since = options.since ? Number.parseInt(options.since, 10) : 0;
  if (!Number.isInteger(since) || since < 0) throw new AppError(422, 'invalid_cursor', 'Invalid event cursor');
  const rows = deps.db.db
    .prepare(
      `SELECT seq, id, org_id AS orgId, type, at_utc AS at, subject_id AS subjectId, payload_json AS payload
       FROM events
       WHERE seq > ? AND (? IS NULL OR org_id = ? OR org_id IS NULL)
       ORDER BY seq LIMIT ?`,
    )
    .all(since, options.orgId ?? null, options.orgId ?? null, options.limit + 1) as Array<{
    seq: number;
    id: string;
    orgId: string | null;
    type: string;
    at: string;
    subjectId: string | null;
    payload: string;
  }>;
  const filtered = rows.filter((row) => !row.orgId || identityAllowsOrg(identity, row.orgId));
  const items = filtered.slice(0, options.limit).map((row) => ({
    id: row.id,
    orgId: row.orgId,
    type: row.type,
    at: row.at,
    subjectId: row.subjectId,
    payload: JSON.parse(row.payload) as unknown,
    cursor: String(row.seq),
  }));
  return {
    items,
    nextCursor: filtered.length > options.limit ? String(filtered[options.limit - 1]?.seq ?? since) : null,
  };
}

export function listAuditEvents(
  deps: MutationDeps,
  identity: IdentityContext,
  orgId: string,
  query: { cursor?: string; limit: number },
) {
  if (!identityAllowsOrg(identity, orgId)) throw new AppError(403, 'organisation_forbidden', 'Organisation access forbidden');
  const offset = decodeCursor(query.cursor);
  const rows = deps.db.db
    .prepare(
      `SELECT * FROM audit_events WHERE org_id = ? ORDER BY at_utc DESC, id DESC LIMIT ? OFFSET ?`,
    )
    .all(orgId, query.limit + 1, offset) as Array<Record<string, unknown>>;
  const page = pageSlice(rows, query.limit, offset);
  return {
    items: page.items.map((row) => ({
      id: row.id,
      orgId: row.org_id,
      entityType: row.entity_type,
      entityId: row.entity_id,
      action: row.action,
      at: row.at_utc,
      source: row.source,
      actor: row.actor,
      apiKeyId: row.api_key_id,
      mcpClient: row.mcp_client,
      before: row.before_json ? JSON.parse(String(row.before_json)) : null,
      after: row.after_json ? JSON.parse(String(row.after_json)) : null,
    })),
    nextCursor: page.nextCursor,
  };
}

export function searchAll(
  deps: MutationDeps,
  identity: IdentityContext,
  orgId: string | undefined,
  query: string,
  limit = 50,
) {
  const like = `%${query}%`;
  const results: Array<{ type: string; id: string; orgId: string; title: string; href: string }> = [];
  const orgs = orgId
    ? [orgId]
    : (deps.db.db.prepare('SELECT id FROM organisations').all() as Array<{ id: string }>).map((row) => row.id);
  for (const currentOrg of orgs) {
    if (!identityAllowsOrg(identity, currentOrg)) continue;
    const parties = deps.db.db
      .prepare('SELECT id, name FROM parties WHERE org_id = ? AND name LIKE ? LIMIT ?')
      .all(currentOrg, like, limit) as Array<{ id: string; name: string }>;
    for (const row of parties) results.push({ type: 'party', id: row.id, orgId: currentOrg, title: row.name, href: `/orgs/${currentOrg}/parties` });
    for (const [type, table, href] of [
      ['controller_record', 'controller_records', 'controller-records'],
      ['processor_record', 'processor_records', 'processor-records'],
      ['breach', 'breaches', 'breaches'],
    ] as const) {
      const rows = deps.db.db
        .prepare(`SELECT id, data_json FROM ${table} WHERE org_id = ? AND data_json LIKE ? LIMIT ?`)
        .all(currentOrg, like, limit) as Array<{ id: string; data_json: string }>;
      for (const row of rows) {
        const data = JSON.parse(row.data_json) as { name?: string; description?: string };
        results.push({
          type,
          id: row.id,
          orgId: currentOrg,
          title: data.name ?? data.description ?? row.id,
          href: `/orgs/${currentOrg}/${href}/${row.id}`,
        });
      }
    }
  }
  return results.slice(0, limit);
}
