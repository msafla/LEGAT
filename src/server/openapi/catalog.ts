import { z } from 'zod';
import {
  AiPasteInputSchema,
  AccountUpdateSchema,
  ApiKeyCreateSchema,
  BreachDataSchema,
  BreachPatchSchema,
  BreachEventInputSchema,
  CnilNotificationInputSchema,
  CnilNotificationPatchSchema,
  ControllerRecordDataSchema,
  ControllerRecordPatchSchema,
  DpiaScreeningInputSchema,
  ObligationOverrideInputSchema,
  OrganisationCreateSchema,
  OrganisationUpdateSchema,
  PartyCreateSchema,
  PartyUpdateSchema,
  ProcessorAlertInputSchema,
  ProcessorAlertPackageSchema,
  ProcessorRecordDataSchema,
  ProcessorRecordPatchSchema,
} from '../../shared/gdpr';
import { InstanceSettingsInputSchema } from '../../shared/schemas';

export type OperationDefinition = {
  id: string;
  method: 'get' | 'post' | 'put' | 'patch' | 'delete';
  path: string;
  summary: string;
  scope: string;
  input?: z.ZodType;
  ui: boolean;
  api: boolean;
  mcp: boolean;
  parity: boolean;
};

const operation = (
  id: string,
  method: OperationDefinition['method'],
  path: string,
  summary: string,
  scope: string,
  input?: z.ZodType,
  flags: Partial<Pick<OperationDefinition, 'ui' | 'api' | 'mcp' | 'parity'>> = {},
): OperationDefinition => ({
  id,
  method,
  path,
  summary,
  scope,
  input,
  ui: flags.ui ?? true,
  api: flags.api ?? true,
  mcp: flags.mcp ?? true,
  parity: flags.parity ?? true,
});

const operations: OperationDefinition[] = [
  operation('auth.config', 'get', '/api/v1/auth/config', 'Read enabled authentication providers', 'public', undefined, { mcp: false, parity: false }),
  operation('auth.me', 'get', '/api/v1/auth/me', 'Read the current session', 'public', undefined, { mcp: false, parity: false }),
  operation('auth.login', 'post', '/api/v1/auth/login', 'Create a session with a directory password', 'public', z.object({ provider: z.enum(['ldap', 'oidc']), username: z.string().trim().min(1).max(256), password: z.string().min(1).max(1024) }).strict(), { mcp: false, parity: false }),
  operation('auth.logout', 'post', '/api/v1/auth/logout', 'Destroy the current session', 'public', z.object({}).strict(), { mcp: false, parity: false }),
  operation('accounts.list', 'get', '/api/v1/accounts', 'List instance user accounts', 'accounts:read', undefined, { mcp: false }),
  operation('accounts.update', 'patch', '/api/v1/accounts/{id}', 'Disable or enable an instance user account', 'accounts:write', AccountUpdateSchema, { mcp: false }),
  operation('accounts.revokeSessions', 'post', '/api/v1/accounts/{id}/sessions/revoke', 'Revoke all sessions of an instance user account', 'accounts:write', z.object({}).strict(), { mcp: false }),
  operation('instance.get', 'get', '/api/v1/instance', 'Read instance settings', 'organisations:read'),
  operation('instance.update', 'put', '/api/v1/instance', 'Update instance settings', 'organisations:write', InstanceSettingsInputSchema),
  operation('organisations.list', 'get', '/api/v1/orgs', 'List organisations', 'organisations:read'),
  operation('organisations.create', 'post', '/api/v1/orgs', 'Create an organisation', 'organisations:write', OrganisationCreateSchema),
  operation('organisations.get', 'get', '/api/v1/orgs/{orgId}', 'Read an organisation', 'organisations:read'),
  operation('organisations.update', 'patch', '/api/v1/orgs/{orgId}', 'Update an organisation', 'organisations:write', OrganisationUpdateSchema),
  operation('parties.list', 'get', '/api/v1/orgs/{orgId}/parties', 'List parties', 'parties:read'),
  operation('parties.create', 'post', '/api/v1/orgs/{orgId}/parties', 'Create a party', 'parties:write', PartyCreateSchema),
  operation('parties.get', 'get', '/api/v1/orgs/{orgId}/parties/{id}', 'Read a party', 'parties:read'),
  operation('parties.update', 'patch', '/api/v1/orgs/{orgId}/parties/{id}', 'Update a party', 'parties:write', PartyUpdateSchema),
  operation('obligations.list', 'get', '/api/v1/orgs/{orgId}/obligations', 'Calculate obligations', 'obligations:read'),
  operation('obligations.override', 'post', '/api/v1/orgs/{orgId}/obligations/{id}/override', 'Override an obligation with justification', 'obligations:override', ObligationOverrideInputSchema),
  operation('obligations.clearOverride', 'delete', '/api/v1/orgs/{orgId}/obligations/{id}/override', 'Withdraw an obligation override', 'obligations:override'),
  operation('dashboard.get', 'get', '/api/v1/dashboard', 'Read the dashboard', 'organisations:read'),
  operation('search.get', 'get', '/api/v1/search', 'Search organisation data', 'organisations:read'),
  operation('definitions.list', 'get', '/api/v1/definitions', 'List definitions', 'definitions:read'),
  operation('definitions.get', 'get', '/api/v1/definitions/{id}', 'Read a definition', 'definitions:read'),
  operation('events.list', 'get', '/api/v1/events', 'Read the event stream', 'events:read'),
  operation('audit.list', 'get', '/api/v1/orgs/{orgId}/audit-events', 'Read the audit journal', 'audit:read'),
  operation('members.list', 'get', '/api/v1/orgs/{orgId}/members', 'List organisation members', 'members:read'),
  operation('members.create', 'post', '/api/v1/orgs/{orgId}/members', 'Add an organisation member', 'members:write', undefined, { mcp: false }),
  operation('members.update', 'patch', '/api/v1/orgs/{orgId}/members/{id}', 'Change an organisation member role', 'members:write', undefined, { mcp: false }),
  operation('members.delete', 'delete', '/api/v1/orgs/{orgId}/members/{id}', 'Remove an organisation member', 'members:write', undefined, { mcp: false }),
  operation('keys.list', 'get', '/api/v1/keys', 'List API key metadata', 'keys:manage', undefined, { mcp: false }),
  operation('keys.create', 'post', '/api/v1/keys', 'Create an API key', 'keys:manage', ApiKeyCreateSchema, { mcp: false }),
  operation('keys.revoke', 'post', '/api/v1/keys/{id}/revoke', 'Revoke an API key', 'keys:manage', undefined, { mcp: false }),
  operation('proposals.list', 'get', '/api/v1/proposals', 'List AI proposals', 'proposals:read'),
  operation('proposals.get', 'get', '/api/v1/proposals/{id}', 'Read an AI proposal', 'proposals:read'),
  operation('proposals.approve', 'post', '/api/v1/proposals/{id}/approve', 'Approve an AI proposal as a human', 'proposals:approve', undefined, { mcp: false }),
  operation('proposals.reject', 'post', '/api/v1/proposals/{id}/reject', 'Reject an AI proposal as a human', 'proposals:approve', undefined, { mcp: false }),
  operation('retention.candidates', 'get', '/api/v1/orgs/{orgId}/retention/candidates', 'List retention candidates', 'retention:read'),
  operation('retention.purge', 'post', '/internal/ui/orgs/{orgId}/retention/purge', 'Purge expired data from the UI', 'retention:read', undefined, { api: false, mcp: false }),
  operation('organisations.delete', 'post', '/internal/ui/orgs/{orgId}/delete', 'Delete an organisation after export from the UI', 'organisations:write', undefined, { api: false, mcp: false }),
  operation('imports.processorAlert', 'post', '/api/v1/orgs/{orgId}/imports/processor-alert', 'Import a processor alert', 'imports:write', ProcessorAlertPackageSchema),
  operation('imports.organisation', 'post', '/api/v1/orgs/{orgId}/imports/organisation', 'Preview or apply a complete organisation JSON import', 'imports:write', z.object({ content: z.string().min(2).max(8_000_000), mode: z.enum(['preview', 'apply']).default('preview') }).strict()),
  operation('imports.controllerRecords', 'post', '/api/v1/orgs/{orgId}/imports/controller-records', 'Preview or apply a CNIL spreadsheet import', 'imports:write'),
  operation('ai.prepare', 'post', '/api/v1/orgs/{orgId}/ai/prepare', 'Prepare a record for copy-paste AI', 'definitions:read'),
  operation('ai.paste', 'post', '/api/v1/orgs/{orgId}/ai/paste', 'Paste a strict AI JSON response as a draft', 'imports:write', AiPasteInputSchema),
];

for (const [kind, prefix, schema, patchSchema] of [
  ['controller', 'controller-records', ControllerRecordDataSchema, ControllerRecordPatchSchema],
  ['processor', 'processor-records', ProcessorRecordDataSchema, ProcessorRecordPatchSchema],
] as const) {
  const scope = kind === 'controller' ? 'controller_records' : 'processor_records';
  const base = `/api/v1/orgs/{orgId}/${prefix}`;
  operations.push(
    operation(`${kind}Records.list`, 'get', base, `List ${kind} records`, `${scope}:read`),
    operation(`${kind}Records.create`, 'post', base, `Create a ${kind} record`, `${scope}:write`, schema),
    operation(`${kind}Records.get`, 'get', `${base}/{id}`, `Read a ${kind} record`, `${scope}:read`),
    operation(`${kind}Records.update`, 'patch', `${base}/{id}`, `Update a ${kind} record (null clears a field)`, `${scope}:write`, patchSchema),
    operation(`${kind}Records.deleteDraft`, 'delete', `${base}/{id}`, 'Delete a never-validated draft', `${scope}:write`),
    operation(`${kind}Records.validate`, 'post', `${base}/{id}/validate`, `Validate a ${kind} record`, `${scope}:validate`),
    operation(`${kind}Records.close`, 'post', `${base}/{id}/close`, `Close a ${kind} record`, `${scope}:close`),
    operation(`${kind}Records.review`, 'post', `${base}/{id}/review`, 'Mark a record as human reviewed', `${scope}:validate`),
    operation(`${kind}Records.guidance`, 'get', `${base}/{id}/guidance`, 'Read field guidance', `${scope}:read`),
    operation(`${kind}Records.versions`, 'get', `${base}/{id}/versions`, 'List validated versions', `${scope}:read`),
  );
}
operations.push(
  operation('dpia.get', 'get', '/api/v1/orgs/{orgId}/controller-records/{id}/dpia', 'Read DPIA screening', 'dpia_screening:read'),
  operation('dpia.put', 'put', '/api/v1/orgs/{orgId}/controller-records/{id}/dpia', 'Save DPIA screening', 'dpia_screening:write', DpiaScreeningInputSchema),
  operation('breaches.list', 'get', '/api/v1/orgs/{orgId}/breaches', 'List breaches', 'breaches:read'),
  operation('breaches.create', 'post', '/api/v1/orgs/{orgId}/breaches', 'Create a breach', 'breaches:write', BreachDataSchema),
  operation('breaches.get', 'get', '/api/v1/orgs/{orgId}/breaches/{id}', 'Read a breach', 'breaches:read'),
  operation('breaches.update', 'patch', '/api/v1/orgs/{orgId}/breaches/{id}', 'Correct a breach with history (null clears a field)', 'breaches:write', BreachPatchSchema),
  operation('breaches.guidance', 'get', '/api/v1/orgs/{orgId}/breaches/{id}/guidance', 'Read breach guidance', 'breaches:read'),
  operation('breaches.events', 'get', '/api/v1/orgs/{orgId}/breaches/{id}/events', 'List breach chronology', 'breaches:read'),
  operation('breaches.addEvent', 'post', '/api/v1/orgs/{orgId}/breaches/{id}/events', 'Add a breach event', 'breaches:write', BreachEventInputSchema),
  operation('breaches.close', 'post', '/api/v1/orgs/{orgId}/breaches/{id}/close', 'Close a breach', 'breaches:close'),
  operation('breaches.reopen', 'post', '/api/v1/orgs/{orgId}/breaches/{id}/reopen', 'Reopen a breach with audited reason', 'breaches:close'),
  operation('notifications.list', 'get', '/api/v1/orgs/{orgId}/breaches/{id}/notifications', 'List CNIL notifications', 'cnil_notifications:prepare'),
  operation('notifications.create', 'post', '/api/v1/orgs/{orgId}/breaches/{id}/notifications', 'Prepare a CNIL notification', 'cnil_notifications:prepare', CnilNotificationInputSchema),
  operation('notifications.get', 'get', '/api/v1/orgs/{orgId}/notifications/{notificationId}', 'Read a CNIL notification', 'cnil_notifications:prepare'),
  operation('notifications.update', 'patch', '/api/v1/orgs/{orgId}/notifications/{notificationId}', 'Update a CNIL dossier', 'cnil_notifications:prepare', CnilNotificationPatchSchema),
  operation('notifications.send', 'post', '/api/v1/orgs/{orgId}/notifications/{notificationId}/send', 'Record a CNIL notification as sent', 'cnil_notifications:record'),
  operation('alerts.list', 'get', '/api/v1/orgs/{orgId}/breaches/{id}/alerts', 'List client alert packages', 'processor_alerts:prepare'),
  operation('alerts.create', 'post', '/api/v1/orgs/{orgId}/breaches/{id}/alerts', 'Prepare a client alert package', 'processor_alerts:prepare', ProcessorAlertInputSchema),
  operation('alerts.get', 'get', '/api/v1/orgs/{orgId}/alerts/{alertId}', 'Read a client alert', 'processor_alerts:prepare'),
  operation('alerts.package', 'get', '/api/v1/orgs/{orgId}/alerts/{alertId}/package', 'Export astree.processor-alert/v1 JSON', 'processor_alerts:prepare'),
  operation('alerts.send', 'post', '/api/v1/orgs/{orgId}/alerts/{alertId}/send', 'Record a client alert as sent', 'processor_alerts:record'),
);

operations.push(
  operation('content.version', 'get', '/api/v1/content/version', 'Read the legal content version', 'definitions:read'),
  operation('organisations.export', 'get', '/api/v1/orgs/{orgId}/exports/organisation', 'Export a complete organisation as versioned JSON', 'exports:json'),
  operation('records.export', 'get', '/api/v1/orgs/{orgId}/exports/{kind}', 'Export a complete RT or ST register', 'exports:pdf'),
  operation('controllerRecords.export', 'get', '/api/v1/orgs/{orgId}/controller-records/{id}/export', 'Export one controller record', 'exports:pdf'),
  operation('processorRecords.export', 'get', '/api/v1/orgs/{orgId}/processor-records/{id}/export', 'Export one processor record', 'exports:pdf'),
  operation('obligations.export', 'get', '/api/v1/orgs/{orgId}/obligations/export', 'Export the obligations report', 'exports:pdf'),
  operation('breaches.export', 'get', '/api/v1/orgs/{orgId}/breaches/{id}/export', 'Export one breach', 'exports:pdf'),
  operation('notifications.export', 'get', '/api/v1/orgs/{orgId}/notifications/{notificationId}/export', 'Export the French CNIL dossier as PDF', 'exports:pdf'),
  operation('alerts.export', 'get', '/api/v1/orgs/{orgId}/alerts/{alertId}/export', 'Export one processor alert', 'exports:pdf'),
  operation('retention.erasures', 'get', '/api/v1/orgs/{orgId}/retention/erasures', 'List erasure reports without erased content', 'retention:read'),
  operation('retention.erasureExport', 'get', '/api/v1/orgs/{orgId}/retention/erasures/{erasureId}/export', 'Export an erasure report as PDF', 'exports:pdf'),
  operation('backups.list', 'get', '/api/v1/backups', 'List verified local backups', 'backups:create'),
  operation('backups.get', 'get', '/api/v1/backups/{backupId}', 'Read one backup manifest', 'backups:create'),
  operation('backups.create', 'post', '/api/v1/backups', 'Create a local SQLite backup', 'backups:create', z.object({}).strict()),
  operation('backups.restore', 'post', '/api/v1/backups/{backupId}/restore', 'Restore a verified backup outside MCP', 'backups:restore', z.object({}).strict(), { mcp: false }),
);

export const OPERATIONS = operations;

/** Export routes select their scope from the requested format. */
export function operationScope(definition: OperationDefinition, args: unknown): string {
  const dynamicExport = [
    'records.export',
    'controllerRecords.export',
    'processorRecords.export',
    'obligations.export',
    'breaches.export',
    'alerts.export',
  ].includes(definition.id);
  if (!dynamicExport) return definition.scope;
  const format = (args as { format?: string } | null)?.format ?? 'pdf';
  return format === 'json' ? 'exports:json' : format === 'pdf' ? 'exports:pdf' : 'exports:csv';
}

/** Every domain read right needed to receive a complete organisation. */
export const ORGANISATION_EXPORT_SCOPES = [
  'organisations:read',
  'parties:read',
  'controller_records:read',
  'processor_records:read',
  'breaches:read',
  'obligations:read',
] as const;

/**
 * Rights required in addition to the operation scope. An export or AI scope
 * covers a format or a channel; it never replaces the right to read or write
 * the exported data. HTTP routes and the MCP dispatcher share this rule.
 */
export function additionalScopes(operationId: string, args: unknown): readonly string[] {
  const value = (args ?? {}) as { kind?: string; targetType?: string };
  const recordDomain = (kind: string | undefined) =>
    kind === 'processor-records' || kind === 'processor_record' ? 'processor_records' : 'controller_records';
  switch (operationId) {
    case 'organisations.export':
      return ORGANISATION_EXPORT_SCOPES;
    case 'records.export':
      return [`${recordDomain(value.kind)}:read`];
    case 'controllerRecords.export':
      return ['controller_records:read'];
    case 'processorRecords.export':
      return ['processor_records:read'];
    case 'obligations.export':
      return ['obligations:read'];
    case 'breaches.export':
      return ['breaches:read'];
    case 'notifications.export':
      return ['cnil_notifications:prepare'];
    case 'alerts.export':
      return ['processor_alerts:prepare'];
    case 'retention.erasureExport':
      return ['retention:read'];
    case 'ai.prepare':
      return [value.targetType === 'breach' ? 'breaches:read' : `${recordDomain(value.targetType)}:read`];
    case 'ai.paste':
      return [value.targetType === 'breach' ? 'breaches:write' : `${recordDomain(value.targetType)}:write`];
    default:
      return [];
  }
}

export const PARITY_EXCEPTIONS = OPERATIONS.filter((item) => item.parity && (!item.ui || !item.api || !item.mcp)).map((item) => ({
  id: item.id,
  ui: item.ui,
  api: item.api,
  mcp: item.mcp,
}));
export const MCP_OPERATIONS = OPERATIONS.filter((item) => item.mcp && item.api && item.parity);
