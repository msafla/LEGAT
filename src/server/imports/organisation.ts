import { createHash, timingSafeEqual } from 'node:crypto';
import type { ZodError } from 'zod';
import type { Lang } from '../../shared/core';
import type {
  BreachData,
  CnilNotificationInput,
  ControllerRecordData,
  PartyInput,
  ProcessorAlertInput,
  ProcessorRecordData,
} from '../../shared/gdpr';
import {
  ORGANISATION_TRANSFER_SCHEMA,
  OrganisationTransferDocumentSchema,
  type OrganisationTransferDocument,
} from '../../shared/organisation-transfer';
import type { IdentityContext } from '../context';
import { currentRequestContext, runWithRequestContext } from '../context';
import { getOrgRevision, withOrgMutation, type MutationDeps } from '../db/database';
import { getOrganisation } from '../core/organisations';
import { AppError, zodFields } from '../http/errors';
import { createProcessorAlert } from '../modules/gdpr/alerts';
import { addChronology, createBreach } from '../modules/gdpr/breaches';
import { createNotification } from '../modules/gdpr/notifications';
import { createParty } from '../modules/gdpr/parties';
import { createRecord } from '../modules/gdpr/records';

/**
 * Organisation transfer import (SPEC §19.2, schema `astree.organisation/v1`).
 *
 * Guarantees enforced here:
 * - strict zod validation of the versioned document (unknown keys rejected);
 * - SHA-256 integrity check recomputed on the raw parsed JSON, before any zod
 *   transform, and compared in constant time;
 * - every entity is re-created with a fresh id inside the target organisation
 *   only (organisation isolation); references are remapped through an id map
 *   and dangling references are dropped with a warning;
 * - records are always created as non-validated drafts (never auto-validated,
 *   `validatedData`/`aiValidated`/`humanReviewed` from the source are ignored);
 * - breaches are always imported open; notifications and processor alerts are
 *   never imported as sent and no notification is ever sent by this module;
 * - computed sections (`obligations`, `retentionCandidates`, SPEC §24) and the
 *   source organisation profile are validated but never imported.
 */

export type OrganisationImportIssueSeverity = 'info' | 'warning' | 'error';

export type OrganisationImportIssue = {
  section: string;
  index?: number;
  sourceId?: string;
  field?: string;
  severity: OrganisationImportIssueSeverity;
  code: string;
  message: string;
};

export type OrganisationImportCounts = {
  parties: number;
  controllerRecords: number;
  processorRecords: number;
  breaches: number;
  breachEvents: number;
  notifications: number;
  processorAlerts: number;
  obligationsSkipped: number;
  retentionCandidatesSkipped: number;
};

export type OrganisationImportPreview = {
  status: 'preview';
  validated: false;
  schema: typeof ORGANISATION_TRANSFER_SCHEMA;
  integrity: { algorithm: 'sha256'; sha256: string; match: true };
  source: {
    organisationId: string;
    organisationName: string;
    exportedAt: string;
    contentVersion: string;
  };
  target: { orgId: string; organisationName: string };
  counts: OrganisationImportCounts;
  issues: OrganisationImportIssue[];
  /** False when at least one error-severity issue blocks the apply. */
  ok: boolean;
};

export type OrganisationImportCreatedRef = { sourceId: string; id: string };

export type OrganisationImportResult = {
  status: 'draft';
  validated: false;
  applied: true;
  schema: typeof ORGANISATION_TRANSFER_SCHEMA;
  target: { orgId: string; organisationName: string };
  /** Organisation revision after the import (sent as ETag by the route). */
  revision: number;
  created: {
    parties: OrganisationImportCreatedRef[];
    controllerRecords: OrganisationImportCreatedRef[];
    processorRecords: OrganisationImportCreatedRef[];
    breaches: OrganisationImportCreatedRef[];
    notifications: OrganisationImportCreatedRef[];
    processorAlerts: OrganisationImportCreatedRef[];
    breachEvents: number;
  };
  counts: {
    parties: number;
    controllerRecords: number;
    processorRecords: number;
    breaches: number;
    breachEvents: number;
    notifications: number;
    processorAlerts: number;
    skipped: number;
  };
  issues: OrganisationImportIssue[];
};

/** SHA-256 over `JSON.stringify(payload)`, identical to the exporter computation. */
export function computeOrganisationTransferSha256(payload: unknown): string {
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

/**
 * Fields for the 422 problem report. Unlike the shared zodFields helper, each
 * unrecognized key gets its own field path (zod reports strict-mode unknown
 * keys with an empty path and the key names in `issue.keys`).
 */
function transferFields(error: ZodError): Record<string, string[]> {
  const fields = zodFields(error);
  for (const issue of error.issues) {
    if (issue.code !== 'unrecognized_keys') continue;
    for (const key of issue.keys) {
      const path = [...issue.path.map(String), key].join('.');
      const existing = fields[path];
      if (existing) existing.push('unrecognized_key');
      else fields[path] = ['unrecognized_key'];
    }
  }
  return fields;
}

/**
 * Parses the raw import content, verifies the SHA-256 integrity field against
 * the freshly parsed JSON (key order preserved by JSON.parse, before any zod
 * transform) and validates the document against the strict v1 schema.
 * Throws AppError 422 on malformed JSON, integrity failure or schema mismatch.
 */
export function parseOrganisationTransfer(content: string): OrganisationTransferDocument {
  let value: unknown;
  try {
    value = JSON.parse(content);
  } catch {
    throw new AppError(422, 'invalid_json', 'Import content must be valid JSON');
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new AppError(422, 'validation_error', 'Import content must be a JSON object');
  }
  const record = value as Record<string, unknown>;
  const claimed = record.sha256;
  if (typeof claimed !== 'string' || !/^[0-9a-f]{64}$/.test(claimed)) {
    throw new AppError(
      422,
      'integrity_missing',
      'The sha256 integrity field is missing or malformed',
      {
        sha256: ['required'],
      },
    );
  }
  const payload = { ...record };
  delete payload.sha256;
  const actual = computeOrganisationTransferSha256(payload);
  const claimedBuffer = Buffer.from(claimed, 'hex');
  const actualBuffer = Buffer.from(actual, 'hex');
  if (
    claimedBuffer.length !== actualBuffer.length ||
    !timingSafeEqual(claimedBuffer, actualBuffer)
  ) {
    throw new AppError(
      422,
      'integrity_mismatch',
      'SHA-256 integrity check failed: the document was altered after export',
      {
        sha256: ['mismatch'],
      },
    );
  }
  const parsed = OrganisationTransferDocumentSchema.safeParse(value);
  if (!parsed.success) {
    throw new AppError(
      422,
      'validation_error',
      'Import does not match the astree.organisation/v1 schema',
      transferFields(parsed.error),
    );
  }
  return parsed.data;
}

function duplicateIds(
  items: Array<{ id: string }>,
  section: string,
  issues: OrganisationImportIssue[],
): void {
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.id)) {
      issues.push({
        section,
        sourceId: item.id,
        severity: 'error',
        code: 'duplicate_id',
        message: `Duplicate identifier ${item.id} in ${section}`,
      });
    }
    seen.add(item.id);
  }
}

/** Maps source ids to target ids; unknown source ids are reported as dropped. */
function remapIds(
  ids: string[] | undefined,
  map: ReadonlyMap<string, string>,
): { mapped: string[]; dropped: string[] } {
  const mapped: string[] = [];
  const dropped: string[] = [];
  for (const id of ids ?? []) {
    const next = map.get(id);
    if (next) mapped.push(next);
    else dropped.push(id);
  }
  return { mapped, dropped };
}

/**
 * Builds the preview / error report for a validated document against a target
 * organisation. Read-only: nothing is written. Error-severity issues indicate
 * an internally corrupt document and block the apply; warnings describe
 * references that will be dropped or statuses that will be downgraded.
 */
export function previewOrganisationImport(
  deps: MutationDeps,
  orgId: string,
  document: OrganisationTransferDocument,
): OrganisationImportPreview {
  const target = getOrganisation(deps, orgId);
  const issues: OrganisationImportIssue[] = [];

  issues.push({
    section: 'organisation',
    severity: 'info',
    code: 'profile_not_imported',
    message: `Source profile '${document.organisation.name}' is not applied to the target organisation; only business data is imported`,
  });

  const allNotifications = document.breaches.flatMap((breach) => breach.notifications);
  const allAlerts = document.breaches.flatMap((breach) => breach.alerts);

  duplicateIds(document.parties, 'parties', issues);
  duplicateIds(document.controllerRecords, 'controllerRecords', issues);
  duplicateIds(document.processorRecords, 'processorRecords', issues);
  duplicateIds(document.breaches, 'breaches', issues);
  duplicateIds(allNotifications, 'notifications', issues);
  duplicateIds(allAlerts, 'processorAlerts', issues);

  const partyIds = new Set(document.parties.map((party) => party.id));
  const controllerIds = new Set(document.controllerRecords.map((record) => record.id));
  const processorIds = new Set(document.processorRecords.map((record) => record.id));
  const processorRecordsById = new Map(
    document.processorRecords.map((record) => [record.id, record]),
  );
  const notificationIds = new Set(allNotifications.map((notification) => notification.id));

  document.controllerRecords.forEach((record, index) => {
    if (record.status !== 'draft') {
      issues.push({
        section: 'controllerRecords',
        index,
        sourceId: record.id,
        severity: 'warning',
        code: 'record_imported_as_draft',
        message: `Record status '${record.status}' is not imported; the record is created as a non-validated draft`,
      });
    }
    for (const field of ['jointControllerIds', 'recipientIds', 'processorIds'] as const) {
      const dropped = (record.data[field] ?? []).filter((id) => !partyIds.has(id));
      if (dropped.length > 0) {
        issues.push({
          section: 'controllerRecords',
          index,
          sourceId: record.id,
          field,
          severity: 'warning',
          code: 'dangling_party_reference',
          message: `${dropped.length} reference(s) in ${field} match no imported party and will be dropped`,
        });
      }
    }
  });

  document.processorRecords.forEach((record, index) => {
    if (record.status !== 'draft') {
      issues.push({
        section: 'processorRecords',
        index,
        sourceId: record.id,
        severity: 'warning',
        code: 'record_imported_as_draft',
        message: `Record status '${record.status}' is not imported; the record is created as a non-validated draft`,
      });
    }
    if (record.data.clientId && !partyIds.has(record.data.clientId)) {
      issues.push({
        section: 'processorRecords',
        index,
        sourceId: record.id,
        field: 'clientId',
        severity: 'warning',
        code: 'dangling_party_reference',
        message: 'clientId matches no imported party and will be dropped',
      });
    }
    const dropped = (record.data.subprocessorIds ?? []).filter((id) => !partyIds.has(id));
    if (dropped.length > 0) {
      issues.push({
        section: 'processorRecords',
        index,
        sourceId: record.id,
        field: 'subprocessorIds',
        severity: 'warning',
        code: 'dangling_party_reference',
        message: `${dropped.length} reference(s) in subprocessorIds match no imported party and will be dropped`,
      });
    }
  });

  document.breaches.forEach((breach, index) => {
    if (breach.data.status === 'closed' || breach.data.closedAt) {
      issues.push({
        section: 'breaches',
        index,
        sourceId: breach.id,
        severity: 'warning',
        code: 'breach_imported_as_open',
        message: 'Closed breach is imported as open; closure information is not imported',
      });
    }
    const droppedControllers = (breach.data.controllerRecordIds ?? []).filter(
      (id) => !controllerIds.has(id),
    );
    if (droppedControllers.length > 0) {
      issues.push({
        section: 'breaches',
        index,
        sourceId: breach.id,
        field: 'controllerRecordIds',
        severity: 'warning',
        code: 'dangling_record_reference',
        message: `${droppedControllers.length} reference(s) in controllerRecordIds match no imported record and will be dropped`,
      });
    }
    const droppedProcessors = (breach.data.processorRecordIds ?? []).filter(
      (id) => !processorIds.has(id),
    );
    if (droppedProcessors.length > 0) {
      issues.push({
        section: 'breaches',
        index,
        sourceId: breach.id,
        field: 'processorRecordIds',
        severity: 'warning',
        code: 'dangling_record_reference',
        message: `${droppedProcessors.length} reference(s) in processorRecordIds match no imported record and will be dropped`,
      });
    }
    const droppedClients = (breach.data.clientCounts ?? []).filter(
      (entry) => !partyIds.has(entry.clientId),
    );
    if (droppedClients.length > 0) {
      issues.push({
        section: 'breaches',
        index,
        sourceId: breach.id,
        field: 'clientCounts',
        severity: 'warning',
        code: 'dangling_party_reference',
        message: `${droppedClients.length} clientCount entrie(s) match no imported party and will be dropped`,
      });
    }

    breach.notifications.forEach((notification, notificationIndex) => {
      if (notification.breachId !== breach.id) {
        issues.push({
          section: 'notifications',
          index: notificationIndex,
          sourceId: notification.id,
          severity: 'error',
          code: 'notification_breach_mismatch',
          message: `Notification references breach ${notification.breachId} but is nested under ${breach.id}`,
        });
      }
      const parentId = notification.data.parentId ?? notification.parentId;
      if (parentId && !notificationIds.has(parentId)) {
        issues.push({
          section: 'notifications',
          index: notificationIndex,
          sourceId: notification.id,
          field: 'parentId',
          severity: 'warning',
          code: 'dangling_parent_reference',
          message: 'parentId matches no imported notification and will be dropped',
        });
      }
      if (notification.status === 'sent' || notification.sentAt || notification.data.sentAt) {
        issues.push({
          section: 'notifications',
          index: notificationIndex,
          sourceId: notification.id,
          severity: 'warning',
          code: 'notification_imported_as_draft',
          message:
            'Sent notification is imported as a draft; sending information is never imported',
        });
      }
    });

    breach.alerts.forEach((alert, alertIndex) => {
      if (alert.breachId !== breach.id) {
        issues.push({
          section: 'processorAlerts',
          index: alertIndex,
          sourceId: alert.id,
          severity: 'error',
          code: 'alert_breach_mismatch',
          message: `Alert references breach ${alert.breachId} but is nested under ${breach.id}`,
        });
      }
      if (!partyIds.has(alert.clientId)) {
        issues.push({
          section: 'processorAlerts',
          index: alertIndex,
          sourceId: alert.id,
          field: 'clientId',
          severity: 'warning',
          code: 'alert_client_missing',
          message: 'Alert client matches no imported party; the alert will be skipped',
        });
      } else {
        const linked = (breach.data.processorRecordIds ?? []).some(
          (recordId) => processorRecordsById.get(recordId)?.data.clientId === alert.clientId,
        );
        if (!linked) {
          issues.push({
            section: 'processorAlerts',
            index: alertIndex,
            sourceId: alert.id,
            field: 'clientId',
            severity: 'warning',
            code: 'alert_client_not_linked',
            message:
              'Alert client is not linked to a processor record of this breach; the alert will be skipped',
          });
        }
      }
      if (alert.status === 'sent' || alert.sentAt) {
        issues.push({
          section: 'processorAlerts',
          index: alertIndex,
          sourceId: alert.id,
          severity: 'warning',
          code: 'alert_imported_as_draft',
          message:
            'Sent processor alert is imported as a draft; sending information is never imported',
        });
      }
    });
  });

  const parentById = new Map(
    allNotifications.map((notification) => [
      notification.id,
      notification.data.parentId ?? notification.parentId ?? null,
    ]),
  );
  for (const notification of allNotifications) {
    const seen = new Set<string>([notification.id]);
    let current = parentById.get(notification.id) ?? null;
    while (current) {
      if (seen.has(current)) {
        issues.push({
          section: 'notifications',
          sourceId: notification.id,
          field: 'parentId',
          severity: 'error',
          code: 'notification_parent_cycle',
          message: 'Circular parentId reference between notifications',
        });
        break;
      }
      seen.add(current);
      current = parentById.get(current) ?? null;
    }
  }

  if (document.obligations.length > 0) {
    issues.push({
      section: 'obligations',
      severity: 'info',
      code: 'obligations_recomputed',
      message: `${document.obligations.length} computed obligation(s) are not imported; obligations are recomputed in the target organisation`,
    });
  }
  if (document.retentionCandidates.length > 0) {
    issues.push({
      section: 'retentionCandidates',
      severity: 'info',
      code: 'retention_recomputed',
      message: `${document.retentionCandidates.length} retention candidate(s) are not imported; retention is recomputed in the target organisation`,
    });
  }

  const counts: OrganisationImportCounts = {
    parties: document.parties.length,
    controllerRecords: document.controllerRecords.length,
    processorRecords: document.processorRecords.length,
    breaches: document.breaches.length,
    breachEvents: document.breaches.reduce((total, breach) => total + breach.events.length, 0),
    notifications: allNotifications.length,
    processorAlerts: allAlerts.length,
    obligationsSkipped: document.obligations.length,
    retentionCandidatesSkipped: document.retentionCandidates.length,
  };

  return {
    status: 'preview',
    validated: false,
    schema: ORGANISATION_TRANSFER_SCHEMA,
    integrity: { algorithm: 'sha256', sha256: document.sha256, match: true },
    source: {
      organisationId: document.organisation.id,
      organisationName: document.organisation.name,
      exportedAt: document.exportedAt,
      contentVersion: document.contentVersion,
    },
    target: { orgId, organisationName: target.name },
    counts,
    issues,
    ok: !issues.some((issue) => issue.severity === 'error'),
  };
}

function partyInput(party: OrganisationTransferDocument['parties'][number]): PartyInput {
  const {
    id: _id,
    orgId: _orgId,
    revision: _revision,
    createdAt: _createdAt,
    updatedAt: _updatedAt,
    ...input
  } = party;
  return input;
}

function controllerData(
  record: OrganisationTransferDocument['controllerRecords'][number],
  partyIds: ReadonlyMap<string, string>,
): ControllerRecordData {
  const data: ControllerRecordData = { ...record.data };
  delete data.closedAt;
  data.jointControllerIds = remapIds(data.jointControllerIds, partyIds).mapped;
  data.recipientIds = remapIds(data.recipientIds, partyIds).mapped;
  data.processorIds = remapIds(data.processorIds, partyIds).mapped;
  return data;
}

function processorData(
  record: OrganisationTransferDocument['processorRecords'][number],
  partyIds: ReadonlyMap<string, string>,
): ProcessorRecordData {
  const data: ProcessorRecordData = { ...record.data };
  delete data.closedAt;
  if (data.clientId) {
    const mapped = partyIds.get(data.clientId);
    if (mapped) data.clientId = mapped;
    else delete data.clientId;
  }
  data.subprocessorIds = remapIds(data.subprocessorIds, partyIds).mapped;
  return data;
}

function breachData(
  breach: OrganisationTransferDocument['breaches'][number],
  controllerIds: ReadonlyMap<string, string>,
  processorIds: ReadonlyMap<string, string>,
  partyIds: ReadonlyMap<string, string>,
): BreachData {
  const data: BreachData = { ...breach.data };
  delete data.closedAt;
  delete data.closureReason;
  data.status = 'open';
  data.controllerRecordIds = remapIds(data.controllerRecordIds, controllerIds).mapped;
  data.processorRecordIds = remapIds(data.processorRecordIds, processorIds).mapped;
  data.clientCounts = (data.clientCounts ?? []).flatMap((entry) => {
    const mapped = partyIds.get(entry.clientId);
    return mapped ? [{ ...entry, clientId: mapped }] : [];
  });
  return data;
}

/** Runs one item creation; failures are collected as warnings and skipped. */
function attempt<T>(
  issues: OrganisationImportIssue[],
  section: string,
  sourceId: string,
  fn: () => T,
): T | null {
  try {
    return fn();
  } catch (error) {
    issues.push({
      section,
      sourceId,
      severity: 'warning',
      code: 'import_failed',
      message: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

/**
 * Applies a validated document to the target organisation in one transaction,
 * under the `import` audit source. Requires the target organisation revision
 * (If-Match) to match `expectedRevision` (412 otherwise). Always creates
 * drafts / open breaches / unsent notifications and alerts; never validates,
 * never sends, never touches another organisation.
 */
export function applyOrganisationImport(
  deps: MutationDeps,
  orgId: string,
  document: OrganisationTransferDocument,
  preview: OrganisationImportPreview,
  identity: IdentityContext,
  expectedRevision: number,
  lang: Lang = 'fr',
): OrganisationImportResult {
  if (!preview.ok) {
    throw new AppError(422, 'import_has_errors', 'The import report contains blocking errors');
  }
  const context = currentRequestContext();
  return runWithRequestContext(
    {
      source: 'import',
      identity,
      proposalId: context?.proposalId,
      operationId: context?.operationId,
    },
    () =>
      deps.db.db.transaction((): OrganisationImportResult => {
        const current = getOrgRevision(deps.db.db, orgId);
        if (current !== expectedRevision) {
          throw new AppError(
            412,
            'precondition_failed',
            'Organisation revision does not match If-Match',
          );
        }
        const target = getOrganisation(deps, orgId);
        const partyIds = new Map<string, string>();
        const controllerIds = new Map<string, string>();
        const processorIds = new Map<string, string>();
        const breachIds = new Map<string, string>();
        const notificationIds = new Map<string, string>();
        const issues = [...preview.issues];
        const created: OrganisationImportResult['created'] = {
          parties: [],
          controllerRecords: [],
          processorRecords: [],
          breaches: [],
          notifications: [],
          processorAlerts: [],
          breachEvents: 0,
        };
        let skipped = 0;

        for (const party of document.parties) {
          const dto = attempt(issues, 'parties', party.id, () =>
            createParty(deps, orgId, partyInput(party)),
          );
          if (dto) {
            partyIds.set(party.id, dto.id);
            created.parties.push({ sourceId: party.id, id: dto.id });
          } else {
            skipped += 1;
          }
        }

        for (const record of document.controllerRecords) {
          const dto = attempt(issues, 'controllerRecords', record.id, () =>
            createRecord(
              deps,
              'controller',
              orgId,
              controllerData(record, partyIds),
              identity,
              lang,
            ),
          );
          if (dto) {
            controllerIds.set(record.id, dto.id);
            created.controllerRecords.push({ sourceId: record.id, id: dto.id });
          } else {
            skipped += 1;
          }
        }

        for (const record of document.processorRecords) {
          const dto = attempt(issues, 'processorRecords', record.id, () =>
            createRecord(deps, 'processor', orgId, processorData(record, partyIds), identity, lang),
          );
          if (dto) {
            processorIds.set(record.id, dto.id);
            created.processorRecords.push({ sourceId: record.id, id: dto.id });
          } else {
            skipped += 1;
          }
        }

        for (const breach of document.breaches) {
          const dto = attempt(issues, 'breaches', breach.id, () =>
            createBreach(
              deps,
              orgId,
              breachData(breach, controllerIds, processorIds, partyIds),
              lang,
            ),
          );
          if (!dto) {
            skipped += 1;
            continue;
          }
          breachIds.set(breach.id, dto.id);
          created.breaches.push({ sourceId: breach.id, id: dto.id });
          if (breach.events.length > 0) {
            const breachId = dto.id;
            const events = breach.events;
            withOrgMutation(deps, orgId, (tx) => {
              for (const event of events) {
                addChronology(tx, breachId, event.kind, event.label, event.details, event.at);
              }
              tx.audit({
                entityType: 'breach',
                entityId: breachId,
                action: 'import_events',
                after: { count: events.length },
              });
              tx.markChanged();
            });
            created.breachEvents += events.length;
          }
        }

        // Notifications: parents before children, across all breaches; never sent.
        const pending = document.breaches.flatMap((breach) =>
          breach.notifications.map((notification) => ({ breach, notification })),
        );
        const documentNotificationIds = new Set(pending.map((entry) => entry.notification.id));
        let progress = true;
        while (pending.length > 0 && progress) {
          progress = false;
          for (let index = 0; index < pending.length; index += 1) {
            const entry = pending[index];
            if (!entry) continue;
            const parentSourceId =
              entry.notification.data.parentId ?? entry.notification.parentId ?? null;
            if (
              parentSourceId &&
              documentNotificationIds.has(parentSourceId) &&
              !notificationIds.has(parentSourceId)
            ) {
              continue;
            }
            const breachId = breachIds.get(entry.breach.id);
            const input: CnilNotificationInput = {
              ...entry.notification.data,
              type: entry.notification.type,
            };
            delete input.sentAt;
            delete input.cnilNumber;
            input.parentId = parentSourceId ? notificationIds.get(parentSourceId) : undefined;
            const dto = breachId
              ? attempt(issues, 'notifications', entry.notification.id, () =>
                  createNotification(deps, orgId, breachId, input),
                )
              : null;
            if (dto) {
              notificationIds.set(entry.notification.id, dto.id);
              created.notifications.push({ sourceId: entry.notification.id, id: dto.id });
            } else {
              skipped += 1;
            }
            pending.splice(index, 1);
            index -= 1;
            progress = true;
          }
        }
        for (const entry of pending) {
          skipped += 1;
          issues.push({
            section: 'notifications',
            sourceId: entry.notification.id,
            severity: 'warning',
            code: 'import_failed',
            message: 'Notification ordering could not be resolved and the notification was skipped',
          });
        }

        // Processor alerts: never sent; skipped when the client link did not survive remapping.
        for (const breach of document.breaches) {
          const breachId = breachIds.get(breach.id);
          if (!breachId) continue;
          for (const alert of breach.alerts) {
            const clientId = partyIds.get(alert.clientId);
            if (!clientId) {
              skipped += 1;
              continue;
            }
            const input: ProcessorAlertInput = { ...alert.content, clientId };
            delete input.sentAt;
            delete input.sendMethod;
            delete input.acknowledgementAt;
            const dto = attempt(issues, 'processorAlerts', alert.id, () =>
              createProcessorAlert(deps, orgId, breachId, input),
            );
            if (dto) {
              created.processorAlerts.push({ sourceId: alert.id, id: dto.id });
            } else {
              skipped += 1;
            }
          }
        }

        const summary = {
          schema: ORGANISATION_TRANSFER_SCHEMA,
          sourceOrganisationId: document.organisation.id,
          sourceExportedAt: document.exportedAt,
          sha256: document.sha256,
          created: {
            parties: created.parties.length,
            controllerRecords: created.controllerRecords.length,
            processorRecords: created.processorRecords.length,
            breaches: created.breaches.length,
            breachEvents: created.breachEvents,
            notifications: created.notifications.length,
            processorAlerts: created.processorAlerts.length,
          },
          skipped,
        };
        withOrgMutation(deps, orgId, (tx) => {
          tx.audit({
            entityType: 'organisation',
            entityId: orgId,
            action: 'import',
            after: summary,
          });
          tx.event('organisation.imported', orgId, summary);
          tx.markChanged();
        });

        return {
          status: 'draft',
          validated: false,
          applied: true,
          schema: ORGANISATION_TRANSFER_SCHEMA,
          target: { orgId, organisationName: target.name },
          revision: getOrgRevision(deps.db.db, orgId),
          created,
          counts: {
            parties: created.parties.length,
            controllerRecords: created.controllerRecords.length,
            processorRecords: created.processorRecords.length,
            breaches: created.breaches.length,
            breachEvents: created.breachEvents,
            notifications: created.notifications.length,
            processorAlerts: created.processorAlerts.length,
            skipped,
          },
          issues,
        };
      })(),
  );
}
