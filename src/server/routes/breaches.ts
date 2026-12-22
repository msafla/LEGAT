import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  BreachDataSchema,
  BreachPatchSchema,
  BreachEventInputSchema,
  CnilNotificationInputSchema,
  CnilNotificationPatchSchema,
  ProcessorAlertInputSchema,
  ProcessorAlertPackageSchema,
} from '../../shared/gdpr';
import { IsoDateTimeSchema, PageQuerySchema } from '../../shared/core';
import type { Runtime } from '../runtime';
import { assertScope } from '../core/authz';
import {
  addBreachEvent,
  closeBreach,
  createBreach,
  getBreach,
  listBreachEvents,
  listBreaches,
  reopenBreach,
  updateBreach,
} from '../modules/gdpr/breaches';
import {
  createNotification,
  getNotification,
  listNotifications,
  recordNotificationSent,
  updateNotification,
} from '../modules/gdpr/notifications';
import {
  createProcessorAlert,
  getProcessorAlert,
  importProcessorAlert,
  listProcessorAlerts,
  processorAlertPackage,
  recordProcessorAlertSent,
} from '../modules/gdpr/alerts';
import {
  body,
  etag,
  idempotent,
  lang,
  OrgIdParamsSchema,
  OrgParamsSchema,
  params,
  query,
  ReasonBodySchema,
  revision,
  sendIdempotent,
  sendWithRevision,
} from './helpers';

const NotificationParams = z.object({ orgId: z.string(), notificationId: z.string() }).strict();
const AlertParams = z.object({ orgId: z.string(), alertId: z.string() }).strict();
const SentNotificationBody = z
  .object({
    sentAt: IsoDateTimeSchema,
    cnilNumber: z.string().trim().max(160).optional(),
    type: z.enum(['initial', 'complementary', 'complete']).optional(),
  })
  .strict();
const SentAlertBody = z
  .object({
    sentAt: IsoDateTimeSchema,
    sendMethod: z.string().trim().max(160).optional(),
    acknowledgementAt: IsoDateTimeSchema.optional(),
  })
  .strict();
const ImportAlertBody = z.union([
  ProcessorAlertPackageSchema,
  z.object({ package: ProcessorAlertPackageSchema, receivedAt: IsoDateTimeSchema.optional() }).strict(),
]);

export function registerBreachRoutes(app: FastifyInstance, runtime: Runtime): void {
  const base = '/api/orgs/:orgId/breaches';
  app.get(base, async (request) => {
    const { orgId } = params(OrgParamsSchema, request);
    assertScope(request, 'breaches:read', orgId);
    return listBreaches(runtime, orgId, query(PageQuerySchema, request), lang(request));
  });
  app.post(base, async (request, reply) => {
    const { orgId } = params(OrgParamsSchema, request);
    assertScope(request, 'breaches:write', orgId);
    const input = body(BreachDataSchema, request);
    const result = idempotent(runtime, request, orgId, 'breach.create', () => createBreach(runtime, orgId, input, lang(request)));
    return sendIdempotent(reply, result);
  });
  app.get(`${base}/:id`, async (request, reply) => {
    const { orgId, id } = params(OrgIdParamsSchema, request);
    assertScope(request, 'breaches:read', orgId);
    const value = getBreach(runtime, orgId, id, lang(request));
    etag(reply, value.revision);
    return value;
  });
  app.patch(`${base}/:id`, async (request, reply) => {
    const { orgId, id } = params(OrgIdParamsSchema, request);
    assertScope(request, 'breaches:write', orgId);
    const input = body(BreachPatchSchema, request);
    const value = updateBreach(runtime, orgId, id, input, revision(request) as number, lang(request));
    return sendWithRevision(reply, value);
  });
  app.get(`${base}/:id/guidance`, async (request) => {
    const { orgId, id } = params(OrgIdParamsSchema, request);
    assertScope(request, 'breaches:read', orgId);
    return getBreach(runtime, orgId, id, lang(request)).guidance;
  });
  app.get(`${base}/:id/events`, async (request) => {
    const { orgId, id } = params(OrgIdParamsSchema, request);
    assertScope(request, 'breaches:read', orgId);
    return { items: listBreachEvents(runtime, orgId, id) };
  });
  app.post(`${base}/:id/events`, async (request, reply) => {
    const { orgId, id } = params(OrgIdParamsSchema, request);
    assertScope(request, 'breaches:write', orgId);
    const input = body(BreachEventInputSchema, request);
    const value = addBreachEvent(runtime, orgId, id, input, revision(request) as number, lang(request));
    return sendWithRevision(reply, value, 201);
  });
  app.post(`${base}/:id/close`, async (request, reply) => {
    const { orgId, id } = params(OrgIdParamsSchema, request);
    assertScope(request, 'breaches:close', orgId);
    const { reason } = body(ReasonBodySchema, request);
    const value = closeBreach(runtime, orgId, id, reason, revision(request) as number, lang(request));
    return sendWithRevision(reply, value);
  });
  app.post(`${base}/:id/reopen`, async (request, reply) => {
    const { orgId, id } = params(OrgIdParamsSchema, request);
    assertScope(request, 'breaches:close', orgId);
    const { reason } = body(ReasonBodySchema, request);
    const value = reopenBreach(runtime, orgId, id, reason, revision(request) as number, lang(request));
    return sendWithRevision(reply, value);
  });

  app.get(`${base}/:id/notifications`, async (request) => {
    const { orgId, id } = params(OrgIdParamsSchema, request);
    assertScope(request, 'cnil_notifications:prepare', orgId);
    return { items: listNotifications(runtime, orgId, id) };
  });
  app.post(`${base}/:id/notifications`, async (request, reply) => {
    const { orgId, id } = params(OrgIdParamsSchema, request);
    assertScope(request, 'cnil_notifications:prepare', orgId);
    const input = body(CnilNotificationInputSchema, request);
    const result = idempotent(runtime, request, orgId, 'cnil_notification.create', () =>
      createNotification(runtime, orgId, id, input),
    );
    return sendIdempotent(reply, result);
  });
  app.get('/api/orgs/:orgId/notifications/:notificationId', async (request, reply) => {
    const { orgId, notificationId } = params(NotificationParams, request);
    assertScope(request, 'cnil_notifications:prepare', orgId);
    const value = getNotification(runtime, orgId, notificationId);
    etag(reply, value.revision);
    return value;
  });
  app.patch('/api/orgs/:orgId/notifications/:notificationId', async (request, reply) => {
    const { orgId, notificationId } = params(NotificationParams, request);
    assertScope(request, 'cnil_notifications:prepare', orgId);
    const input = body(CnilNotificationPatchSchema, request);
    const value = updateNotification(runtime, orgId, notificationId, input, revision(request) as number);
    return sendWithRevision(reply, value);
  });
  app.post('/api/orgs/:orgId/notifications/:notificationId/send', async (request, reply) => {
    const { orgId, notificationId } = params(NotificationParams, request);
    assertScope(request, 'cnil_notifications:record', orgId);
    const input = body(SentNotificationBody, request);
    const value = recordNotificationSent(runtime, orgId, notificationId, input, revision(request) as number);
    return sendWithRevision(reply, value);
  });

  app.get(`${base}/:id/alerts`, async (request) => {
    const { orgId, id } = params(OrgIdParamsSchema, request);
    assertScope(request, 'processor_alerts:prepare', orgId);
    return { items: listProcessorAlerts(runtime, orgId, id) };
  });
  app.post(`${base}/:id/alerts`, async (request, reply) => {
    const { orgId, id } = params(OrgIdParamsSchema, request);
    assertScope(request, 'processor_alerts:prepare', orgId);
    const input = body(ProcessorAlertInputSchema, request);
    const result = idempotent(runtime, request, orgId, 'processor_alert.create', () =>
      createProcessorAlert(runtime, orgId, id, input),
    );
    return sendIdempotent(reply, result);
  });
  app.get('/api/orgs/:orgId/alerts/:alertId', async (request, reply) => {
    const { orgId, alertId } = params(AlertParams, request);
    assertScope(request, 'processor_alerts:prepare', orgId);
    const value = getProcessorAlert(runtime, orgId, alertId);
    etag(reply, value.revision);
    return value;
  });
  app.get('/api/orgs/:orgId/alerts/:alertId/package', async (request, reply) => {
    const { orgId, alertId } = params(AlertParams, request);
    assertScope(request, 'processor_alerts:prepare', orgId);
    return reply.type('application/json').send(processorAlertPackage(runtime, orgId, alertId));
  });
  app.post('/api/orgs/:orgId/alerts/:alertId/send', async (request, reply) => {
    const { orgId, alertId } = params(AlertParams, request);
    assertScope(request, 'processor_alerts:record', orgId);
    const input = body(SentAlertBody, request);
    const value = recordProcessorAlertSent(runtime, orgId, alertId, input, revision(request) as number);
    return sendWithRevision(reply, value);
  });

  app.post('/api/orgs/:orgId/imports/processor-alert', async (request, reply) => {
    const { orgId } = params(OrgParamsSchema, request);
    assertScope(request, 'imports:write', orgId);
    const input = body(ImportAlertBody, request);
    const pkg = 'schema' in input ? input : input.package;
    const receivedAt = 'receivedAt' in input ? input.receivedAt : undefined;
    const value = importProcessorAlert(runtime, orgId, pkg, receivedAt);
    return reply.status(201).send(value);
  });
}
