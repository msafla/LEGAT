import { applyPatch, type Clearable } from '../../../shared/gdpr';
import type { PartyInput } from '../../../shared/gdpr';
import { withOrgMutation, type MutationDeps } from '../../db/database';
import { newId } from '../../db/ids';
import { AppError } from '../../http/errors';
import { decodeCursor, pageSlice } from '../../core/pagination';

export type PartyDto = PartyInput & {
  id: string;
  orgId: string;
  revision: number;
  createdAt: string;
  updatedAt: string;
};

type PartyRow = {
  id: string;
  org_id: string;
  name: string;
  types_json: string;
  data_json: string;
  revision: number;
  created_at: string;
  updated_at: string;
};

export function toPartyDto(row: PartyRow): PartyDto {
  const data = JSON.parse(row.data_json) as PartyInput;
  return {
    ...data,
    id: row.id,
    orgId: row.org_id,
    name: row.name,
    types: JSON.parse(row.types_json) as PartyInput['types'],
    revision: row.revision,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function getRow(deps: MutationDeps, orgId: string, id: string): PartyRow {
  const row = deps.db.db.prepare('SELECT * FROM parties WHERE id = ? AND org_id = ?').get(id, orgId) as
    | PartyRow
    | undefined;
  if (!row) throw new AppError(404, 'not_found', 'Party not found');
  return row;
}

export function getParty(deps: MutationDeps, orgId: string, id: string): PartyDto {
  return toPartyDto(getRow(deps, orgId, id));
}

export function listParties(
  deps: MutationDeps,
  orgId: string,
  query: { cursor?: string; limit: number; search?: string },
): { items: PartyDto[]; nextCursor: string | null } {
  const offset = decodeCursor(query.cursor);
  const search = query.search?.trim() ?? '';
  const rows = deps.db.db
    .prepare(
      `SELECT * FROM parties WHERE org_id = ? AND (? = '' OR text_has(name, ?) OR json_has_text(data_json, ?))
       ORDER BY name COLLATE NOCASE, id LIMIT ? OFFSET ?`,
    )
    .all(orgId, search, search, search, query.limit + 1, offset) as PartyRow[];
  const page = pageSlice(rows, query.limit, offset);
  return { items: page.items.map(toPartyDto), nextCursor: page.nextCursor };
}

export function createParty(deps: MutationDeps, orgId: string, input: PartyInput): PartyDto {
  const id = newId(deps.clock);
  return withOrgMutation(deps, orgId, (tx) => {
    tx.db
      .prepare(
        `INSERT INTO parties (id, org_id, name, types_json, data_json, revision, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
      )
      .run(id, orgId, input.name, JSON.stringify(input.types), JSON.stringify(input), tx.nowUtc, tx.nowUtc);
    const dto = toPartyDto(getRow(deps, orgId, id));
    tx.audit({ entityType: 'party', entityId: id, action: 'create', after: dto });
    tx.event('party.created', id, { name: dto.name, types: dto.types });
    tx.markChanged();
    return dto;
  });
}

export function updateParty(
  deps: MutationDeps,
  orgId: string,
  id: string,
  input: Clearable<PartyInput>,
  expectedRevision: number,
): PartyDto {
  return withOrgMutation(deps, orgId, (tx) => {
    const row = getRow(deps, orgId, id);
    if (row.revision !== expectedRevision) {
      throw new AppError(412, 'precondition_failed', 'Party revision does not match If-Match');
    }
    const before = toPartyDto(row);
    const value = { ...applyPatch<PartyDto>(before, input), id: undefined, orgId: undefined, revision: undefined, createdAt: undefined, updatedAt: undefined };
    const data = { ...value } as PartyInput;
    tx.db
      .prepare(
        `UPDATE parties SET name = ?, types_json = ?, data_json = ?, revision = revision + 1, updated_at = ?
         WHERE id = ? AND org_id = ?`,
      )
      .run(value.name, JSON.stringify(value.types), JSON.stringify(data), tx.nowUtc, id, orgId);
    const after = toPartyDto(getRow(deps, orgId, id));
    tx.audit({ entityType: 'party', entityId: id, action: 'update', before, after });
    tx.event('party.updated', id, { name: after.name });
    tx.markChanged();
    return after;
  });
}
