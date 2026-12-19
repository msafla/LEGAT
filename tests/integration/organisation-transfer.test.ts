import { createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createOrganisation,
  createTestContext,
  HEADERS,
  VALID_CONTROLLER_DATA,
  type TestContext,
} from '../helpers';

// biome-ignore lint/suspicious/noExplicitAny: dynamic JSON response assertions in integration tests
type Json = any;

/**
 * Integration tests for the organisation transfer import
 * (POST /api/v1/orgs/:orgId/imports/organisation, schema astree.organisation/v1).
 * All data is fictive. The production route is registered by buildApp.
 */

let context: TestContext | undefined;
afterEach(async () => {
  await context?.close();
  context = undefined;
});

async function setup(): Promise<TestContext> {
  const ctx = await createTestContext();
  context = ctx;
  return ctx;
}

async function seedSourceOrganisation(app: FastifyInstance) {
  const org = await createOrganisation(app, 'Fictive Source Org');
  const partyRes = await app.inject({
    method: 'POST',
    url: `/api/v1/orgs/${org.id}/parties`,
    headers: HEADERS,
    payload: {
      name: 'Fictive Client SAS',
      types: ['client', 'processor'],
      country: 'FR',
      contact: 'dpo@fictive.example',
      alertHours: 48,
    },
  });
  expect(partyRes.statusCode).toBe(201);
  const party = partyRes.json();
  const controllerRes = await app.inject({
    method: 'POST',
    url: `/api/v1/orgs/${org.id}/controller-records`,
    headers: HEADERS,
    payload: { ...VALID_CONTROLLER_DATA, processorIds: [party.id], recipientIds: [party.id] },
  });
  expect(controllerRes.statusCode).toBe(201);
  const controller = controllerRes.json();
  const processorRes = await app.inject({
    method: 'POST',
    url: `/api/v1/orgs/${org.id}/processor-records`,
    headers: HEADERS,
    payload: {
      name: 'Fictive payroll processing',
      clientId: party.id,
      processingCategories: ['Payroll processing'],
      securityMeasures: ['Encryption at rest'],
    },
  });
  expect(processorRes.statusCode).toBe(201);
  const processor = processorRes.json();
  const breachRes = await app.inject({
    method: 'POST',
    url: `/api/v1/orgs/${org.id}/breaches`,
    headers: HEADERS,
    payload: {
      awarenessAt: '2028-04-14T09:00:00.000Z',
      description: 'Fictive breach description',
      nature: ['confidentiality'],
      circumstances: ['wrong_recipient'],
      controllerRecordIds: [controller.id],
      processorRecordIds: [processor.id],
      affectedPeopleCount: 12,
      affectedRecordCount: 34,
    },
  });
  expect(breachRes.statusCode).toBe(201);
  const breach = breachRes.json();
  const eventRes = await app.inject({
    method: 'POST',
    url: `/api/v1/orgs/${org.id}/breaches/${breach.id}/events`,
    headers: { ...HEADERS, 'if-match': `"${breach.revision}"` },
    payload: { label: 'Fictive chronology entry', details: 'Fictive details' },
  });
  expect(eventRes.statusCode).toBe(201);
  const notificationRes = await app.inject({
    method: 'POST',
    url: `/api/v1/orgs/${org.id}/breaches/${breach.id}/notifications`,
    headers: HEADERS,
    payload: {},
  });
  expect(notificationRes.statusCode).toBe(201);
  const alertRes = await app.inject({
    method: 'POST',
    url: `/api/v1/orgs/${org.id}/breaches/${breach.id}/alerts`,
    headers: HEADERS,
    payload: { clientId: party.id },
  });
  expect(alertRes.statusCode).toBe(201);
  return { org, party, controller, processor, breach };
}

async function exportOrganisation(app: FastifyInstance, orgId: string) {
  const res = await app.inject({
    method: 'GET',
    url: `/api/v1/orgs/${orgId}/exports/organisation`,
    headers: HEADERS,
  });
  expect(res.statusCode).toBe(200);
  return res.json();
}

/** Recomputes the SHA-256 after a deliberate modification (test-only sealing). */
function reseal(doc: Record<string, unknown>): Record<string, unknown> {
  const payload = { ...doc };
  delete payload.sha256;
  const sha256 = createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  return { ...payload, sha256 };
}

function importOrganisation(
  app: FastifyInstance,
  orgId: string,
  doc: unknown,
  options: {
    mode?: 'preview' | 'apply';
    ifMatch?: string;
    idempotencyKey?: string;
    headers?: Record<string, string>;
  } = {},
) {
  const headers: Record<string, string> = { ...HEADERS, ...options.headers };
  if (options.ifMatch) headers['if-match'] = options.ifMatch;
  if (options.idempotencyKey) headers['idempotency-key'] = options.idempotencyKey;
  return app.inject({
    method: 'POST',
    url: `/api/v1/orgs/${orgId}/imports/organisation`,
    headers,
    payload: { content: JSON.stringify(doc), mode: options.mode ?? 'preview' },
  });
}

describe('organisation transfer import (astree.organisation/v1)', () => {
  it('previews then applies a full export as drafts with remapped ids and preserved isolation', async () => {
    const { app } = await setup();
    const source = await seedSourceOrganisation(app);
    const doc = await exportOrganisation(app, source.org.id);
    expect(doc.schema).toBe('astree.organisation/v1');
    expect(doc.sha256).toHaveLength(64);
    const target = await createOrganisation(app, 'Fictive Target Org');

    // Preview: read-only report with counts and issues.
    const preview = await importOrganisation(app, target.id, doc);
    expect(preview.statusCode).toBe(200);
    const report = preview.json();
    expect(report.status).toBe('preview');
    expect(report.validated).toBe(false);
    expect(report.ok).toBe(true);
    expect(report.schema).toBe('astree.organisation/v1');
    expect(report.integrity).toEqual({ algorithm: 'sha256', sha256: doc.sha256, match: true });
    expect(report.source.organisationId).toBe(source.org.id);
    expect(report.target.orgId).toBe(target.id);
    expect(report.counts.parties).toBe(1);
    expect(report.counts.controllerRecords).toBe(1);
    expect(report.counts.processorRecords).toBe(1);
    expect(report.counts.breaches).toBe(1);
    expect(report.counts.notifications).toBe(1);
    expect(report.counts.processorAlerts).toBe(1);
    expect(report.counts.breachEvents).toBeGreaterThan(0);
    expect(report.counts.obligationsSkipped).toBeGreaterThan(0);
    expect(report.issues.some((issue: Json) => issue.code === 'profile_not_imported')).toBe(true);
    expect(report.issues.some((issue: Json) => issue.code === 'obligations_recomputed')).toBe(true);
    expect(report.issues.some((issue: Json) => issue.severity === 'error')).toBe(false);

    // Preview wrote nothing.
    const emptyList = await app.inject({
      method: 'GET',
      url: `/api/v1/orgs/${target.id}/controller-records`,
      headers: HEADERS,
    });
    expect(emptyList.statusCode).toBe(200);
    expect(emptyList.json().items).toHaveLength(0);

    // Apply requires If-Match.
    const noIfMatch = await importOrganisation(app, target.id, doc, { mode: 'apply' });
    expect(noIfMatch.statusCode).toBe(428);
    expect(noIfMatch.json().code).toBe('precondition_required');

    // Apply with If-Match and an idempotency key.
    const applied = await importOrganisation(app, target.id, doc, {
      mode: 'apply',
      ifMatch: '"1"',
      idempotencyKey: 'fictive-import-0001',
    });
    expect(applied.statusCode).toBe(201);
    const result = applied.json();
    expect(result.status).toBe('draft');
    expect(result.validated).toBe(false);
    expect(result.applied).toBe(true);
    expect(result.counts.parties).toBe(1);
    expect(result.counts.controllerRecords).toBe(1);
    expect(result.counts.processorRecords).toBe(1);
    expect(result.counts.breaches).toBe(1);
    expect(result.counts.notifications).toBe(1);
    expect(result.counts.processorAlerts).toBe(1);
    expect(result.counts.skipped).toBe(0);
    expect(typeof result.revision).toBe('number');
    expect(applied.headers.etag).toBe(`"${result.revision}"`);
    expect(result.created.controllerRecords[0].sourceId).toBe(source.controller.id);
    expect(result.created.controllerRecords[0].id).not.toBe(source.controller.id);

    // Idempotent replay: same key replays the response without re-applying.
    const replay = await importOrganisation(app, target.id, doc, {
      mode: 'apply',
      ifMatch: '"1"',
      idempotencyKey: 'fictive-import-0001',
    });
    expect(replay.statusCode).toBe(200);
    expect(replay.headers['idempotency-replayed']).toBe('true');

    // Target state: fresh ids, drafts only, nothing validated, nothing sent.
    const targetExport = await exportOrganisation(app, target.id);
    expect(targetExport.parties).toHaveLength(1);
    expect(targetExport.controllerRecords).toHaveLength(1);
    expect(targetExport.processorRecords).toHaveLength(1);
    expect(targetExport.breaches).toHaveLength(1);
    const newParty = targetExport.parties[0];
    const newController = targetExport.controllerRecords[0];
    const newProcessor = targetExport.processorRecords[0];
    const newBreach = targetExport.breaches[0];
    expect(newParty.id).not.toBe(source.party.id);
    expect(newParty.name).toBe('Fictive Client SAS');
    expect(newController.id).not.toBe(source.controller.id);
    expect(newController.status).toBe('draft');
    expect(newController.version).toBe(1);
    expect(newController.validatedData).toBeNull();
    expect(newController.aiValidated).toBe(false);
    expect(newController.humanReviewed).toBe(false);
    expect(newController.data.name).toBe(VALID_CONTROLLER_DATA.name);
    expect(newController.data.processorIds).toEqual([newParty.id]);
    expect(newController.data.recipientIds).toEqual([newParty.id]);
    expect(newProcessor.data.clientId).toBe(newParty.id);
    expect(newBreach.id).not.toBe(source.breach.id);
    expect(newBreach.data.status).toBe('open');
    expect(newBreach.data.processorRecordIds).toEqual([newProcessor.id]);
    expect(newBreach.data.controllerRecordIds).toEqual([newController.id]);
    expect(newBreach.events.some((event: Json) => event.label === 'Fictive chronology entry')).toBe(
      true,
    );
    expect(newBreach.notifications).toHaveLength(1);
    expect(newBreach.notifications[0].status).not.toBe('sent');
    expect(newBreach.notifications[0].sentAt).toBeNull();
    expect(newBreach.notifications[0].breachId).toBe(newBreach.id);
    expect(newBreach.alerts).toHaveLength(1);
    expect(newBreach.alerts[0].status).not.toBe('sent');
    expect(newBreach.alerts[0].sentAt).toBeNull();
    expect(newBreach.alerts[0].clientId).toBe(newParty.id);
    expect(newBreach.alerts[0].breachId).toBe(newBreach.id);

    // Source organisation is untouched (organisation isolation).
    const sourceExport = await exportOrganisation(app, source.org.id);
    expect(sourceExport.parties).toHaveLength(1);
    expect(sourceExport.controllerRecords).toHaveLength(1);
    expect(sourceExport.breaches).toHaveLength(1);
    expect(sourceExport.parties[0].id).toBe(source.party.id);
  });

  it('rejects tampered documents and schema violations with 422 problem reports', async () => {
    const { app } = await setup();
    const source = await seedSourceOrganisation(app);
    const doc = await exportOrganisation(app, source.org.id);
    const target = await createOrganisation(app, 'Fictive Target Org');

    // Altered content without resealing => integrity mismatch.
    const tampered = {
      ...doc,
      organisation: { ...doc.organisation, name: 'Fictive Tampered Name' },
    };
    const mismatch = await importOrganisation(app, target.id, tampered);
    expect(mismatch.statusCode).toBe(422);
    expect(mismatch.json().code).toBe('integrity_mismatch');

    // Missing sha256 field.
    const unsigned = { ...doc };
    delete unsigned.sha256;
    const missing = await importOrganisation(app, target.id, unsigned);
    expect(missing.statusCode).toBe(422);
    expect(missing.json().code).toBe('integrity_missing');

    // Wrong schema version (resealed so the hash itself is valid).
    const wrongVersion = await importOrganisation(
      app,
      target.id,
      reseal({ ...doc, schema: 'astree.organisation/v2' }),
    );
    expect(wrongVersion.statusCode).toBe(422);
    expect(wrongVersion.json().code).toBe('validation_error');

    // Unknown top-level key rejected by the strict schema (resealed).
    const extraKey = await importOrganisation(app, target.id, reseal({ ...doc, unexpected: true }));
    expect(extraKey.statusCode).toBe(422);
    expect(extraKey.json().code).toBe('validation_error');
    expect(extraKey.json().fields.unexpected).toBeDefined();

    // Malformed JSON.
    const malformed = await app.inject({
      method: 'POST',
      url: `/api/v1/orgs/${target.id}/imports/organisation`,
      headers: HEADERS,
      payload: { content: '{not valid json', mode: 'preview' },
    });
    expect(malformed.statusCode).toBe(422);
    expect(malformed.json().code).toBe('invalid_json');

    // Unknown target organisation.
    const unknownOrg = await importOrganisation(app, 'fictive-missing-org', doc);
    expect(unknownOrg.statusCode).toBe(404);
    expect(unknownOrg.json().code).toBe('organisation_not_found');
  });

  it('enforces If-Match revision and blocks apply on error-severity issues', async () => {
    const { app } = await setup();
    const source = await seedSourceOrganisation(app);
    const doc = await exportOrganisation(app, source.org.id);
    const target = await createOrganisation(app, 'Fictive Target Org');

    // Stale revision => 412.
    const stale = await importOrganisation(app, target.id, doc, { mode: 'apply', ifMatch: '"99"' });
    expect(stale.statusCode).toBe(412);
    expect(stale.json().code).toBe('precondition_failed');

    // Duplicate party id => error-severity issue, preview not ok, apply rejected.
    const duplicated = reseal({ ...doc, parties: [...doc.parties, { ...doc.parties[0] }] });
    const preview = await importOrganisation(app, target.id, duplicated);
    expect(preview.statusCode).toBe(200);
    const report = preview.json();
    expect(report.ok).toBe(false);
    expect(
      report.issues.some(
        (issue: Json) => issue.severity === 'error' && issue.code === 'duplicate_id',
      ),
    ).toBe(true);
    const rejected = await importOrganisation(app, target.id, duplicated, {
      mode: 'apply',
      ifMatch: '"1"',
    });
    expect(rejected.statusCode).toBe(422);
    expect(rejected.json().status).toBe('rejected');
    expect(rejected.json().ok).toBe(false);

    // Notification nested under the wrong breach => error-severity issue.
    const mismatched = reseal({
      ...doc,
      breaches: doc.breaches.map((breach: Json) => ({
        ...breach,
        notifications: breach.notifications.map((notification: Json) => ({
          ...notification,
          breachId: 'fictive-other-breach',
        })),
      })),
    });
    const mismatchPreview = await importOrganisation(app, target.id, mismatched);
    expect(mismatchPreview.statusCode).toBe(200);
    expect(
      mismatchPreview
        .json()
        .issues.some(
          (issue: Json) =>
            issue.severity === 'error' && issue.code === 'notification_breach_mismatch',
        ),
    ).toBe(true);

    // Nothing was written by the rejected applies.
    const list = await app.inject({
      method: 'GET',
      url: `/api/v1/orgs/${target.id}/controller-records`,
      headers: HEADERS,
    });
    expect(list.json().items).toHaveLength(0);
  });

  it('never imports validation or sending state, even when the document claims it', async () => {
    const { app } = await setup();
    const source = await seedSourceOrganisation(app);
    const doc = await exportOrganisation(app, source.org.id);
    const target = await createOrganisation(app, 'Fictive Target Org');

    // The document claims validated records, a closed breach and sent notifications/alerts.
    const claimed = reseal({
      ...doc,
      controllerRecords: doc.controllerRecords.map((record: Json) => ({
        ...record,
        status: 'validated',
        version: 3,
        validatedData: record.data,
        aiValidated: true,
        humanReviewed: true,
      })),
      breaches: doc.breaches.map((breach: Json) => ({
        ...breach,
        data: {
          ...breach.data,
          status: 'closed',
          closedAt: '2028-04-15T09:00:00.000Z',
          closureReason: 'Fictive closure',
        },
        notifications: breach.notifications.map((notification: Json) => ({
          ...notification,
          status: 'sent',
          sentAt: '2028-04-15T09:30:00.000Z',
          cnilNumber: 'FICTIVE-2028-0001',
          data: {
            ...notification.data,
            sentAt: '2028-04-15T09:30:00.000Z',
            cnilNumber: 'FICTIVE-2028-0001',
          },
        })),
        alerts: breach.alerts.map((alert: Json) => ({
          ...alert,
          status: 'sent',
          sentAt: '2028-04-15T09:45:00.000Z',
          sendMethod: 'fictive-mail',
          content: {
            ...alert.content,
            sentAt: '2028-04-15T09:45:00.000Z',
            sendMethod: 'fictive-mail',
          },
        })),
      })),
    });

    const preview = await importOrganisation(app, target.id, claimed);
    expect(preview.statusCode).toBe(200);
    const report = preview.json();
    expect(report.ok).toBe(true);
    const codes = report.issues.map((issue: Json) => issue.code);
    expect(codes).toContain('record_imported_as_draft');
    expect(codes).toContain('breach_imported_as_open');
    expect(codes).toContain('notification_imported_as_draft');
    expect(codes).toContain('alert_imported_as_draft');

    const applied = await importOrganisation(app, target.id, claimed, {
      mode: 'apply',
      ifMatch: '"1"',
    });
    expect(applied.statusCode).toBe(201);

    const targetExport = await exportOrganisation(app, target.id);
    const record = targetExport.controllerRecords[0];
    expect(record.status).toBe('draft');
    expect(record.version).toBe(1);
    expect(record.validatedData).toBeNull();
    expect(record.aiValidated).toBe(false);
    expect(record.humanReviewed).toBe(false);
    const breach = targetExport.breaches[0];
    expect(breach.data.status).toBe('open');
    expect(breach.data.closedAt).toBeUndefined();
    expect(breach.data.closureReason).toBeUndefined();
    const notification = breach.notifications[0];
    expect(notification.status).not.toBe('sent');
    expect(notification.sentAt).toBeNull();
    expect(notification.cnilNumber).toBeNull();
    expect(notification.data.sentAt).toBeUndefined();
    expect(notification.data.cnilNumber).toBeUndefined();
    const alert = breach.alerts[0];
    expect(alert.status).not.toBe('sent');
    expect(alert.sentAt).toBeNull();
    expect(alert.sendMethod).toBeNull();
    expect(alert.content.sentAt).toBeUndefined();
    expect(alert.content.sendMethod).toBeUndefined();
  });

  it('preserves organisation isolation and enforces API key scopes', async () => {
    const { app } = await setup();
    const source = await seedSourceOrganisation(app);
    const doc = await exportOrganisation(app, source.org.id);
    const orgA = await createOrganisation(app, 'Fictive Org A');
    const orgB = await createOrganisation(app, 'Fictive Org B');

    const keyRes = await app.inject({
      method: 'POST',
      url: '/api/v1/keys',
      headers: HEADERS,
      payload: {
        label: 'Fictive import key',
        type: 'integration',
        scopes: ['imports:write'],
        orgIds: [orgA.id],
      },
    });
    expect(keyRes.statusCode).toBe(201);
    const { secret } = keyRes.json();
    const bearerHeaders = {
      host: '127.0.0.1:4318',
      authorization: `Bearer ${secret}`,
      'content-type': 'application/json',
    };

    // The key cannot import into another organisation.
    const forbidden = await importOrganisation(app, orgB.id, doc, { headers: bearerHeaders });
    expect(forbidden.statusCode).toBe(403);
    expect(forbidden.json().code).toBe('insufficient_scope');

    // The same key can preview into its own organisation.
    const allowed = await importOrganisation(app, orgA.id, doc, { headers: bearerHeaders });
    expect(allowed.statusCode).toBe(200);
    expect(allowed.json().ok).toBe(true);

    // Neither org received anything from the forbidden request or the preview.
    const listB = await app.inject({
      method: 'GET',
      url: `/api/v1/orgs/${orgB.id}/controller-records`,
      headers: HEADERS,
    });
    expect(listB.json().items).toHaveLength(0);
    const listA = await app.inject({
      method: 'GET',
      url: `/api/v1/orgs/${orgA.id}/controller-records`,
      headers: HEADERS,
    });
    expect(listA.json().items).toHaveLength(0);
  });
});
