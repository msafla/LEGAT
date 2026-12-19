/**
 * Deterministic demo dataset (SPEC §28) and demo-database marker helpers.
 *
 * The dataset is purely declarative: `seed-demo.ts` executes it through the
 * real HTTP API (zod validation, domain rules, audit) — nothing here writes
 * rows directly. All people, organisations and incidents are fictitious and
 * dated 2028; the demo clock is frozen at `DEMO_CLOCK` (2028-04-15T10:00:00Z,
 * Europe/Paris) by `ASTREE_DEMO=1`.
 *
 * Symbolic references (`key`, `*Ref` fields) are resolved to server-generated
 * ids by the seeder: party keys inside `processorIds` / `subprocessorIds` /
 * `jointControllerIds` / `recipientIds`, `clientRef` on processor records and
 * alerts, `*RecordRefs` / `clientCountRefs` on breaches, `orgRefs` on keys.
 *
 * The marker file `<dataDir>/demo-seed.json` is the only proof that a database
 * was seeded as a demo: `reset-demo.ts` refuses to touch a database without a
 * valid marker (SPEC §30.5 — never reset a non-demo database implicitly).
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { z } from 'zod';
import type { InstanceSettingsInput } from '../src/shared/schemas';
import type { ApiScopeSchema } from '../src/shared/gdpr';
import type {
  BreachData,
  CnilNotificationInput,
  ControllerRecordData,
  DpiaScreeningInput,
  MemberCreate,
  OrganisationInput,
  PartyInput,
  ProcessorAlertInput,
  ProcessorRecordData,
} from '../src/shared/gdpr';
import { DEMO_CLOCK } from '../src/shared/limits';

export { DEMO_CLOCK };

/** Scope union, mirrored from the schema (src/web/lib/types.ts does the same). */
export type ApiScope = z.infer<typeof ApiScopeSchema>;

export const DEMO_DATASET_ID = 'demo-v2';
export const DEMO_MARKER = 'astree-demo-seed';
export const DEMO_MARKER_FILE = 'demo-seed.json';
const MARKER_VERSION = 1;

export type DemoMarker = {
  marker: typeof DEMO_MARKER;
  version: number;
  dataset: string;
  demoClock: string;
  contentVersion: string;
  seededAt: string;
  organisations: Array<{ key: string; id: string; name: string }>;
  breaches: Array<{ key: string; orgKey: string; id: string }>;
};

export function markerPath(dataDir: string): string {
  return join(dataDir, DEMO_MARKER_FILE);
}

export function readDemoMarker(dataDir: string): DemoMarker | null {
  const path = markerPath(dataDir);
  if (!existsSync(path)) return null;
  try {
    const value = JSON.parse(readFileSync(path, 'utf8')) as Partial<DemoMarker>;
    if (value.marker !== DEMO_MARKER || value.version !== MARKER_VERSION) return null;
    return value as DemoMarker;
  } catch {
    return null;
  }
}

export function writeDemoMarker(dataDir: string, marker: DemoMarker): void {
  writeFileSync(markerPath(dataDir), `${JSON.stringify(marker, null, 2)}\n`, { mode: 0o600 });
}

export function removeDemoMarker(dataDir: string): void {
  rmSync(markerPath(dataDir), { force: true });
}

/** True only when a valid demo marker sits next to the database. */
export function isDemoDataDir(dataDir: string): boolean {
  return readDemoMarker(dataDir) !== null;
}

/** SQLite files that make up the database (main + WAL sidecars). */
export function databaseFiles(dataDir: string): string[] {
  return ['astree.sqlite', 'astree.sqlite-wal', 'astree.sqlite-shm', 'astree.sqlite-journal']
    .map((name) => join(dataDir, name))
    .filter((path) => existsSync(path));
}

export function databaseExists(dataDir: string): boolean {
  return existsSync(join(dataDir, 'astree.sqlite'));
}

/* ------------------------------------------------------------------------- */
/* Dataset types                                                             */
/* ------------------------------------------------------------------------- */

export type DemoParty = { key: string; input: PartyInput };

export type DemoControllerRecord = {
  key: string;
  /** Id-array fields may contain party keys of the same org (resolved at seed time). */
  input: ControllerRecordData;
  /** Optional DPIA screening saved on the record (PUT .../dpia). */
  dpia?: DpiaScreeningInput;
};

export type DemoProcessorRecord = {
  key: string;
  clientRef: string;
  /** `subprocessorIds` may contain party keys of the same org. */
  input: Omit<ProcessorRecordData, 'clientId'>;
};

export type DemoMember = {
  key: string;
  input: MemberCreate;
};

export type DemoOrg = {
  key: string;
  input: OrganisationInput;
  members: DemoMember[];
  parties: DemoParty[];
  controllerRecords: DemoControllerRecord[];
  processorRecords: DemoProcessorRecord[];
};

export type DemoBreach = {
  key: string;
  orgRef: string;
  input: Omit<BreachData, 'controllerRecordIds' | 'processorRecordIds' | 'clientCounts'> & {
    controllerRecordRefs?: string[];
    processorRecordRefs?: string[];
    clientCountRefs?: Array<{ clientRef: string; people: number; records: number }>;
  };
  events?: Array<{ at?: string; label: string; details?: string }>;
  /** CNIL notification dossier prepared on the controller side (never sent). */
  notification?: CnilNotificationInput;
  /** Processor alert package prepared for one client (never sent). */
  alert?: { clientRef: string; input: Omit<ProcessorAlertInput, 'clientId'> };
};

export type DemoApiKey = {
  key: string;
  label: string;
  type: 'integration' | 'assistant_ai';
  scopes: ApiScope[];
  orgRefs: string[];
  expiresAt?: string;
};

export type DemoDataset = {
  id: string;
  instance: InstanceSettingsInput;
  organisations: DemoOrg[];
  breaches: DemoBreach[];
  keys: DemoApiKey[];
};

/* ------------------------------------------------------------------------- */
/* The dataset (SPEC §28)                                                    */
/* ------------------------------------------------------------------------- */

export const DEMO_DATASET: DemoDataset = {
  id: DEMO_DATASET_ID,
  // Multi-organisation mode, French UI, onboarding completed.
  instance: { mode: 'multiple', language: 'fr', onboarded: true },
  organisations: [
    {
      // Controller-only public body: triggers the mandatory-DPO obligation
      // (art. 37.1.a) with a designated but not CNIL-declared DPO.
      key: 'valclair',
      input: {
        name: 'Mairie de Valclair (fictif)',
        siren: '123456789',
        address: '1 place de la République\n67000 Valclair (fictif)',
        country: 'France',
        sector: 'Administration publique',
        publicBody: true,
        establishedInEu: true,
        targetsPeopleInEu: false,
        workforceBand: '50_249',
        roles: ['controller'],
        exportLanguage: 'fr',
        timezone: 'Europe/Paris',
        retentionYears: 5,
        breachContact: 'rgpd@valclair.example.test',
        dpo: {
          designated: true,
          mandatory: true,
          internal: true,
          name: 'Camille Dupont (fictif)',
          contact: 'dpo@valclair.example.test',
          designationDate: '2028-01-15',
          coordinatesPublished: true,
          // Deliberately no cnilDeclarationDate: raises the art. 37.7 alert.
        },
      },
      parties: [
        {
          key: 'novarray-party',
          input: {
            name: 'Novarray Conseil (fictif)',
            country: 'France',
            contact: 'contact@novarray.example.test',
            dataProtectionContact: 'dpo@novarray.example.test',
            types: ['processor'],
            contractReference: 'CONTRAAT-2028-041',
            contractDate: '2028-01-10',
            alertHours: 48,
            language: 'fr',
          },
        },
      ],
      controllerRecords: [
        {
          // DPIA-needed record: sensitive data + minors + large scale give three
          // WP248 criteria; the confirmed screening concludes "required" and no
          // dpiaReference is set, so the AIPD obligation raises an alert.
          key: 'cantine',
          input: {
            name: 'Inscriptions et facturation de la cantine scolaire',
            purposes: [
              {
                text: 'Gérer les inscriptions, les régimes alimentaires et la facturation de la cantine scolaire',
                legalBasis: 'public_task',
                coreActivity: true,
              },
            ],
            dataSubjectCategories: ['Enfants scolarisés', 'Parents et représentants légaux'],
            vulnerablePeople: true,
            minors: true,
            volumeBand: '1000_10000',
            dataCategories: [
              { name: 'Identité et coordonnées des familles' },
              {
                name: 'Régime alimentaire et données de santé',
                sensitive: true,
                article92Condition: 'Art. 9.2.a — autorisation explicite des représentants légaux',
              },
            ],
            source: 'person',
            recipientNames: ['Service cantine municipal'],
            processorIds: ['novarray-party'],
            retentions: [
              {
                category: 'Dossiers d’inscription cantine',
                activeDuration: 'Durée de la scolarité de l’enfant',
                archiveDuration: '1 an après la sortie de l’établissement',
                startPoint: 'Dernière inscription',
              },
            ],
            securityMeasures: [
              'Accès par rôles et habilitations',
              'Chiffrement au repos des postes',
              'Journalisation des accès',
            ],
            reviewDate: '2029-04-15',
          },
          dpia: {
            criteria: ['sensitive_data', 'vulnerable_people', 'large_scale'],
            confirmed: true,
          },
        },
        {
          key: 'candidatures',
          input: {
            name: 'Gestion des candidatures aux offres d’emploi',
            purposes: [
              {
                text: 'Évaluer les candidatures reçues pour pourvoir les postes ouverts',
                legalBasis: 'legitimate_interest',
                legitimateInterest: 'Pourvoir les postes ouverts avec des candidats qualifiés',
              },
            ],
            dataSubjectCategories: ['Candidats aux offres d’emploi'],
            dataCategories: [{ name: 'Identité, coordonnées et curriculum vitæ' }],
            source: 'person',
            recipientNames: ['Service ressources humaines'],
            retentions: [
              {
                category: 'Candidatures',
                activeDuration: '2 ans',
                startPoint: 'Dernier contact avec le candidat',
              },
            ],
            securityMeasures: ['Accès restreint au service RH', 'Chiffrement au repos'],
            reviewDate: '2029-04-15',
          },
        },
      ],
      processorRecords: [],
      members: [
        {
          key: 'camille-admin',
          input: {
            subject: 'camille.dupont',
            provider: 'ldap',
            displayName: 'Camille Dupont (fictif)',
            email: 'camille.dupont@valclair.example.test',
            role: 'org_admin',
          },
        },
        {
          key: 'luc-reader',
          input: {
            subject: 'luc.bernard',
            provider: 'oidc',
            displayName: 'Luc Bernard (fictif)',
            email: 'luc.bernard@valclair.example.test',
            role: 'reader',
          },
        },
      ],
    },
    {
      // Both controller and processor (SPEC §28): holds the two-part breach
      // (CNIL notification on the controller side, client alert package on the
      // processor side).
      key: 'novarray',
      input: {
        name: 'Novarray Conseil (fictif)',
        siren: '987654321',
        address: '22 rue des Lilas\n69000 Lyon (fictif)',
        country: 'France',
        sector: 'Conseil et externalisation',
        publicBody: false,
        establishedInEu: true,
        targetsPeopleInEu: false,
        workforceBand: '10_49',
        roles: ['controller', 'processor'],
        exportLanguage: 'fr',
        timezone: 'Europe/Paris',
        retentionYears: 5,
        breachContact: 'security@novarray.example.test',
        dpo: {
          designated: true,
          internal: false,
          name: 'Alex Martin (fictif)',
          contact: 'dpo@novarray.example.test',
          designationDate: '2028-01-05',
          cnilDeclarationDate: '2028-02-01',
          cnilDesignationNumber: 'DPO-FICTIF-2028-001',
          coordinatesPublished: true,
        },
      },
      parties: [
        {
          key: 'valclair-client',
          input: {
            name: 'Mairie de Valclair (fictif)',
            country: 'France',
            contact: 'marchés@valclair.example.test',
            dataProtectionContact: 'dpo@valclair.example.test',
            types: ['client'],
            contractReference: 'CONTRAAT-2028-041',
            contractDate: '2028-01-10',
            alertHours: 48,
            language: 'fr',
          },
        },
        {
          key: 'cloud-sub',
          input: {
            name: 'Nuage Hexagonal SARL (fictif)',
            country: 'France',
            contact: 'support@nuage-hexagonal.example.test',
            types: ['subprocessor'],
            contractReference: 'SOUS-TRAIT-2028-007',
            contractDate: '2028-01-12',
          },
        },
      ],
      controllerRecords: [
        {
          key: 'conseil-rgpd',
          input: {
            name: 'Conseil RGPD et tenue des registres pour les clients',
            purposes: [
              {
                text: 'Fournir le conseil RGPD et tenir les registres pour le compte des clients',
                legalBasis: 'contract',
                coreActivity: true,
              },
            ],
            dataSubjectCategories: ['Contacts professionnels des clients'],
            dataCategories: [{ name: 'Coordonnées professionnelles' }],
            source: 'third_party',
            noRecipients: true,
            retentions: [
              {
                category: 'Dossiers de conseil',
                activeDuration: 'Durée du contrat',
                archiveDuration: '5 ans',
                startPoint: 'Fin du contrat',
              },
            ],
            securityMeasures: [
              'MFA sur tous les comptes',
              'Chiffrement au repos',
              'Sauvegardes chiffrées quotidiennes',
            ],
            reviewDate: '2029-04-15',
          },
        },
      ],
      processorRecords: [
        {
          key: 'paie-valclair',
          clientRef: 'valclair-client',
          input: {
            name: 'Paie et déclarations sociales — Mairie de Valclair',
            processingCategories: [
              'Calcul et édition des bulletins de paie',
              'Déclarations sociales nominatives (DSN)',
            ],
            subprocessorIds: ['cloud-sub'],
            authorizationType: 'general',
            authorizationDate: '2028-01-10',
            securityMeasures: [
              'MFA',
              'Chiffrement au repos',
              'Journalisation des accès',
              'Sauvegarde quotidienne',
            ],
            contractReference: 'CONTRAAT-2028-041',
            contractDate: '2028-01-10',
            article283Clauses: [
              'instructions_documented',
              'confidentiality',
              'security',
              'subprocessing_authorization',
              'assistance_rights',
              'breach_notification',
              'delete_or_return',
            ],
            alertHours: 48,
            reviewDate: '2029-04-15',
          },
        },
      ],
      members: [
        {
          key: 'alex-admin',
          input: {
            subject: 'alex.martin',
            provider: 'ldap',
            displayName: 'Alex Martin (fictif)',
            email: 'alex.martin@novarray.example.test',
            role: 'org_admin',
          },
        },
        {
          key: 'camille-writer',
          input: {
            subject: 'camille.dupont',
            provider: 'ldap',
            displayName: 'Camille Dupont (fictif)',
            email: 'camille.dupont@valclair.example.test',
            role: 'writer',
          },
        },
      ],
    },
  ],
  breaches: [
    {
      // Two-part breach (SPEC §28): linked to both a controller record and a
      // processor record, so the 72 h CNIL countdown (controller side) and the
      // 48 h contractual client countdown (processor side) both run. Awareness
      // is 2028-04-14T08:30Z: at the frozen demo clock (2028-04-15T10:00Z) the
      // 72 h deadline (2028-04-17T08:30Z) has not passed, so no late reason is
      // required. ENISA: SE = 3 (financial) × 1 (maximum) + 0.5 = 3.5 → high.
      key: 'paie-leak',
      orgRef: 'novarray',
      input: {
        awarenessAt: '2028-04-14T08:30:00.000Z',
        description: 'Envoi par erreur du fichier de paie d’avril 2028 à un destinataire externe non autorisé (fictif).',
        detectionMode: 'Signalement interne',
        detectedBy: 'Responsable paie (fictif)',
        startedAt: '2028-04-14T08:00:00.000Z',
        endedAt: '2028-04-14T09:05:00.000Z',
        ongoing: false,
        controllerRecordRefs: ['conseil-rgpd'],
        processorRecordRefs: ['paie-valclair'],
        nature: ['confidentiality'],
        circumstances: ['wrong_recipient'],
        origin: 'internal',
        originIntent: 'accidental',
        affectedPeopleCount: 240,
        affectedRecordCount: 480,
        clientCountRefs: [{ clientRef: 'valclair-client', people: 240, records: 480 }],
        dpcCategory: 'financial',
        eiLevel: 'maximum',
        cbConfidentiality: 0.5,
        consequences: 'Utilisation possible des données de paie à des fins de fraude ou d’usurpation d’identité (fictif).',
        measuresTaken: 'Rappel du message demandé au destinataire ; accès au fichier révoqué ; analyse des journaux finalisée (fictif).',
        measuresPlanned: 'Double validation des envois de fichiers sensibles et formation renforcée (fictif).',
        notifyCnil: true,
        communicateToPeople: true,
        communicationJustification: 'Risque élevé pour les personnes : information individuelle prévue (fictif).',
      },
      events: [
        {
          at: '2028-04-14T09:15:00.000Z',
          label: 'Destinataire contacté et rappel du message demandé',
          details: 'Confirmation écrite de suppression reçue (fictif).',
        },
        {
          at: '2028-04-15T09:00:00.000Z',
          label: 'Analyse des journaux terminée',
          details: 'Périmètre confirmé : 240 personnes, 480 enregistrements (fictif).',
        },
      ],
      notification: {
        type: 'initial',
        organizationIdentity: 'Novarray Conseil (fictif)',
        sector: 'Conseil et externalisation',
        nature: 'Violation de confidentialité — envoi du fichier de paie au mauvais destinataire',
        peopleCategories: 'Agents publics dont la paie est gérée pour le compte de la Mairie de Valclair',
        peopleCount: 240,
        recordCategories: 'Bulletins de paie et données sociales (DSN)',
        recordCount: 480,
        contactName: 'Alex Martin (fictif)',
        contactDetails: 'dpo@novarray.example.test',
        likelyConsequences: 'Utilisation possible des données de paie à des fins de fraude ou d’usurpation d’identité (fictif).',
        measures: 'Rappel du message, révocation des accès, analyse des journaux, double validation des envois (fictif).',
        startedAt: '2028-04-14T08:00:00.000Z',
        endedAt: '2028-04-14T09:05:00.000Z',
        awarenessAt: '2028-04-14T08:30:00.000Z',
        circumstances: 'Envoi au mauvais destinataire (erreur interne)',
        origin: 'Interne / accidentelle',
        communicationStatus: 'planned',
        communicationJustification: 'Information individuelle des personnes concernée prévue sous 72 h (fictif).',
      },
      alert: {
        clientRef: 'valclair-client',
        input: {
          language: 'fr',
          description: 'Envoi par erreur du fichier de paie d’avril 2028 à un destinataire externe non autorisé (fictif).',
          peopleCategories: 'Agents publics de la Mairie de Valclair',
          peopleCount: 240,
          recordCount: 480,
          likelyConsequences: 'Utilisation possible des données de paie à des fins de fraude (fictif).',
          measuresTaken: 'Rappel du message demandé au destinataire ; accès révoqué ; journaux analysés (fictif).',
          unknownElements: 'Identité exacte du destinataire externe en cours de vérification (fictif).',
          nextComplementAt: '2028-04-16T10:00:00.000Z',
        },
      },
    },
  ],
  keys: [
    {
      // Expires 10 days after the frozen demo clock: lights up the dashboard
      // « keys expiring within 30 days » indicator. The secret is displayed
      // once at creation and deliberately discarded by the seeder.
      key: 'demo-expiring',
      label: 'Intégration démo — expire bientôt (fictif)',
      type: 'integration',
      scopes: ['organisations:read', 'controller_records:read', 'processor_records:read'],
      orgRefs: ['valclair'],
      expiresAt: '2028-04-25T10:00:00.000Z',
    },
  ],
};
