import { applyPatch, type OrganisationPatch } from '../../shared/gdpr';
import type {
  InstanceSettings,
  InstanceSettingsInput,
  OrganisationInput,
} from '../../shared/schemas';
import type { IdentityContext } from '../context';
import { withInstanceMutation, withOrgMutation, type MutationDeps } from '../db/database';
import { newId } from '../db/ids';
import { AppError } from '../http/errors';
import { identityAllowsOrg } from './authz';

export type OrganisationDto = OrganisationInput & {
  id: string;
  revision: number;
  createdAt: string;
  updatedAt: string;
  timezone: string;
};

type OrganisationRow = {
  id: string;
  name: string;
  siren: string;
  address: string;
  country: string;
  sector: string;
  public_body: number;
  established_in_eu: number;
  targets_people_in_eu: number;
  workforce_band: string;
  roles_json: string;
  export_language: string;
  dpo_json: string;
  representative_json: string;
  breach_contact: string;
  retention_years: number;
  timezone: string;
  revision: number;
  created_at: string;
  updated_at: string;
};

export function toOrganisationDto(row: OrganisationRow): OrganisationDto {
  return {
    id: row.id,
    name: row.name,
    siren: row.siren,
    address: row.address,
    country: row.country,
    sector: row.sector,
    publicBody: Boolean(row.public_body),
    establishedInEu: Boolean(row.established_in_eu),
    targetsPeopleInEu: Boolean(row.targets_people_in_eu),
    workforceBand: row.workforce_band as OrganisationInput['workforceBand'],
    roles: JSON.parse(row.roles_json) as OrganisationInput['roles'],
    exportLanguage: row.export_language as OrganisationInput['exportLanguage'],
    dpo: JSON.parse(row.dpo_json) as OrganisationInput['dpo'],
    representative: JSON.parse(row.representative_json) as OrganisationInput['representative'],
    breachContact: row.breach_contact,
    retentionYears: row.retention_years,
    timezone: row.timezone,
    revision: row.revision,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function getRow(deps: MutationDeps, id: string): OrganisationRow {
  const row = deps.db.db.prepare('SELECT * FROM organisations WHERE id = ?').get(id) as
    | OrganisationRow
    | undefined;
  if (!row) throw new AppError(404, 'organisation_not_found', 'Organisation not found');
  return row;
}

export function getOrganisation(deps: MutationDeps, id: string, identity?: IdentityContext): OrganisationDto {
  if (identity && !identityAllowsOrg(identity, id)) {
    throw new AppError(403, 'organisation_forbidden', 'Organisation access forbidden');
  }
  return toOrganisationDto(getRow(deps, id));
}

export function listOrganisations(deps: MutationDeps, identity?: IdentityContext): OrganisationDto[] {
  const rows = deps.db.db.prepare('SELECT * FROM organisations ORDER BY name COLLATE NOCASE, id').all() as OrganisationRow[];
  return rows
    .map(toOrganisationDto)
    .filter((org) => !identity || identityAllowsOrg(identity, org.id));
}

const DEFAULTS = {
  siren: '',
  address: '',
  country: '',
  sector: '',
  publicBody: false,
  establishedInEu: true,
  targetsPeopleInEu: false,
  workforceBand: 'unknown',
  roles: ['controller'],
  exportLanguage: 'fr',
  dpo: {},
  representative: {},
  breachContact: '',
  retentionYears: 5,
  timezone: 'Europe/Paris',
} as const;

export function createOrganisation(deps: MutationDeps, input: OrganisationInput): OrganisationDto {
  const id = newId(deps.clock);
  const value = { ...DEFAULTS, ...input, dpo: input.dpo ?? {}, representative: input.representative ?? {} };
  return withInstanceMutation(deps, (tx) => {
    tx.db
      .prepare(
        `INSERT INTO organisations
          (id, name, siren, address, country, sector, public_body, established_in_eu, targets_people_in_eu,
           workforce_band, roles_json, export_language, dpo_json, representative_json, breach_contact,
           retention_years, timezone, revision, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      )
      .run(
        id,
        value.name,
        value.siren,
        value.address,
        value.country,
        value.sector,
        value.publicBody ? 1 : 0,
        value.establishedInEu ? 1 : 0,
        value.targetsPeopleInEu ? 1 : 0,
        value.workforceBand,
        JSON.stringify(value.roles),
        value.exportLanguage,
        JSON.stringify(value.dpo),
        JSON.stringify(value.representative),
        value.breachContact,
        value.retentionYears,
        value.timezone,
        tx.nowUtc,
        tx.nowUtc,
      );
    const dto = toOrganisationDto(getRow(deps, id));
    tx.audit({ orgId: id, entityType: 'organisation', entityId: id, action: 'create', after: dto });
    tx.event('organisation.created', id, { name: dto.name }, id);
    tx.markChanged();
    return dto;
  });
}

export function updateOrganisation(
  deps: MutationDeps,
  id: string,
  input: OrganisationPatch,
  expectedRevision: number,
): OrganisationDto {
  return withOrgMutation(deps, id, (tx) => {
    const row = getRow(deps, id);
    if (row.revision !== expectedRevision) {
      throw new AppError(412, 'precondition_failed', 'Organisation revision does not match If-Match');
    }
    const before = toOrganisationDto(row);
    const value = {
      ...applyPatch<OrganisationDto>(before, { ...input, dpo: undefined, representative: undefined }),
      dpo: input.dpo === null ? {} : applyPatch(before.dpo ?? {}, input.dpo ?? {}),
      representative: input.representative === null ? {} : applyPatch(before.representative ?? {}, input.representative ?? {}),
    };
    tx.db
      .prepare(
        `UPDATE organisations SET
          name = ?, siren = ?, address = ?, country = ?, sector = ?, public_body = ?, established_in_eu = ?,
          targets_people_in_eu = ?, workforce_band = ?, roles_json = ?, export_language = ?, dpo_json = ?,
          representative_json = ?, breach_contact = ?, retention_years = ?, timezone = ?,
          revision = revision + 1, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        value.name,
        value.siren ?? '',
        value.address ?? '',
        value.country ?? '',
        value.sector ?? '',
        value.publicBody ? 1 : 0,
        value.establishedInEu === false ? 0 : 1,
        value.targetsPeopleInEu ? 1 : 0,
        value.workforceBand ?? 'unknown',
        JSON.stringify(value.roles ?? ['controller']),
        value.exportLanguage ?? 'fr',
        JSON.stringify(value.dpo ?? {}),
        JSON.stringify(value.representative ?? {}),
        value.breachContact ?? '',
        value.retentionYears ?? 5,
        value.timezone ?? 'Europe/Paris',
        tx.nowUtc,
        id,
      );
    const after = toOrganisationDto(getRow(deps, id));
    tx.audit({ entityType: 'organisation', entityId: id, action: 'update', before, after });
    tx.event('organisation.updated', id, {});
    tx.markChanged();
    return after;
  });
}

export function getInstanceSettings(deps: MutationDeps): InstanceSettings {
  const row = deps.db.db.prepare('SELECT * FROM instance_settings WHERE id = 1').get() as {
    mode: 'single' | 'multiple';
    language: 'fr' | 'en';
    onboarded: number;
    revision: number;
  };
  return { mode: row.mode, language: row.language, onboarded: Boolean(row.onboarded), revision: row.revision };
}

export function updateInstanceSettings(
  deps: MutationDeps,
  input: InstanceSettingsInput,
  expectedRevision: number,
): InstanceSettings {
  return withInstanceMutation(deps, (tx) => {
    const before = getInstanceSettings(deps);
    if (before.revision !== expectedRevision) {
      throw new AppError(412, 'precondition_failed', 'Instance revision does not match If-Match');
    }
    if (input.mode === 'single' && before.mode === 'multiple') {
      const count = deps.db.db.prepare('SELECT COUNT(*) AS count FROM organisations').get() as { count: number };
      if (count.count > 1) {
        throw new AppError(422, 'multiple_organisations_remain', 'Delete or export other organisations before returning to single mode');
      }
    }
    const after = { ...before, ...input, revision: before.revision + 1 };
    tx.db
      .prepare('UPDATE instance_settings SET mode = ?, language = ?, onboarded = ?, updated_at = ? WHERE id = 1')
      .run(after.mode, after.language, after.onboarded ? 1 : 0, tx.nowUtc);
    tx.audit({ entityType: 'instance_settings', entityId: '1', action: 'update', before, after });
    tx.event('instance_settings.updated', '1', after);
    tx.markChanged();
    return after;
  });
}

/** UI-only end-of-mission deletion; the route additionally requires two confirmations. */
export function deleteOrganisation(
  deps: MutationDeps,
  id: string,
  confirmationName: string,
  exportConfirmed: boolean,
): { deleted: true } {
  const organisation = getOrganisation(deps, id);
  if (!exportConfirmed || confirmationName !== organisation.name) {
    throw new AppError(422, 'confirmation_failed', 'Export confirmation and exact organisation name are required');
  }
  return withInstanceMutation(deps, (tx) => {
    tx.audit({
      orgId: id,
      entityType: 'organisation',
      entityId: id,
      action: 'delete_after_export',
      before: { id: organisation.id, name: organisation.name },
      after: null,
    });
    // These references use ON DELETE RESTRICT and would block the cascade.
    tx.db.prepare('UPDATE cnil_notifications SET parent_id = NULL WHERE org_id = ?').run(id);
    tx.db.prepare('DELETE FROM processor_alerts WHERE org_id = ?').run(id);
    tx.db.prepare('DELETE FROM organisations WHERE id = ?').run(id);
    tx.event('organisation.deleted', id, { name: organisation.name }, null);
    tx.markChanged();
    return { deleted: true };
  });
}
