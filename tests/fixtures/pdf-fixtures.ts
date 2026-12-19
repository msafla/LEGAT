/**
 * Deterministic fictitious fixtures for the nine PDF gabarits (SPEC §19.1/§19.3).
 *
 * Every value is fixed: UUIDs, timestamps, organisation name and the
 * generation instant (`DEMO_CLOCK`, identical to `TEST_NOW` in
 * tests/helpers.ts). `sourceData` objects are object literals, so
 * JSON.stringify property order — and therefore the source-data SHA-256 and
 * the PDF bytes — are deterministic. All people, organisations and incidents
 * are fictitious (AGENTS.md rule 10).
 *
 * French and English variants exist for every gabarit except the CNIL
 * notification dossier, which is always French (SPEC §21); the CNIL fixture
 * carries `absentMarkers` proving no English template text leaks in.
 */
import { createHash } from 'node:crypto';
import type { Guidance, Lang } from '../../src/shared/core';
import type { BreachDto, ObligationDto } from '../../src/shared/gdpr';
import { DEMO_CLOCK } from '../../src/shared/limits';
import type { ErasureDto } from '../../src/server/core/retention';
import type { ProcessorAlertDto } from '../../src/server/modules/gdpr/alerts';
import type { CnilNotificationDto } from '../../src/server/modules/gdpr/notifications';
import type { RecordDto } from '../../src/server/modules/gdpr/records';
import { buildDocumentPdf } from '../../src/server/reports/pdf-document';
import {
  breachFicheTemplate,
  cnilNotificationTemplate,
  controllerRecordFicheTemplate,
  controllerRegisterTemplate,
  erasurePvTemplate,
  obligationsReportTemplate,
  processorAlertPacketTemplate,
  processorRecordFicheTemplate,
  processorRegisterTemplate,
  type ReportTemplate,
} from '../../src/server/reports/templates';

export const FIXTURE_ORG = {
  id: '0f000000-0000-4000-8000-000000000001',
  name: 'Organisation fictive de démonstration',
} as const;

/** Fixed generation instant (same value as TEST_NOW in tests/helpers.ts). */
export const FIXTURE_GENERATED_AT = DEMO_CLOCK;

const EMPTY_GUIDANCE: Guidance = { missing: [], warnings: [], next: null, terms: [] };

const CLIENT_ID = 'c1000000-0000-4000-8000-000000000001';

/* ------------------------------------------------------------------------- */
/* Fictitious DTOs                                                           */
/* ------------------------------------------------------------------------- */

const CONTROLLER_RECORD: RecordDto = {
  id: 'a1000000-0000-4000-8000-000000000001',
  orgId: FIXTURE_ORG.id,
  revision: 3,
  status: 'validated',
  version: 2,
  data: {
    name: 'Gestion des candidatures',
    purposes: [
      {
        text: 'Évaluer les candidatures aux postes ouverts',
        legalBasis: 'legitimate_interest',
        legitimateInterest: 'Pourvoir les postes ouverts avec des candidats qualifiés',
      },
      { text: 'Gérer le vivier de candidatures', legalBasis: 'consent' },
    ],
    dataSubjectCategories: ['Candidats aux postes ouverts'],
    vulnerablePeople: false,
    minors: false,
    volumeBand: '100_1000',
    dataCategories: [
      { name: 'Identité et coordonnées', sensitive: false },
      { name: 'Données de connexion', sensitive: true, article92Condition: 'Consentement explicite' },
    ],
    source: 'person',
    recipientNames: ['Équipe recrutement'],
    noRecipients: false,
    retentions: [
      {
        category: 'Identité et coordonnées',
        activeDuration: '2 ans',
        archiveDuration: '1 an',
        startPoint: 'Dernier contact avec le candidat',
      },
    ],
    securityMeasures: ['Contrôle d’accès par rôles', 'Chiffrement au repos'],
    transfers: [
      {
        country: 'États-Unis',
        recipient: 'Prestataire de recrutement fictif',
        guarantee: 'scc',
        guaranteeReference: 'SCC-2021-914',
      },
    ],
    reviewDate: '2028-05-01',
    dpiaReference: 'AIPD-2028-001',
    dpiaDate: '2028-02-01',
    residualHighRisk: false,
  },
  validatedData: null,
  aiValidated: true,
  humanReviewed: true,
  reviewDate: '2028-05-01',
  createdAt: '2028-01-10T09:00:00.000Z',
  updatedAt: '2028-04-01T14:30:00.000Z',
  guidance: {
    missing: [{ field: 'purposes', label: 'Finalités du traitement', article: 'Article 30.1.b' }],
    warnings: [
      {
        code: 'retention_to_precision',
        field: 'retentions',
        message: 'Durée de conservation à préciser',
        rule: 'RGPD-RETENTION',
        article: 'Article 30.1.f',
        blocking: false,
      },
    ],
    next: null,
    terms: [],
  },
};

const CONTROLLER_RECORD_DRAFT: RecordDto = {
  id: 'a1000000-0000-4000-8000-000000000002',
  orgId: FIXTURE_ORG.id,
  revision: 1,
  status: 'draft',
  version: 1,
  data: {
    name: 'Gestion des prospects',
    purposes: [{ text: 'Animer la relation commerciale', legalBasis: 'contract' }],
    dataSubjectCategories: ['Prospects'],
    dataCategories: [{ name: 'Coordonnées professionnelles' }],
    securityMeasures: ['Contrôle d’accès par rôles'],
    reviewDate: '2028-07-01',
  },
  validatedData: null,
  aiValidated: false,
  humanReviewed: false,
  reviewDate: '2028-07-01',
  createdAt: '2028-03-02T10:00:00.000Z',
  updatedAt: '2028-03-02T10:00:00.000Z',
  guidance: EMPTY_GUIDANCE,
};

const PROCESSOR_RECORD: RecordDto = {
  id: 'a2000000-0000-4000-8000-000000000001',
  orgId: FIXTURE_ORG.id,
  revision: 1,
  status: 'draft',
  version: 1,
  data: {
    name: 'Hébergement de la paie',
    clientId: CLIENT_ID,
    clientDpo: 'dpo@client-fictif.example',
    processingCategories: ['Calcul et édition des bulletins de paie'],
    authorizationType: 'general',
    authorizationDate: '2028-01-15',
    contractReference: 'CONTRAT-2028-042',
    contractDate: '2028-01-15',
    article283Clauses: ['Confidentialité', 'Audit'],
    alertHours: 24,
    subprocessorIds: ['s1000000-0000-4000-8000-000000000001'],
    securityMeasures: ['Chiffrement au repos', 'Journalisation des accès'],
    reviewDate: '2028-06-01',
  },
  validatedData: null,
  aiValidated: false,
  humanReviewed: false,
  reviewDate: '2028-06-01',
  createdAt: '2028-02-01T10:00:00.000Z',
  updatedAt: '2028-03-01T10:00:00.000Z',
  guidance: EMPTY_GUIDANCE,
};

const PROCESSOR_RECORD_VALIDATED: RecordDto = {
  id: 'a2000000-0000-4000-8000-000000000002',
  orgId: FIXTURE_ORG.id,
  revision: 4,
  status: 'validated',
  version: 3,
  data: {
    name: 'Support technique externalisé',
    clientId: CLIENT_ID,
    processingCategories: ['Assistance aux utilisateurs'],
    authorizationType: 'specific',
    authorizationDate: '2028-02-01',
    contractReference: 'CONTRAT-2028-077',
    contractDate: '2028-02-01',
    alertHours: 48,
    securityMeasures: ['Journalisation des accès'],
    reviewDate: '2028-08-01',
  },
  validatedData: null,
  aiValidated: false,
  humanReviewed: true,
  reviewDate: '2028-08-01',
  createdAt: '2028-02-01T11:00:00.000Z',
  updatedAt: '2028-04-02T09:00:00.000Z',
  guidance: EMPTY_GUIDANCE,
};

const CONTROLLER_RECORDS = [CONTROLLER_RECORD, CONTROLLER_RECORD_DRAFT];
const PROCESSOR_RECORDS = [PROCESSOR_RECORD, PROCESSOR_RECORD_VALIDATED];

/** Exported for the negative-control test (intentional content change). */
export const FIXTURE_CONTROLLER_RECORD = CONTROLLER_RECORD;

const BREACH: BreachDto = {
  id: 'b1000000-0000-4000-8000-000000000001',
  orgId: FIXTURE_ORG.id,
  revision: 2,
  data: {
    awarenessAt: '2028-04-14T08:00:00.000Z',
    startedAt: '2028-04-13T22:00:00.000Z',
    endedAt: '2028-04-14T06:00:00.000Z',
    description: 'Accès non autorisé à la base des candidatures après une campagne d’hameçonnage.',
    consequences: 'Divulgation possible des identités et coordonnées de 1500 candidats.',
    measuresTaken: 'Réinitialisation des accès et rotation des secrets.',
    measuresPlanned: 'Déploiement de l’authentification multifacteur.',
    nature: ['confidentiality'],
    circumstances: ['hacking'],
    origin: 'external',
    originIntent: 'malicious',
    affectedPeopleCount: 1500,
    affectedRecordCount: 3,
    notifyCnil: true,
    communicateToPeople: true,
    status: 'open',
  },
  evaluation: {
    dpc: 3,
    ei: 0.5,
    cb: 1,
    score: 42.5,
    level: 'high',
    flags: ['over_100_people'],
    formula: 'DPC (3) x EI (0.5) x CB (1) = 42.5',
    source: 'Barème ENISA — référentiel fictif de démonstration',
  },
  controllerDeadline: '2028-04-17T08:00:00.000Z',
  processorDeadlines: [{ clientId: CLIENT_ID, deadline: '2028-04-15T08:00:00.000Z', hours: 24 }],
  createdAt: '2028-04-14T08:05:00.000Z',
  updatedAt: '2028-04-14T09:00:00.000Z',
  guidance: {
    missing: [{ field: 'measuresPlanned', label: 'Mesures planifiées', article: 'Article 33.3.d' }],
    warnings: [],
    next: null,
    terms: [],
  },
};

const CNIL_NOTIFICATION: CnilNotificationDto = {
  id: 'n1000000-0000-4000-8000-000000000001',
  orgId: FIXTURE_ORG.id,
  breachId: BREACH.id,
  parentId: null,
  revision: 1,
  type: 'initial',
  status: 'ready',
  data: {
    type: 'initial',
    organizationIdentity: FIXTURE_ORG.name,
    sector: 'Recrutement et ressources humaines',
    nature: 'Accès non autorisé à une base de candidatures',
    peopleCategories: 'Candidats aux postes ouverts',
    peopleCount: 1500,
    recordCategories: 'Identité et coordonnées',
    recordCount: 3,
    contactName: 'Camille Dupont',
    contactDetails: 'camille.dupont@fictif.example',
    likelyConsequences: 'Usurpation d’identité possible',
    measures: 'Réinitialisation des accès, authentification multifacteur déployée',
    startedAt: '2028-04-13T22:00:00.000Z',
    endedAt: '2028-04-14T06:00:00.000Z',
    awarenessAt: '2028-04-14T08:00:00.000Z',
    circumstances: 'Hameçonnage ciblé contre un administrateur',
    origin: 'Externe',
    communicationStatus: 'planned',
    communicationJustification: 'Information des personnes en cours de préparation',
  },
  guidance: EMPTY_GUIDANCE,
  ready: true,
  sentAt: null,
  cnilNumber: null,
  createdAt: '2028-04-14T10:00:00.000Z',
  updatedAt: '2028-04-14T11:00:00.000Z',
};

function processorAlert(language: Lang): ProcessorAlertDto {
  const fr = language === 'fr';
  return {
    id: 'p1000000-0000-4000-8000-000000000001',
    orgId: FIXTURE_ORG.id,
    breachId: BREACH.id,
    clientId: CLIENT_ID,
    language,
    version: 1,
    status: 'ready',
    content: {
      clientId: CLIENT_ID,
      language,
      processorIdentity: fr ? 'Sous-traitant fictif — hébergement paie' : 'Fictitious processor — payroll hosting',
      followUpContact: 'support@st-fictif.example',
      processingAndContract: 'CONTRAT-2028-042',
      awarenessAt: '2028-04-14T08:00:00.000Z',
      description: fr
        ? 'Accès non autorisé détecté sur la base de paie.'
        : 'Unauthorized access detected on the payroll base.',
      nature: fr ? 'Violation de confidentialité' : 'Confidentiality breach',
      circumstances: fr ? 'Hameçonnage' : 'Phishing',
      dataCategories: fr ? 'Identité et coordonnées' : 'Identity and contact details',
      peopleCategories: fr ? 'Salariés' : 'Employees',
      peopleCount: 1500,
      recordCount: 3,
      likelyConsequences: fr ? 'Divulgation de données de paie' : 'Payroll data disclosure',
      measuresTaken: fr ? 'Accès réinitialisés' : 'Access reset',
    },
    sentAt: null,
    sendMethod: null,
    acknowledgementAt: null,
    revision: 1,
    createdAt: '2028-04-14T09:30:00.000Z',
    updatedAt: '2028-04-14T09:45:00.000Z',
  };
}

const OBLIGATIONS_FR: ObligationDto[] = [
  {
    id: 'obl-register',
    label: 'Tenir un registre des traitements',
    article: 'Article 30.1',
    status: 'applicable',
    reasoning: 'L’organisme traite des données personnelles en tant que responsable de traitement.',
    alerts: [],
    overridden: false,
  },
  {
    id: 'obl-dpia',
    label: 'Réaliser une analyse d’impact (AIPD)',
    article: 'Article 35.1',
    status: 'to_verify',
    reasoning: 'Un traitement à grande échelle de données sensibles est suspecté.',
    alerts: ['Critère WP248 n°5 à confirmer'],
    overridden: false,
  },
  {
    id: 'obl-dpo',
    label: 'Désigner un délégué à la protection des données',
    article: 'Article 37.1',
    status: 'not_applicable',
    reasoning: 'Aucun critère de désignation obligatoire n’est rempli.',
    alerts: [],
    overridden: true,
  },
];

const OBLIGATIONS_EN: ObligationDto[] = [
  {
    id: 'obl-register',
    label: 'Keep a record of processing activities',
    article: 'Article 30.1',
    status: 'applicable',
    reasoning: 'The organisation processes personal data as a controller.',
    alerts: [],
    overridden: false,
  },
  {
    id: 'obl-dpia',
    label: 'Carry out a data protection impact assessment (DPIA)',
    article: 'Article 35.1',
    status: 'to_verify',
    reasoning: 'Large-scale processing of sensitive data is suspected.',
    alerts: ['WP248 criterion 5 to be confirmed'],
    overridden: false,
  },
  {
    id: 'obl-dpo',
    label: 'Designate a data protection officer',
    article: 'Article 37.1',
    status: 'not_applicable',
    reasoning: 'No mandatory designation criterion is met.',
    alerts: [],
    overridden: true,
  },
];

const ERASURE: ErasureDto = {
  id: 'e1000000-0000-4000-8000-000000000001',
  entityType: 'controller_record',
  entityId: 'a9000000-0000-4000-8000-000000000009',
  at: '2028-04-15T09:00:00.000Z',
  actor: 'admin@fictif.example',
  pvSha256: '0123456789abcdef'.repeat(4),
};

/* ------------------------------------------------------------------------- */
/* Fixture descriptors                                                       */
/* ------------------------------------------------------------------------- */

export type PdfFixture = {
  id: string;
  templateId: string;
  language: Lang;
  /** Expected cover title. */
  title: string;
  /** Expected organisation name on cover and footer. */
  organisation: string;
  generatedAt: string;
  /** Text that must appear somewhere in the extracted PDF text. */
  markers: string[];
  /** Text that must NOT appear (used to prove the CNIL dossier never switches to EN). */
  absentMarkers: string[];
  /** First body section title, expected on page 2 (verifies actual pagination). */
  bodyMarker: string;
  sourceData: unknown;
  render: () => Promise<Uint8Array>;
};

function defineFixture(input: {
  id: string;
  build: () => ReportTemplate;
  sourceData: unknown;
  markers: string[];
  absentMarkers?: string[];
  bodyMarker: string;
}): PdfFixture {
  const template = input.build();
  return {
    id: input.id,
    templateId: template.templateId,
    language: template.language,
    title: template.title,
    organisation: FIXTURE_ORG.name,
    generatedAt: FIXTURE_GENERATED_AT,
    markers: input.markers,
    absentMarkers: input.absentMarkers ?? [],
    bodyMarker: input.bodyMarker,
    sourceData: input.sourceData,
    render: () =>
      buildDocumentPdf({
        title: template.title,
        keyword: template.keyword,
        nature: template.nature,
        templateId: template.templateId,
        organisation: FIXTURE_ORG.name,
        generatedAt: FIXTURE_GENERATED_AT,
        language: template.language,
        sections: template.sections,
        sourceData: input.sourceData,
      }),
  };
}

export const PDF_FIXTURES: PdfFixture[] = [
  defineFixture({
    id: 'controller-record-fiche-fr',
    build: () => controllerRecordFicheTemplate(CONTROLLER_RECORD, 'fr'),
    sourceData: CONTROLLER_RECORD,
    bodyMarker: 'Gestion des candidatures',
    markers: [
      'Fiche du registre responsable',
      'Gestion des candidatures',
      'Validé',
      'Validé par IA',
      'Revue humaine',
      'Finalités',
      'Évaluer les candidatures aux postes ouverts',
      'Intérêt légitime',
      'Durées de conservation',
      'Article 30.1.b',
      'Guidance',
    ],
  }),
  defineFixture({
    id: 'controller-record-fiche-en',
    build: () => controllerRecordFicheTemplate(CONTROLLER_RECORD, 'en'),
    sourceData: CONTROLLER_RECORD,
    bodyMarker: 'Gestion des candidatures',
    markers: [
      'Controller register record',
      'Gestion des candidatures',
      'Validated',
      'AI-validated',
      'Human reviewed',
      'Purposes',
      'Legitimate interest',
      'Retention periods',
      'Article 30.1.b',
      'Guidance',
    ],
  }),
  defineFixture({
    id: 'processor-record-fiche-fr',
    build: () => processorRecordFicheTemplate(PROCESSOR_RECORD, 'fr'),
    sourceData: PROCESSOR_RECORD,
    bodyMarker: 'Hébergement de la paie',
    markers: [
      'Fiche du registre sous-traitant',
      'Hébergement de la paie',
      'Brouillon',
      'Catégories de traitement',
      'Contrat de sous-traitance',
      'Délai d’alerte (heures)',
      'Clauses de l’article 28.3',
    ],
  }),
  defineFixture({
    id: 'processor-record-fiche-en',
    build: () => processorRecordFicheTemplate(PROCESSOR_RECORD, 'en'),
    sourceData: PROCESSOR_RECORD,
    bodyMarker: 'Hébergement de la paie',
    markers: [
      'Processor register record',
      'Hébergement de la paie',
      'Draft',
      'Processing categories',
      'Processing contract',
      'Alert delay (hours)',
      'Article 28.3 clauses',
    ],
  }),
  defineFixture({
    id: 'controller-register-fr',
    build: () => controllerRegisterTemplate(CONTROLLER_RECORDS, 'fr'),
    sourceData: CONTROLLER_RECORDS,
    bodyMarker: 'Synthèse du registre',
    markers: [
      'Registre du responsable de traitement',
      'Synthèse du registre',
      '2 fiches au registre',
      'Gestion des candidatures',
      'Gestion des prospects',
      'Brouillon',
    ],
  }),
  defineFixture({
    id: 'controller-register-en',
    build: () => controllerRegisterTemplate(CONTROLLER_RECORDS, 'en'),
    sourceData: CONTROLLER_RECORDS,
    bodyMarker: 'Register summary',
    markers: [
      'Controller processing register',
      'Register summary',
      '2 records in the register',
      'Gestion des candidatures',
      'Gestion des prospects',
      'Draft',
    ],
  }),
  defineFixture({
    id: 'processor-register-fr',
    build: () => processorRegisterTemplate(PROCESSOR_RECORDS, 'fr'),
    sourceData: PROCESSOR_RECORDS,
    bodyMarker: 'Synthèse du registre',
    markers: [
      'Registre du sous-traitant',
      'Synthèse du registre',
      '2 fiches au registre',
      'Hébergement de la paie',
      'Support technique externalisé',
      'Validé',
    ],
  }),
  defineFixture({
    id: 'processor-register-en',
    build: () => processorRegisterTemplate(PROCESSOR_RECORDS, 'en'),
    sourceData: PROCESSOR_RECORDS,
    bodyMarker: 'Register summary',
    markers: [
      'Processor processing register',
      'Register summary',
      '2 records in the register',
      'Hébergement de la paie',
      'Support technique externalisé',
      'Validated',
    ],
  }),
  defineFixture({
    id: 'breach-fiche-fr',
    build: () => breachFicheTemplate(BREACH, 'fr'),
    sourceData: BREACH,
    bodyMarker: 'Violation de données personnelles',
    markers: [
      'Fiche de violation',
      'Violation de données personnelles',
      'Ouverte',
      'Élevé',
      'Évaluation de gravité (méthode ENISA)',
      '42.5',
      '1500',
      'Échéances de notification',
      'Article 33.3.d',
    ],
  }),
  defineFixture({
    id: 'breach-fiche-en',
    build: () => breachFicheTemplate(BREACH, 'en'),
    sourceData: BREACH,
    bodyMarker: 'Personal data breach',
    markers: [
      'Breach record',
      'Personal data breach',
      'Open',
      'High',
      'Severity assessment (ENISA method)',
      '42.5',
      '1500',
      'Notification deadlines',
      'Article 33.3.d',
    ],
  }),
  defineFixture({
    id: 'cnil-notification-fr',
    build: () => cnilNotificationTemplate(CNIL_NOTIFICATION),
    sourceData: CNIL_NOTIFICATION,
    bodyMarker: 'Notification à la CNIL',
    markers: [
      'Dossier de notification CNIL',
      'Notification à la CNIL',
      'Contenu du dossier',
      'Prêt',
      'Initiale',
      'Identité de l’organisme',
      '1500',
      'Langue :',
    ],
    absentMarkers: ['Generated on', 'Language:', 'Breach record', 'Ready', 'Controller register record'],
  }),
  defineFixture({
    id: 'processor-alert-packet-fr',
    build: () => processorAlertPacketTemplate(processorAlert('fr')),
    sourceData: processorAlert('fr'),
    bodyMarker: 'Alerte au responsable de traitement',
    markers: [
      'Paquet d’alerte au responsable',
      'Alerte au responsable de traitement',
      'Contenu du paquet d’alerte',
      'Prêt',
      'Identité du sous-traitant',
      'Sous-traitant fictif — hébergement paie',
      '1500',
    ],
  }),
  defineFixture({
    id: 'processor-alert-packet-en',
    build: () => processorAlertPacketTemplate(processorAlert('en')),
    sourceData: processorAlert('en'),
    bodyMarker: 'Alert to the controller',
    markers: [
      'Processor alert package',
      'Alert to the controller',
      'Alert package content',
      'Ready',
      'Processor identity',
      'Unauthorized access detected on the payroll base.',
      '1500',
    ],
  }),
  defineFixture({
    id: 'obligations-report-fr',
    build: () => obligationsReportTemplate(OBLIGATIONS_FR, 'fr'),
    sourceData: OBLIGATIONS_FR,
    bodyMarker: 'Synthèse des obligations',
    markers: [
      'Mes obligations',
      'Synthèse des obligations',
      'Tenir un registre des traitements',
      'Applicable',
      'À vérifier',
      'Non applicable',
      'Dérogation documentée',
      'Article 30.1',
      'Article 35.1',
      'Article 37.1',
    ],
  }),
  defineFixture({
    id: 'obligations-report-en',
    build: () => obligationsReportTemplate(OBLIGATIONS_EN, 'en'),
    sourceData: OBLIGATIONS_EN,
    bodyMarker: 'Obligations summary',
    markers: [
      'My obligations',
      'Obligations summary',
      'Keep a record of processing activities',
      'Applicable',
      'To verify',
      'Not applicable',
      'Documented override',
      'Article 30.1',
      'Article 35.1',
      'Article 37.1',
    ],
  }),
  defineFixture({
    id: 'erasure-pv-fr',
    build: () => erasurePvTemplate(ERASURE, 'fr'),
    sourceData: ERASURE,
    bodyMarker: 'Effacement enregistré',
    markers: [
      'Procès-verbal d’effacement',
      'Effacement enregistré',
      'Fiche du registre responsable',
      'admin@fictif.example',
      ERASURE.pvSha256,
      '15/04/2028',
    ],
  }),
  defineFixture({
    id: 'erasure-pv-en',
    build: () => erasurePvTemplate(ERASURE, 'en'),
    sourceData: ERASURE,
    bodyMarker: 'Recorded erasure',
    markers: [
      'Erasure report',
      'Recorded erasure',
      'Controller register record',
      'admin@fictif.example',
      ERASURE.pvSha256,
      '2028-04-15',
    ],
  }),
];

/** Recomputes the source-data SHA-256 exactly like the renderer does. */
export function fixtureSourceHash(fixture: PdfFixture): string {
  return createHash('sha256').update(JSON.stringify(fixture.sourceData)).digest('hex');
}
