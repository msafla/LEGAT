import { afterEach, describe, expect, it } from 'vitest';
import type { Response } from 'light-my-request';
import { createOrganisation, createTestContext, HEADERS, VALID_CONTROLLER_DATA, type TestContext } from '../helpers';

let context: TestContext | undefined;
afterEach(async () => {
  await context?.close();
  context = undefined;
});

async function post(
  app: TestContext['app'],
  url: string,
  payload: object,
  headers: Record<string, string> = HEADERS,
): Promise<Response> {
  const response: Response = await app.inject({ method: 'POST', url, headers, payload });
  return response;
}

describe('breach, client alerts and CNIL preparation', () => {
  it('isolates client packages and starts the controller deadline at alert receipt', async () => {
    context = await createTestContext();
    const { app } = context;
    const sourceOrg = await createOrganisation(app, 'Processor Org');
    const targetOrg = await createOrganisation(app, 'Controller Org');
    const clientA = (await post(app, `/api/v1/orgs/${sourceOrg.id}/parties`, { name: 'Client A', types: ['client'], alertHours: 24 })).json();
    const clientB = (await post(app, `/api/v1/orgs/${sourceOrg.id}/parties`, { name: 'Client B', types: ['client'], alertHours: 48 })).json();
    const processorA = (await post(app, `/api/v1/orgs/${sourceOrg.id}/processor-records`, {
      name: 'Processing for Client A', clientId: clientA.id, processingCategories: ['Payroll for A'], securityMeasures: ['MFA'], contractReference: 'CONTRACT-A', article283Clauses: ['instructions'],
    })).json();
    const processorB = (await post(app, `/api/v1/orgs/${sourceOrg.id}/processor-records`, {
      name: 'Processing for Client B', clientId: clientB.id, processingCategories: ['Support for B'], securityMeasures: ['MFA'], contractReference: 'CONTRACT-B', article283Clauses: ['instructions'],
    })).json();
    const controller = (await post(app, `/api/v1/orgs/${sourceOrg.id}/controller-records`, VALID_CONTROLLER_DATA)).json();
    const awarenessAt = '2028-03-25T12:00:00+01:00';
    const created = await post(app, `/api/v1/orgs/${sourceOrg.id}/breaches`, {
      awarenessAt,
      description: 'Fictive wrong-recipient incident',
      controllerRecordIds: [controller.id],
      processorRecordIds: [processorA.id, processorB.id],
      nature: ['confidentiality'],
      circumstances: ['wrong_recipient'],
      affectedPeopleCount: 150,
      affectedRecordCount: 200,
      clientCounts: [
        { clientId: clientA.id, people: 60, records: 80 },
        { clientId: clientB.id, people: 90, records: 120 },
      ],
      dpcCategory: 'financial',
      eiLevel: 'maximum',
      cbConfidentiality: 0.5,
      consequences: 'Possible misuse of contact details',
      measuresTaken: 'Recall initiated',
      notifyCnil: true,
    });
    expect(created.statusCode).toBe(201);
    const breach = created.json();
    expect(breach.controllerDeadline).toBe('2028-03-28T11:00:00.000Z');
    expect(breach.evaluation.score).toBe(3.5);
    expect(breach.evaluation.level).toBe('high');
    expect(breach.evaluation.flags).toContain('over_100_people');
    expect(breach.processorDeadlines).toHaveLength(2);

    const alertA = await post(app, `/api/v1/orgs/${sourceOrg.id}/breaches/${breach.id}/alerts`, {
      clientId: clientA.id,
      description: 'Alert reserved for Client A',
      measuresTaken: 'Containment for A',
    });
    const alertB = await post(app, `/api/v1/orgs/${sourceOrg.id}/breaches/${breach.id}/alerts`, {
      clientId: clientB.id,
      description: 'Alert reserved for Client B',
      measuresTaken: 'Containment for B',
    });
    expect(alertA.statusCode).toBe(201);
    expect(alertB.statusCode).toBe(201);
    const packageA = (await app.inject({ method: 'GET', url: `/api/v1/orgs/${sourceOrg.id}/alerts/${alertA.json().id}/package`, headers: HEADERS })).json();
    const packageB = (await app.inject({ method: 'GET', url: `/api/v1/orgs/${sourceOrg.id}/alerts/${alertB.json().id}/package`, headers: HEADERS })).json();
    expect(packageA.schema).toBe('astree.processor-alert/v1');
    expect(packageA.content.peopleCount).toBe(60);
    expect(packageA.content.recordCount).toBe(80);
    expect(packageB.content.peopleCount).toBe(90);
    expect(packageA.content.processingAndContract).toContain('CONTRACT-A');
    expect(packageA.content.processingAndContract).not.toContain('CONTRACT-B');
    expect(JSON.stringify(packageA)).not.toContain('Alert reserved for Client B');
    expect(packageA.content.description).not.toContain('Client B');

    const imported = await post(app, `/api/v1/orgs/${targetOrg.id}/imports/processor-alert`, {
      package: packageA,
      receivedAt: '2028-04-15T10:00:00.000Z',
    });
    expect(imported.statusCode).toBe(201);
    expect(imported.json().breach.data.importedFromAlert).toBe(true);
    expect(imported.json().breach.data.awarenessAt).toBe('2028-04-15T10:00:00.000Z');
    expect(imported.json().breach.controllerDeadline).toBe('2028-04-18T10:00:00.000Z');
    expect(imported.json().breach.data.controllerRecordIds).toEqual([]);
    expect(imported.json().explanation).toContain('72');

    const notification = await post(app, `/api/v1/orgs/${targetOrg.id}/breaches/${imported.json().breach.id}/notifications`, {
      nature: 'Confidentiality incident',
      peopleCategories: 'Customers of Client A',
      peopleCount: 60,
      recordCategories: 'Contact records',
      recordCount: 80,
      contactName: 'Fictive DPO',
      contactDetails: 'dpo@example.test',
      likelyConsequences: 'Possible misuse of contact details',
      measures: 'Recall and containment completed',
      awarenessAt: '2028-04-15T10:00:00.000Z',
      lateReason: 'Fictive delayed confirmation',
    });
    expect(notification.statusCode).toBe(201);
    expect(notification.json().ready).toBe(true);
    const sent = await post(app, `/api/v1/orgs/${targetOrg.id}/notifications/${notification.json().id}/send`, {
      sentAt: '2028-04-20T10:00:00.000Z',
      cnilNumber: 'CNIL-FICTIVE-001',
    }, { ...HEADERS, 'if-match': '"1"' });
    expect(sent.statusCode).toBe(200);
    expect(sent.json().status).toBe('sent');
    const complementary = await post(app, `/api/v1/orgs/${targetOrg.id}/breaches/${imported.json().breach.id}/notifications`, {
      parentId: notification.json().id,
      type: 'complementary',
      nature: 'Complementary information',
      peopleCategories: 'Customers of Client A',
      peopleCount: 60,
      recordCategories: 'Contact records',
      recordCount: 80,
      contactName: 'Fictive DPO',
      contactDetails: 'dpo@example.test',
      likelyConsequences: 'No new consequence',
      measures: 'Additional measure',
      awarenessAt: '2028-04-15T10:00:00.000Z',
    });
    expect(complementary.statusCode).toBe(201);
    expect(complementary.json().parentId).toBe(notification.json().id);
    expect(complementary.json().id).not.toBe(notification.json().id);
  });
});
