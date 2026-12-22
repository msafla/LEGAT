import { afterEach, describe, expect, it } from 'vitest';
import { previewCnilCsv, previewCnilXlsx } from '../../src/server/imports/cnil';
import { containsText, extractPdfPageTexts } from '../helpers/pdf-raster';
import { createOrganisation, createTestContext, HEADERS, TEST_NOW, VALID_CONTROLLER_DATA, type TestContext } from '../helpers';

let context: TestContext | undefined;
afterEach(async () => {
  await context?.close();
  context = undefined;
});

async function start() {
  context = await createTestContext();
  const { app, runtime } = context;
  const org = await createOrganisation(app);
  const call = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object, revision?: number) =>
    app.inject({ method, url, headers: { ...HEADERS, ...(revision ? { 'if-match': `"${revision}"` } : {}) }, payload });
  return { app, runtime, org, base: `/api/v1/orgs/${org.id}`, call };
}
type Started = Awaited<ReturnType<typeof start>>;

const SECRET = 'Fictive confidential incident narrative';

async function breachWithFollowUp({ base, call }: Started) {
  const breach = (await call('POST', `${base}/breaches`, { description: SECRET, awarenessAt: '2028-04-14T10:00:00.000Z' })).json();
  const initial = (await call('POST', `${base}/breaches/${breach.id}/notifications`, {})).json();
  const followUp = await call('POST', `${base}/breaches/${breach.id}/notifications`, { parentId: initial.id, type: 'complementary' });
  expect(followUp.statusCode).toBe(201);
  return breach as { id: string };
}

describe('erasure (SPEC §20)', () => {
  it('purges a breach with follow-up notifications and leaves no erased content behind', async () => {
    const started = await start();
    const { org, runtime, call, base } = started;
    const breach = await breachWithFollowUp(started);
    expect((await call('POST', `${base}/breaches/${breach.id}/close`, { reason: 'Handled' }, 1)).statusCode).toBe(200);
    const db = runtime.db.db;
    db.prepare("UPDATE breaches SET data_json = json_set(data_json, '$.closedAt', '2020-01-01T00:00:00.000Z') WHERE id = ?").run(breach.id);
    const auditRows = (db.prepare('SELECT COUNT(*) AS n FROM audit_events').get() as { n: number }).n;

    const purge = await call('POST', `/internal/ui/orgs/${org.id}/retention/purge`, {
      entityIds: [breach.id], confirmation: 'EFFACER', adminConfirmation: 'CONFIRMED',
    });
    expect(purge.statusCode).toBe(200);
    for (const [table, column] of [
      ['audit_events', "COALESCE(before_json, '') || COALESCE(after_json, '')"],
      ['events', 'payload_json'],
      ['idempotency_keys', 'response_json'],
    ] as const) {
      const leak = db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE instr(${column}, ?) > 0`).get(SECRET) as { n: number };
      expect(leak.n, table).toBe(0);
    }
    // The trace itself survives: no journal row disappears.
    expect((db.prepare('SELECT COUNT(*) AS n FROM audit_events').get() as { n: number }).n).toBeGreaterThan(auditRows);
    const created = db.prepare("SELECT action, actor FROM audit_events WHERE entity_id = ? AND action = 'create'").get(breach.id);
    expect(created).toEqual({ action: 'create', actor: 'local' });
  });

  it('keeps the journals append-only for anything that was not erased', async () => {
    const started = await start();
    await breachWithFollowUp(started);
    const db = started.runtime.db.db;
    expect(() => db.prepare('UPDATE audit_events SET before_json = NULL, after_json = NULL').run()).toThrow(/audit_append_only/);
    expect(() => db.prepare("UPDATE audit_events SET actor = 'someone'").run()).toThrow(/audit_append_only/);
    expect(() => db.prepare('DELETE FROM audit_events').run()).toThrow(/audit_append_only/);
    expect(() => db.prepare("UPDATE events SET payload_json = '{}'").run()).toThrow(/events_append_only/);
  });

  it('deletes an organisation holding client alerts and follow-up notifications', async () => {
    const started = await start();
    const { org, call, base } = started;
    await breachWithFollowUp(started);
    const client = (await call('POST', `${base}/parties`, { name: 'Fictive client', types: ['client'] })).json();
    const record = (await call('POST', `${base}/processor-records`, { name: 'Payroll', clientId: client.id })).json();
    const breach = (await call('POST', `${base}/breaches`, { description: 'x', processorRecordIds: [record.id] })).json();
    expect((await call('POST', `${base}/breaches/${breach.id}/alerts`, { clientId: client.id })).statusCode).toBe(201);
    const deleted = await call('POST', `/internal/ui/orgs/${org.id}/delete`, {
      confirmationName: 'Fictive Organisation', exportConfirmed: true, doubleConfirmation: 'DELETE',
    });
    expect(deleted.statusCode).toBe(200);
  });
});

describe('breach lifecycle', () => {
  it('sets the closing date itself: it cannot be backdated or restarted', async () => {
    const { call, base } = await start();
    const breach = (await call('POST', `${base}/breaches`, { description: 'x', closedAt: '2000-01-01T00:00:00.000Z' })).json();
    expect(breach.data.closedAt).toBeUndefined();
    await call('POST', `${base}/breaches/${breach.id}/close`, { reason: 'Handled' }, 1);
    const edited = await call('PATCH', `${base}/breaches/${breach.id}`, { closedAt: '2000-01-01T00:00:00.000Z', closureReason: 'other' }, 2);
    expect(edited.json().data).toMatchObject({ closedAt: TEST_NOW, closureReason: 'Handled' });
    expect((await call('POST', `${base}/breaches/${breach.id}/close`, { reason: 'Again' }, 3)).statusCode).toBe(409);
  });

  it('stops the CNIL countdown when the notification is recorded and flags only a real delay', async () => {
    const { call, base } = await start();
    await call('PATCH', base, { dpo: { designated: true, name: 'Fictive DPO', contact: 'dpo@example.invalid' } }, 1);
    const record = (await call('POST', `${base}/controller-records`, VALID_CONTROLLER_DATA)).json();
    const breach = (await call('POST', `${base}/breaches`, {
      description: 'x', awarenessAt: '2028-04-10T10:00:00.000Z', notifyCnil: true, nature: ['confidentiality'], circumstances: ['lost_equipment'],
      controllerRecordIds: [record.id], affectedPeopleCount: 10, affectedRecordCount: 10,
      consequences: 'Fictive consequence', measuresTaken: 'Fictive measure',
    })).json();
    const late = (value: { guidance: { warnings: Array<{ code: string }> } }) =>
      value.guidance.warnings.some((warning) => warning.code === 'late_notification_reason_missing');
    expect(breach.cnilNotifiedAt).toBeNull();
    expect(late(breach)).toBe(true);
    const draft = (await call('POST', `${base}/breaches/${breach.id}/notifications`, {})).json();
    // The dossier is a French document: technical codes never reach it.
    expect(draft.data.nature).toBe('Perte de confidentialité');
    expect(draft.data.circumstances).toBe('Perte ou vol d’équipement');
    const sent = await call('POST', `/api/v1/orgs/${breach.orgId}/notifications/${draft.id}/send`, { sentAt: '2028-04-12T10:00:00.000Z' }, 1);
    expect(sent.statusCode).toBe(200);
    const after = (await call('GET', `${base}/breaches/${breach.id}`)).json();
    expect(after.cnilNotifiedAt).toBe('2028-04-12T10:00:00.000Z');
    expect(late(after)).toBe(false);
  });
});

describe('partial updates', () => {
  it('clears a field with null, keeps an omitted one and still rejects unknown fields', async () => {
    const { call, base } = await start();
    const record = (await call('POST', `${base}/controller-records`, { ...VALID_CONTROLLER_DATA, reviewDate: '2029-01-01', dpiaReference: 'DPIA-1' })).json();
    const updated = await call('PATCH', `${base}/controller-records/${record.id}`, { reviewDate: null, recipientNames: null }, 1);
    expect(updated.statusCode).toBe(200);
    expect(updated.json().data.reviewDate).toBeUndefined();
    expect(updated.json().data.recipientNames).toEqual([]);
    expect(updated.json().data.dpiaReference).toBe('DPIA-1');
    expect((await call('PATCH', `${base}/controller-records/${record.id}`, { unknown: null }, 2)).statusCode).toBe(422);
  });

  it('invalidates a confirmed DPIA screening when the record changes', async () => {
    const { call, base } = await start();
    const record = (await call('POST', `${base}/controller-records`, VALID_CONTROLLER_DATA)).json();
    const url = `${base}/controller-records/${record.id}`;
    const saved = await context?.app.inject({ method: 'PUT', url: `${url}/dpia`, headers: HEADERS, payload: { criteria: [], confirmed: true } });
    expect(saved?.json().confirmed).toBe(true);
    await call('PATCH', url, { name: 'Changed' }, 1);
    expect((await call('GET', `${url}/dpia`)).json().confirmed).toBe(false);
  });
});

describe('obligations', () => {
  it('withdraws an override with its revision and refuses an unknown obligation', async () => {
    const { call, base } = await start();
    const overridden = await call('POST', `${base}/obligations/rights/override`, { obligation: 'rights', justification: 'Fictive reason' });
    expect(overridden.json()).toMatchObject({ status: 'not_applicable', overridden: true, override: { revision: 1, author: 'local' } });
    expect((await call('DELETE', `${base}/obligations/rights/override`, undefined, 9)).statusCode).toBe(412);
    const cleared = await call('DELETE', `${base}/obligations/rights/override`, undefined, 1);
    expect(cleared.json()).toMatchObject({ status: 'applicable', overridden: false });
    expect((await call('POST', `${base}/obligations/invented/override`, { obligation: 'invented', justification: 'x' })).statusCode).toBe(404);
  });

  it('names the records and ignores closed ones', async () => {
    const { call, base } = await start();
    const party = (await call('POST', `${base}/parties`, { name: 'Fictive Hosting', types: ['processor'] })).json();
    const record = (await call('POST', `${base}/controller-records`, {
      ...VALID_CONTROLLER_DATA, residualHighRisk: true, processorIds: [party.id], transfers: [{ country: 'US', recipient: 'Fictive', guarantee: 'scc' }],
    })).json();
    const read = async () =>
      new Map(((await call('GET', `${base}/obligations`)).json().items as Array<{ id: string; status: string; alerts: string[] }>).map((item) => [item.id, item]));
    const live = await read();
    expect(live.get('prior_consultation')?.alerts).toEqual(['Consultation préalable requise (Recruitment application management)']);
    expect(live.get('processor_contracts')?.alerts).toEqual(['Contrat absent (Fictive Hosting)']);
    expect(live.get('transfers')).toMatchObject({ status: 'applicable', alerts: [] });
    await call('POST', `${base}/controller-records/${record.id}/validate`, {}, 1);
    expect((await call('POST', `${base}/controller-records/${record.id}/close`, {}, 2)).statusCode).toBe(200);
    expect((await call('POST', `${base}/controller-records/${record.id}/close`, {}, 3)).statusCode).toBe(409);
    expect((await read()).get('transfers')?.status).toBe('not_applicable');
  });
});

describe('register exports and CNIL imports', () => {
  it('exports every record, with names instead of identifiers and the Article 30.1.a identity', async () => {
    const { call, base } = await start();
    await call('PATCH', base, { address: '1 rue Fictive, Paris', dpo: { designated: true, name: 'Fictive DPO', contact: 'dpo@example.invalid' } }, 1);
    const party = (await call('POST', `${base}/parties`, { name: 'Fictive Hosting', types: ['processor'] })).json();
    for (let index = 0; index < 101; index += 1) {
      await call('POST', `${base}/controller-records`, { ...VALID_CONTROLLER_DATA, name: `Record ${index}`, processorIds: [party.id] });
    }
    const json = await call('GET', `${base}/exports/controller-records?format=json`);
    expect(json.json().items).toHaveLength(101);
    const csv = (await call('GET', `${base}/exports/controller-records?format=csv`)).body;
    expect(csv).toContain('Finalités');
    expect(csv).toContain('Fictive Hosting');
    expect(csv).not.toContain(party.id);
    expect(csv).not.toContain('{""');

    const id = json.json().items[0].id as string;
    const pdf = await call('GET', `${base}/controller-records/${id}/export?format=pdf`);
    const pages = await extractPdfPageTexts(Uint8Array.from(pdf.rawPayload));
    for (const text of ['1 rue Fictive', 'Fictive DPO', 'Fictive Hosting']) expect(containsText(pages.join('\n'), text), text).toBe(true);
  }, 60_000);

  it('neutralises spreadsheet formulas and reads its own CSV back', async () => {
    const { call, base } = await start();
    await call('POST', `${base}/controller-records`, { ...VALID_CONTROLLER_DATA, name: '=HYPERLINK("http://example.invalid")', reviewDate: '2029-02-03' });
    const csv = (await call('GET', `${base}/exports/controller-records?format=csv`)).body;
    expect(csv).toContain(`"'=HYPERLINK(`);
    const [row] = previewCnilCsv(csv).rows;
    expect(row?.errors).toEqual([]);
    expect(row?.data).toMatchObject({
      name: '=HYPERLINK("http://example.invalid")',
      purposes: [{ text: 'Evaluate applications for open positions' }],
      recipientNames: ['Human resources team'],
      securityMeasures: ['Role-based access control', 'Encryption at rest'],
    });
    expect(row?.data.retentions?.[0]?.category).toBe('Identity and contact details');
  });

  it('accepts accented titles, semicolons, French dates and empty spreadsheet cells', async () => {
    const csv = previewCnilCsv('Nom du traitement;Finalité;Destinataires;Date de revue;Couleur\r\nPaie;Verser les salaires;Aucun;03/02/2029;bleu\r\n');
    expect(csv.rows[0]?.data).toEqual({ name: 'Paie', purposes: [{ text: 'Verser les salaires' }], noRecipients: true, reviewDate: '2029-02-03' });
    expect(csv.ignoredColumns).toEqual(['Couleur']);

    const { Workbook } = await import('exceljs');
    const workbook = new Workbook();
    const sheet = workbook.addWorksheet('Registre');
    sheet.addRow(['Nom du traitement', 'Finalités', 'Mesures de sécurité', 'Date de revue']);
    sheet.addRow([{ richText: [{ text: 'Pa' }, { text: 'ie' }] }, null, 'Chiffrement', new Date('2029-02-03T00:00:00.000Z')]);
    const xlsx = await previewCnilXlsx(Buffer.from(await workbook.xlsx.writeBuffer()).toString('base64'));
    expect(xlsx.rows[0]).toMatchObject({ data: { name: 'Paie', securityMeasures: ['Chiffrement'], reviewDate: '2029-02-03' }, errors: [] });
    expect(xlsx.rows[0]?.data.purposes).toBeUndefined();
  });
});
