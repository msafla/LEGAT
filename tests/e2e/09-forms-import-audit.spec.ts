/**
 * E2E — structured record form, emptied fields, unsaved edits, local time
 * entry, register import and audit journal, all driven from the interface.
 */
import { expect, test } from '@playwright/test';
import type { APIRequestContext, Page } from '@playwright/test';

const ORIGIN = 'http://127.0.0.1:4318';
const API = `${ORIGIN}/api/v1`;
const HEADERS = { Origin: ORIGIN, 'X-Astree-Request': '1', 'Content-Type': 'application/json', 'Accept-Language': 'fr' };
const ORG_NAME = 'E2E Forms Org (fictif)';

type Json = Record<string, unknown>;

async function call(request: APIRequestContext, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const response = await request.fetch(`${API}${path}`, {
    method,
    headers: { ...HEADERS, ...headers },
    data: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status(), json: (await response.json()) as Json };
}

async function prepare(request: APIRequestContext): Promise<string> {
  const instance = await call(request, 'GET', '/instance');
  if (instance.json.onboarded !== true || instance.json.mode !== 'multiple') {
    const updated = await call(request, 'PUT', '/instance', { mode: 'multiple', language: 'fr', onboarded: true }, { 'If-Match': `"${String(instance.json.revision)}"` });
    expect(updated.status).toBe(200);
  }
  const orgs = await call(request, 'GET', '/orgs');
  const existing = (orgs.json.items as Json[]).find((org) => org.name === ORG_NAME);
  if (existing) return existing.id as string;
  const created = await call(request, 'POST', '/orgs', { name: ORG_NAME, roles: ['controller'], exportLanguage: 'fr' });
  expect(created.status).toBe(201);
  return created.json.id as string;
}

async function open(page: Page, orgId: string, hash: string): Promise<void> {
  await page.addInitScript((id) => localStorage.setItem('astree.orgId', id), orgId);
  await page.goto(`/${hash}`);
}

test.describe('forms, import and audit journal', () => {
  test('a controller record is written, emptied and validated without any JSON', async ({ page, request }) => {
    const orgId = await prepare(request);
    const created = await call(request, 'POST', `/orgs/${orgId}/controller-records`, { name: 'Suivi des candidatures reçues (fictif)' });
    const path = `/orgs/${orgId}/controller-records/${created.json.id as string}`;
    await open(page, orgId, `#/records/controller/${created.json.id as string}`);

    // Spaces and new lines typed on the keyboard are kept.
    await page.locator('#rec-subjects').pressSequentially('Candidats externes\nAnciens stagiaires');
    await expect(page.locator('#rec-subjects')).toHaveValue('Candidats externes\nAnciens stagiaires');
    await page.locator('#rec-security').pressSequentially('Accès par mot de passe\nSauvegarde chiffrée');

    await page.getByRole('button', { name: 'Ajouter une ligne' }).first().click();
    await page.locator('#purpose-text-0').fill('Évaluer les candidatures');
    await page.locator('#purpose-basis-0').selectOption('legitimate_interest');
    await page.locator('#purpose-interest-0').fill('Recruter les personnes adaptées aux postes');
    await page.getByRole('button', { name: 'Ajouter une ligne' }).nth(1).click();
    await page.locator('#dc-name-0').fill('Curriculum vitae');
    await page.locator('#rec-no-recipients').check();

    await page.getByRole('button', { name: 'Ajouter une durée' }).click();
    await page.locator('#retention-category-0').fill('Curriculum vitae');
    await page.locator('#retention-active-0').fill('2 ans');
    await page.locator('#retention-start-0').fill('Dernier contact');

    await page.getByRole('button', { name: 'Ajouter un transfert' }).click();
    await page.locator('#transfer-country-0').fill('Canada');
    await page.locator('#transfer-recipient-0').fill('Hébergeur fictif');
    await page.locator('#transfer-guarantee-0').selectOption('adequacy');

    await expect(page.getByText(/Modifications non enregistrées/)).toBeVisible();
    await page.getByRole('button', { name: 'Enregistrer le brouillon' }).click();
    await expect(page.getByText(/Modifications non enregistrées/)).toHaveCount(0);
    let data = (await call(request, 'GET', path)).json.data as Json;
    expect(data.dataSubjectCategories).toEqual(['Candidats externes', 'Anciens stagiaires']);
    expect(data.retentions).toEqual([{ category: 'Curriculum vitae', activeDuration: '2 ans', startPoint: 'Dernier contact' }]);
    expect(data.transfers).toEqual([{ country: 'Canada', recipient: 'Hébergeur fictif', guarantee: 'adequacy' }]);

    // Removing a row really clears the stored field; validating saves the pending edits first.
    await page
      .locator('div.items-start', { has: page.locator('#transfer-country-0') })
      .last()
      .getByRole('button', { name: 'Retirer' })
      .click();
    await page.locator('#rec-review').fill('2030-01-15');
    await page.getByRole('button', { name: 'Valider la fiche' }).click();
    await expect(page.getByText('Fiche validée : elle devient la version de référence du registre.')).toBeVisible();
    const record = (await call(request, 'GET', path)).json;
    data = record.data as Json;
    expect(record.status).toBe('validated');
    expect(data.transfers ?? []).toEqual([]);
    expect(data.reviewDate).toBe('2030-01-15');
  });

  test('awareness time is entered in local time and starts the exact 72 h clock', async ({ page, request }) => {
    const orgId = await prepare(request);
    await open(page, orgId, '#/breaches');
    await page.getByRole('button', { name: 'Déclarer une violation' }).click();
    await page.locator('#new-breach-awareness').fill('2026-07-10T14:30');
    await page.locator('#new-breach-description').fill('Courriel envoyé au mauvais destinataire (fictif)');
    await page.getByRole('dialog').getByRole('button', { name: 'Créer' }).click();
    await expect(page).toHaveURL(/#\/breaches\/.+/);
    const breach = (await call(request, 'GET', `/orgs/${orgId}/breaches/${page.url().split('/').pop() ?? ''}`)).json;
    // 14:30 in Paris in July is 12:30 UTC.
    expect((breach.data as Json).awarenessAt).toBe('2026-07-10T12:30:00.000Z');
    await expect(page.locator('#br-awareness')).toHaveValue('2026-07-10T14:30');

    // An unsaved edit survives the addition of a chronology event.
    await page.locator('#br-detection').fill('Signalement interne');
    await page.getByRole('tab', { name: 'Suivi' }).click();
    await page.locator('#event-label').fill('Boîte de réception vérifiée');
    await page.getByRole('button', { name: 'Ajouter un événement' }).click();
    await expect(page.getByText('Boîte de réception vérifiée')).toBeVisible();
    await expect(page.getByText('Violation enregistrée')).toBeVisible();
    await page.getByRole('tab', { name: 'Qualification' }).click();
    await expect(page.locator('#br-detection')).toHaveValue('Signalement interne');
  });

  test('a French CSV register is previewed, imported as drafts and audited', async ({ page, request }) => {
    const orgId = await prepare(request);
    await open(page, orgId, '#/records/controller');
    await page.getByText('Importer un registre existant').click();
    // Windows-1252 bytes and semicolons: what a French spreadsheet saves.
    const csv = 'Nom du traitement;Finalités;Catégories de personnes concernées;Couleur\nGestion de la paie des salariés;Établir les bulletins;Salariés;bleu\n';
    await page.locator('#register-import-file').setInputFiles({ name: 'registre.csv', mimeType: 'text/csv', buffer: Buffer.from(csv, 'latin1') });
    await expect(page.getByText(/1 fiche\(s\) prête\(s\)/)).toBeVisible();
    await expect(page.getByText(/Colonnes non reconnues.*Couleur/)).toBeVisible();
    await page.getByRole('button', { name: /Créer les brouillons/ }).click();
    await expect(page.getByRole('link', { name: 'Gestion de la paie des salariés' }).first()).toBeVisible();

    await page.getByRole('link', { name: 'Mon organisation' }).click();
    await page.getByRole('tab', { name: 'Journal d’audit' }).click();
    await expect(page.getByText('Fiche responsable').first()).toBeVisible();
  });

  test('keyboard skip link keeps the current screen', async ({ page, request }) => {
    const orgId = await prepare(request);
    await open(page, orgId, '#/obligations');
    await expect(page.getByRole('heading', { name: 'Mes obligations' })).toBeVisible();
    await page.getByRole('button', { name: 'Aller au contenu' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#main-content')).toBeFocused();
    await expect(page).toHaveURL(/#\/obligations/);
  });

  test('no screen scrolls sideways on a 375 px phone', async ({ page, request }) => {
    const orgId = await prepare(request);
    await page.setViewportSize({ width: 375, height: 800 });
    await open(page, orgId, '#/');
    for (const hash of ['/', '/organisation', '/records/controller', '/breaches', '/obligations', '/definitions', '/keys', '/backups', '/retention', '/ai', '/search']) {
      await page.evaluate((value) => {
        window.location.hash = value;
      }, `#${hash}`);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await page.waitForLoadState('networkidle');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, hash).toBeLessThanOrEqual(0);
    }
  });
});
