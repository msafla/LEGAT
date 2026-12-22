/**
 * Pure PDF report template builders (SPEC §19.3 and §21).
 *
 * This module deliberately performs no database, HTTP, filesystem or renderer
 * access: every builder maps narrow DTO inputs to a deterministic
 * `ReportTemplate` that `buildDocumentPdf` (pdf-document.ts) renders.
 * Deterministic fixtures call these builders directly, without DB or HTTP.
 *
 * User-visible labels and titles exist in French and English; the CNIL
 * notification dossier is always French (SPEC §21). Technical identifiers
 * (ids, enum keys) are rendered as-is. Legal meaning and source content are
 * never altered: builders only relabel and lay out the DTO they receive.
 */
import { clauseLabel } from '../../shared/article283';
import type { Guidance, Lang } from '../../shared/core';
import type {
  BreachDto,
  CnilNotificationInput,
  ControllerRecordData,
  ObligationDto,
  ProcessorAlertInput,
  ProcessorRecordData,
  RecordStatus,
  SeverityLevel,
} from '../../shared/gdpr';
import type { ErasureDto } from '../core/retention';
import type { ProcessorAlertDto } from '../modules/gdpr/alerts';
import type { CnilNotificationDto } from '../modules/gdpr/notifications';
import type { RecordDto } from '../modules/gdpr/records';

export const PDF_DASH = '—';

export type PdfBadgeIcon = 'check' | 'cross' | 'plus' | 'question' | 'exclaim' | 'dot';
export type PdfBadgeTone = 'violet' | 'green' | 'amber' | 'red' | 'grey';

/** Status badge: colour + label + icon, never colour alone (SPEC §19.3). */
export type PdfBadge = { label: string; icon: PdfBadgeIcon; tone: PdfBadgeTone };

/** Distinct citation box rendered wherever an article is shown. */
export type PdfArticleBox = { reference: string; text?: string };

export type PdfField = { label: string; value: string; numeric?: boolean };

export type PdfTable = {
  headers: string[];
  rows: string[][];
  /** 0-based column indexes rendered right-aligned with tabular numerals. */
  numericColumns?: number[];
};

export type PdfSection = {
  title: string;
  paragraphs?: string[];
  badges?: PdfBadge[];
  fields?: PdfField[];
  table?: PdfTable;
  articles?: PdfArticleBox[];
};

export type ReportTemplate = {
  templateId: string;
  /** Localised document title shown on the cover. */
  title: string;
  /** Localised cover keyword, rendered at weight 600 (SPEC §19.3 « mot-clé en 600 »). */
  keyword: string;
  /** Localised document nature shown in the interior footer. */
  nature: string;
  language: Lang;
  sections: PdfSection[];
};

/* ------------------------------------------------------------------------- */
/* Localised labels                                                          */
/* ------------------------------------------------------------------------- */

const FR = {
  cover: {
    generatedOn: 'Généré le',
    language: 'Langue :',
    legalContent: 'Contenus juridiques :',
  },
  footer: { page: 'Page', generatedOn: 'Généré le' },
  provenance: {
    title: 'Traçabilité et mentions légales',
    sourceHash: 'Empreinte SHA-256 des données sources',
    contentVersion: 'Version des contenus juridiques',
    generatedOn: 'Date de génération',
    template: 'Gabarit',
    disclaimer: 'Ne constitue pas un conseil juridique.',
  },
  common: {
    identifier: 'Identifiant',
    status: 'Statut',
    version: 'Version',
    revision: 'Révision',
    name: 'Nom',
    createdAt: 'Créé le',
    updatedAt: 'Mis à jour le',
    reviewDate: 'Date de revue',
    language: 'Langue',
    yes: 'Oui',
    no: 'Non',
    field: 'Champ',
    value: 'Valeur',
    label: 'Libellé',
    article: 'Article',
    guidance: 'Guidance',
  },
  badges: {
    aiValidated: 'Validé par IA',
    humanReviewed: 'Revue humaine',
    overridden: 'Dérogation documentée',
  },
  recordStatus: {
    draft: 'Brouillon',
    validated: 'Validé',
    revision: 'Révision',
    to_review: 'À revoir',
    closed: 'Clos',
  },
  obligationStatus: {
    applicable: 'Applicable',
    not_applicable: 'Non applicable',
    to_verify: 'À vérifier',
  },
  flowStatus: { draft: 'Brouillon', ready: 'Prêt', sent: 'Envoyé' },
  breachStatus: { open: 'Ouverte', closed: 'Clôturée' },
  severity: { low: 'Faible', medium: 'Moyen', high: 'Élevé', very_high: 'Très élevé' },
  legalBasis: {
    consent: 'Consentement',
    contract: 'Contrat',
    legal_obligation: 'Obligation légale',
    vital_interests: 'Intérêts vitaux',
    public_task: 'Mission d’intérêt public',
    legitimate_interest: 'Intérêt légitime',
  },
  volumeBand: {
    lt100: 'Moins de 100 personnes',
    '100_1000': '100 à 1 000 personnes',
    '1000_10000': '1 000 à 10 000 personnes',
    gt10000: 'Plus de 10 000 personnes',
    unknown: 'Inconnu',
  },
  recordSource: {
    person: 'Personne concernée',
    third_party: 'Tiers',
    public: 'Source publique',
    mixed: 'Mixte',
    unknown: 'Inconnue',
  },
  transferGuarantee: {
    adequacy: 'Décision d’adéquation',
    scc: 'Clauses contractuelles types',
    bcr: 'Règles d’entreprise contraignantes',
    dpf: 'Cadre de protection des données (DPF)',
    derogation_49: 'Dérogation de l’article 49',
    none: 'Aucune garantie',
  },
  authorizationType: { general: 'Autorisation générale', specific: 'Autorisation spécifique' },
  entityType: {
    controller_record: 'Fiche du registre responsable',
    processor_record: 'Fiche du registre sous-traitant',
    breach: 'Violation de données',
  },
  notificationType: { initial: 'Initiale', complementary: 'Complémentaire', complete: 'Complète' },
  communicationStatus: { done: 'Faite', planned: 'Prévue', not_done: 'Non faite' },
  breachNature: {
    confidentiality: 'Confidentialité',
    integrity: 'Intégrité',
    availability: 'Disponibilité',
  },
  breachCircumstance: {
    lost_equipment: 'Perte d’équipement',
    unwanted_publication: 'Publication non désirée',
    wrong_recipient: 'Mauvais destinataire',
    hacking: 'Piratage',
    malware: 'Logiciel malveillant',
    internal_error: 'Erreur interne',
    other: 'Autre',
  },
  breachOrigin: { internal: 'Interne', external: 'Externe', unknown: 'Inconnue' },
  originIntent: { accidental: 'Accidentelle', malicious: 'Malveillante', unknown: 'Inconnue' },
  titles: {
    controllerRecordFiche: 'Fiche du registre responsable',
    processorRecordFiche: 'Fiche du registre sous-traitant',
    controllerRegister: 'Registre du responsable de traitement',
    processorRegister: 'Registre du sous-traitant',
    breachFiche: 'Fiche de violation',
    cnilNotification: 'Dossier de notification CNIL',
    processorAlertPacket: 'Paquet d’alerte au responsable',
    obligationsReport: 'Mes obligations',
    erasurePv: 'Procès-verbal d’effacement',
  },
  keywords: {
    controllerRecordFiche: 'FICHE RT',
    processorRecordFiche: 'FICHE ST',
    controllerRegister: 'REGISTRE RT',
    processorRegister: 'REGISTRE ST',
    breachFiche: 'VIOLATION DE DONNÉES',
    cnilNotification: 'NOTIFICATION CNIL',
    processorAlertPacket: 'ALERTE SOUS-TRAITANT',
    obligationsReport: 'OBLIGATIONS',
    erasurePv: 'EFFACEMENT',
  },
  natures: {
    controllerRecordFiche: 'Fiche RT — art. 30.1',
    processorRecordFiche: 'Fiche ST — art. 30.2',
    controllerRegister: 'Registre RT — art. 30.1',
    processorRegister: 'Registre ST — art. 30.2',
    breachFiche: 'Violation — art. 33',
    cnilNotification: 'Notification CNIL — art. 33',
    processorAlertPacket: 'Alerte — art. 33.2',
    obligationsReport: 'Rapport d’obligations',
    erasurePv: 'PV d’effacement',
  },
  record: {
    purposes: 'Finalités',
    purpose: 'Finalité',
    legalBasis: 'Base juridique',
    legitimateInterest: 'Intérêt légitime',
    dataSubjects: 'Personnes concernées',
    vulnerablePeople: 'Personnes vulnérables',
    minors: 'Mineurs',
    volumeBand: 'Volume de personnes concernées',
    dataCategories: 'Catégories de données',
    category: 'Catégorie',
    sensitive: 'Donnée sensible',
    article92Condition: 'Condition art. 9.2',
    recipients: 'Destinataires',
    noRecipients: 'Aucun destinataire',
    retentions: 'Durées de conservation',
    activeDuration: 'Durée active',
    archiveDuration: 'Durée d’archivage',
    startPoint: 'Point de départ',
    securityMeasures: 'Mesures de sécurité',
    transfers: 'Transferts hors UE',
    country: 'Pays',
    recipient: 'Destinataire',
    guarantee: 'Garantie',
    guaranteeReference: 'Référence de la garantie',
    source: 'Source des données',
    dpia: 'AIPD',
    dpiaReference: 'Référence AIPD',
    dpiaDate: 'Date de l’AIPD',
    residualHighRisk: 'Risque résiduel élevé',
    closedAt: 'Clôturée le',
    processingCategories: 'Catégories de traitement',
    client: 'Client (responsable de traitement)',
    clientId: 'Identifiant client',
    clientDpo: 'DPO du client',
    clientRepresentative: 'Représentant du client',
    authorization: 'Autorisation de sous-traitance',
    authorizationType: 'Type d’autorisation',
    authorizationDate: 'Date d’autorisation',
    contract: 'Contrat de sous-traitance',
    contractReference: 'Référence du contrat',
    contractDate: 'Date du contrat',
    article283Clauses: 'Clauses de l’article 28.3',
    alertHours: 'Délai d’alerte (heures)',
    subprocessors: 'Sous-traitants ultérieurs',
    jointControllers: 'Responsables conjoints',
    processors: 'Sous-traitants',
    organisation: { controller: 'Responsable de traitement', processor: 'Sous-traitant' },
    organisationName: 'Nom',
    siren: 'SIREN',
    address: 'Adresse',
    dpo: 'Délégué à la protection des données',
    representative: 'Représentant dans l’UE',
  },
  register: {
    summary: 'Synthèse du registre',
    count: (n: number) => `${n} fiche${n > 1 ? 's' : ''} au registre`,
  },
  breach: {
    section: 'Violation de données personnelles',
    description: 'Description',
    consequences: 'Conséquences',
    measures: 'Mesures',
    measuresTaken: 'Mesures prises',
    measuresPlanned: 'Mesures planifiées',
    natureAndCircumstances: 'Nature et circonstances',
    nature: 'Nature',
    circumstance: 'Circonstance',
    origin: 'Origine',
    originIntent: 'Intention à l’origine',
    affectedPeopleCount: 'Personnes affectées',
    affectedRecordCount: 'Dossiers affectés',
    awarenessAt: 'Prise de conscience',
    startedAt: 'Début',
    endedAt: 'Fin',
    enisaEvaluation: 'Évaluation de gravité (méthode ENISA)',
    dpc: 'DPC (dommages)',
    ei: 'EI (exposition)',
    cb: 'CB (caractère sensible)',
    score: 'Score',
    level: 'Niveau de gravité',
    formula: 'Formule',
    source: 'Source',
    deadlines: 'Échéances de notification',
    controllerDeadline: 'Échéance responsable de traitement',
    client: 'Client',
    deadline: 'Échéance',
    hours: 'Heures',
  },
  cnil: {
    section: 'Notification à la CNIL',
    content: 'Contenu du dossier',
    breach: 'Violation liée',
    ready: 'Dossier prêt',
    sentAt: 'Envoyé le',
    cnilNumber: 'Numéro CNIL',
    fields: {
      organizationIdentity: 'Identité de l’organisme',
      sector: 'Secteur d’activité',
      nature: 'Nature de la violation',
      peopleCategories: 'Catégories de personnes concernées',
      peopleCount: 'Nombre de personnes concernées',
      recordCategories: 'Catégories de données concernées',
      recordCount: 'Nombre de dossiers concernés',
      contactName: 'Nom du contact',
      contactDetails: 'Coordonnées du contact',
      likelyConsequences: 'Conséquences probables',
      measures: 'Mesures prises',
      startedAt: 'Date de début de la violation',
      endedAt: 'Date de fin de la violation',
      awarenessAt: 'Date de prise de conscience',
      circumstances: 'Circonstances de la violation',
      origin: 'Origine de la violation',
      processorInvolved: 'Sous-traitant impliqué',
      otherMemberStatesExplanation: 'Autres États membres concernés',
      communicationStatus: 'Communication aux personnes concernées',
      communicationJustification: 'Justification de la communication',
      lateReason: 'Motif du retard de notification',
      sentAt: 'Date d’envoi à la CNIL',
      cnilNumber: 'Numéro d’enregistrement CNIL',
    },
  },
  alert: {
    section: 'Alerte au responsable de traitement',
    content: 'Contenu du paquet d’alerte',
    client: 'Client destinataire',
    version: 'Version du paquet',
    sendMethod: 'Méthode d’envoi',
    acknowledgementAt: 'Accusé de réception',
    fields: {
      processorIdentity: 'Identité du sous-traitant',
      followUpContact: 'Contact de suivi',
      processingAndContract: 'Traitement et contrat',
      awarenessAt: 'Date de prise de conscience',
      description: 'Description de la violation',
      nature: 'Nature de la violation',
      circumstances: 'Circonstances',
      dataCategories: 'Catégories de données',
      peopleCategories: 'Catégories de personnes',
      peopleCount: 'Nombre de personnes concernées',
      recordCount: 'Nombre de dossiers concernés',
      likelyConsequences: 'Conséquences probables',
      measuresTaken: 'Mesures prises',
      subprocessors: 'Sous-traitants ultérieurs impliqués',
      unknownElements: 'Éléments encore inconnus',
      nextComplementAt: 'Prochain complément prévu',
    },
  },
  obligations: { summary: 'Synthèse des obligations', obligation: 'Obligation' },
  erasure: {
    section: 'Effacement enregistré',
    entityType: 'Type d’élément effacé',
    entityId: 'Identifiant de l’élément effacé',
    at: 'Date et heure de l’effacement',
    actor: 'Auteur de l’effacement',
    pvSha256: 'Empreinte SHA-256 du procès-verbal',
  },
};

export type TemplateLabels = typeof FR;

const EN: TemplateLabels = {
  cover: {
    generatedOn: 'Generated on',
    language: 'Language:',
    legalContent: 'Legal content:',
  },
  footer: { page: 'Page', generatedOn: 'Generated' },
  provenance: {
    title: 'Provenance and legal notices',
    sourceHash: 'SHA-256 fingerprint of source data',
    contentVersion: 'Legal content version',
    generatedOn: 'Generation date',
    template: 'Template',
    disclaimer: 'This does not constitute legal advice.',
  },
  common: {
    identifier: 'Identifier',
    status: 'Status',
    version: 'Version',
    revision: 'Revision',
    name: 'Name',
    createdAt: 'Created',
    updatedAt: 'Updated',
    reviewDate: 'Review date',
    language: 'Language',
    yes: 'Yes',
    no: 'No',
    field: 'Field',
    value: 'Value',
    label: 'Label',
    article: 'Article',
    guidance: 'Guidance',
  },
  badges: {
    aiValidated: 'AI-validated',
    humanReviewed: 'Human reviewed',
    overridden: 'Documented override',
  },
  recordStatus: {
    draft: 'Draft',
    validated: 'Validated',
    revision: 'Revision',
    to_review: 'To review',
    closed: 'Closed',
  },
  obligationStatus: {
    applicable: 'Applicable',
    not_applicable: 'Not applicable',
    to_verify: 'To verify',
  },
  flowStatus: { draft: 'Draft', ready: 'Ready', sent: 'Sent' },
  breachStatus: { open: 'Open', closed: 'Closed' },
  severity: { low: 'Low', medium: 'Medium', high: 'High', very_high: 'Very high' },
  legalBasis: {
    consent: 'Consent',
    contract: 'Contract',
    legal_obligation: 'Legal obligation',
    vital_interests: 'Vital interests',
    public_task: 'Public task',
    legitimate_interest: 'Legitimate interest',
  },
  volumeBand: {
    lt100: 'Fewer than 100 people',
    '100_1000': '100 to 1,000 people',
    '1000_10000': '1,000 to 10,000 people',
    gt10000: 'More than 10,000 people',
    unknown: 'Unknown',
  },
  recordSource: {
    person: 'Data subject',
    third_party: 'Third party',
    public: 'Public source',
    mixed: 'Mixed',
    unknown: 'Unknown',
  },
  transferGuarantee: {
    adequacy: 'Adequacy decision',
    scc: 'Standard contractual clauses',
    bcr: 'Binding corporate rules',
    dpf: 'Data Privacy Framework (DPF)',
    derogation_49: 'Article 49 derogation',
    none: 'No safeguard',
  },
  authorizationType: { general: 'General authorisation', specific: 'Specific authorisation' },
  entityType: {
    controller_record: 'Controller register record',
    processor_record: 'Processor register record',
    breach: 'Personal data breach',
  },
  notificationType: { initial: 'Initial', complementary: 'Complementary', complete: 'Complete' },
  communicationStatus: { done: 'Done', planned: 'Planned', not_done: 'Not done' },
  breachNature: {
    confidentiality: 'Confidentiality',
    integrity: 'Integrity',
    availability: 'Availability',
  },
  breachCircumstance: {
    lost_equipment: 'Lost equipment',
    unwanted_publication: 'Unwanted publication',
    wrong_recipient: 'Wrong recipient',
    hacking: 'Hacking',
    malware: 'Malware',
    internal_error: 'Internal error',
    other: 'Other',
  },
  breachOrigin: { internal: 'Internal', external: 'External', unknown: 'Unknown' },
  originIntent: { accidental: 'Accidental', malicious: 'Malicious', unknown: 'Unknown' },
  titles: {
    controllerRecordFiche: 'Controller register record',
    processorRecordFiche: 'Processor register record',
    controllerRegister: 'Controller processing register',
    processorRegister: 'Processor processing register',
    breachFiche: 'Breach record',
    // The CNIL dossier is always French (SPEC §21); this value is never used.
    cnilNotification: 'Dossier de notification CNIL',
    processorAlertPacket: 'Processor alert package',
    obligationsReport: 'My obligations',
    erasurePv: 'Erasure report',
  },
  keywords: {
    controllerRecordFiche: 'CONTROLLER RECORD',
    processorRecordFiche: 'PROCESSOR RECORD',
    controllerRegister: 'CONTROLLER REGISTER',
    processorRegister: 'PROCESSOR REGISTER',
    breachFiche: 'DATA BREACH',
    cnilNotification: 'NOTIFICATION CNIL',
    processorAlertPacket: 'PROCESSOR ALERT',
    obligationsReport: 'OBLIGATIONS',
    erasurePv: 'ERASURE',
  },
  natures: {
    controllerRecordFiche: 'Controller record — art. 30.1',
    processorRecordFiche: 'Processor record — art. 30.2',
    controllerRegister: 'Controller register — art. 30.1',
    processorRegister: 'Processor register — art. 30.2',
    breachFiche: 'Breach — art. 33',
    cnilNotification: 'Notification CNIL — art. 33',
    processorAlertPacket: 'Alert — art. 33.2',
    obligationsReport: 'Obligations report',
    erasurePv: 'Erasure PV',
  },
  record: {
    purposes: 'Purposes',
    purpose: 'Purpose',
    legalBasis: 'Legal basis',
    legitimateInterest: 'Legitimate interest',
    dataSubjects: 'Data subjects',
    vulnerablePeople: 'Vulnerable people',
    minors: 'Minors',
    volumeBand: 'Data subject volume',
    dataCategories: 'Data categories',
    category: 'Category',
    sensitive: 'Sensitive data',
    article92Condition: 'Art. 9.2 condition',
    recipients: 'Recipients',
    noRecipients: 'No recipient',
    retentions: 'Retention periods',
    activeDuration: 'Active duration',
    archiveDuration: 'Archive duration',
    startPoint: 'Start point',
    securityMeasures: 'Security measures',
    transfers: 'Transfers outside the EU',
    country: 'Country',
    recipient: 'Recipient',
    guarantee: 'Safeguard',
    guaranteeReference: 'Safeguard reference',
    source: 'Data source',
    dpia: 'DPIA',
    dpiaReference: 'DPIA reference',
    dpiaDate: 'DPIA date',
    residualHighRisk: 'Residual high risk',
    closedAt: 'Closed on',
    processingCategories: 'Processing categories',
    client: 'Client (controller)',
    clientId: 'Client identifier',
    clientDpo: 'Client DPO',
    clientRepresentative: 'Client representative',
    authorization: 'Processing authorisation',
    authorizationType: 'Authorisation type',
    authorizationDate: 'Authorisation date',
    contract: 'Processing contract',
    contractReference: 'Contract reference',
    contractDate: 'Contract date',
    article283Clauses: 'Article 28.3 clauses',
    alertHours: 'Alert delay (hours)',
    subprocessors: 'Subprocessors',
    jointControllers: 'Joint controllers',
    processors: 'Processors',
    organisation: { controller: 'Controller', processor: 'Processor' },
    organisationName: 'Name',
    siren: 'SIREN',
    address: 'Address',
    dpo: 'Data protection officer',
    representative: 'EU representative',
  },
  register: {
    summary: 'Register summary',
    count: (n: number) => `${n} record${n > 1 ? 's' : ''} in the register`,
  },
  breach: {
    section: 'Personal data breach',
    description: 'Description',
    consequences: 'Consequences',
    measures: 'Measures',
    measuresTaken: 'Measures taken',
    measuresPlanned: 'Planned measures',
    natureAndCircumstances: 'Nature and circumstances',
    nature: 'Nature',
    circumstance: 'Circumstance',
    origin: 'Origin',
    originIntent: 'Origin intent',
    affectedPeopleCount: 'Affected people',
    affectedRecordCount: 'Affected records',
    awarenessAt: 'Awareness',
    startedAt: 'Start',
    endedAt: 'End',
    enisaEvaluation: 'Severity assessment (ENISA method)',
    dpc: 'DPC (damage)',
    ei: 'EI (exposure)',
    cb: 'CB (sensitivity)',
    score: 'Score',
    level: 'Severity level',
    formula: 'Formula',
    source: 'Source',
    deadlines: 'Notification deadlines',
    controllerDeadline: 'Controller deadline',
    client: 'Client',
    deadline: 'Deadline',
    hours: 'Hours',
  },
  cnil: {
    section: 'Notification to the CNIL',
    content: 'Dossier content',
    breach: 'Related breach',
    ready: 'Dossier ready',
    sentAt: 'Sent on',
    cnilNumber: 'CNIL number',
    fields: {
      organizationIdentity: 'Organisation identity',
      sector: 'Sector',
      nature: 'Nature of the breach',
      peopleCategories: 'Categories of data subjects',
      peopleCount: 'Number of data subjects',
      recordCategories: 'Categories of data concerned',
      recordCount: 'Number of records concerned',
      contactName: 'Contact name',
      contactDetails: 'Contact details',
      likelyConsequences: 'Likely consequences',
      measures: 'Measures taken',
      startedAt: 'Breach start date',
      endedAt: 'Breach end date',
      awarenessAt: 'Awareness date',
      circumstances: 'Breach circumstances',
      origin: 'Breach origin',
      processorInvolved: 'Processor involved',
      otherMemberStatesExplanation: 'Other Member States concerned',
      communicationStatus: 'Communication to data subjects',
      communicationJustification: 'Communication justification',
      lateReason: 'Reason for late notification',
      sentAt: 'Date sent to the CNIL',
      cnilNumber: 'CNIL registration number',
    },
  },
  alert: {
    section: 'Alert to the controller',
    content: 'Alert package content',
    client: 'Recipient client',
    version: 'Package version',
    sendMethod: 'Send method',
    acknowledgementAt: 'Acknowledgement',
    fields: {
      processorIdentity: 'Processor identity',
      followUpContact: 'Follow-up contact',
      processingAndContract: 'Processing and contract',
      awarenessAt: 'Awareness date',
      description: 'Breach description',
      nature: 'Breach nature',
      circumstances: 'Circumstances',
      dataCategories: 'Data categories',
      peopleCategories: 'People categories',
      peopleCount: 'Number of people concerned',
      recordCount: 'Number of records concerned',
      likelyConsequences: 'Likely consequences',
      measuresTaken: 'Measures taken',
      subprocessors: 'Subprocessors involved',
      unknownElements: 'Elements still unknown',
      nextComplementAt: 'Next complement planned',
    },
  },
  obligations: { summary: 'Obligations summary', obligation: 'Obligation' },
  erasure: {
    section: 'Recorded erasure',
    entityType: 'Erased item type',
    entityId: 'Erased item identifier',
    at: 'Erasure date and time',
    actor: 'Erasure actor',
    pvSha256: 'SHA-256 fingerprint of the report',
  },
};

export function labels(lang: Lang): TemplateLabels {
  return lang === 'fr' ? FR : EN;
}

/* ------------------------------------------------------------------------- */
/* Deterministic formatting helpers (no Intl, no wall clock)                 */
/* ------------------------------------------------------------------------- */

function capture(match: RegExpExecArray, index: number): string {
  return match[index] ?? '';
}

/** Formats an ISO date or date-time without any locale or timezone dependency. */
export function formatPdfDate(value: string, lang: Lang): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return value;
  const year = capture(match, 1);
  const month = capture(match, 2);
  const day = capture(match, 3);
  return lang === 'fr' ? `${day}/${month}/${year}` : `${year}-${month}-${day}`;
}

export function formatPdfDateTime(value: string, lang: Lang): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value);
  if (!match) return formatPdfDate(value, lang);
  const year = capture(match, 1);
  const month = capture(match, 2);
  const day = capture(match, 3);
  const hours = capture(match, 4);
  const minutes = capture(match, 5);
  return lang === 'fr'
    ? `${day}/${month}/${year} à ${hours}:${minutes} UTC`
    : `${year}-${month}-${day} ${hours}:${minutes} UTC`;
}

function present(value: string | null | undefined): string {
  return value && value.trim() !== '' ? value : PDF_DASH;
}

function yesNo(value: boolean | undefined, l: TemplateLabels): string {
  if (value === undefined) return PDF_DASH;
  return value ? l.common.yes : l.common.no;
}

function numText(value: number | null | undefined): string {
  return value === null || value === undefined ? PDF_DASH : String(value);
}

function bullets(items: string[] | undefined): string[] {
  return (items ?? []).filter((item) => item.trim() !== '').map((item) => `• ${item}`);
}

function hasContent(section: PdfSection): boolean {
  return Boolean(
    section.badges?.length ||
      section.paragraphs?.length ||
      section.fields?.some((field) => field.value !== PDF_DASH) ||
      section.table?.rows.length ||
      section.articles?.length,
  );
}

function pushSection(sections: PdfSection[], section: PdfSection): void {
  if (hasContent(section)) sections.push(section);
}

/* ------------------------------------------------------------------------- */
/* Status badges (colour + label + icon, never colour alone)                 */
/* ------------------------------------------------------------------------- */

type BadgeStyle = { icon: PdfBadgeIcon; tone: PdfBadgeTone };

const RECORD_STATUS_STYLE: Record<RecordStatus, BadgeStyle> = {
  draft: { icon: 'plus', tone: 'violet' },
  validated: { icon: 'check', tone: 'green' },
  revision: { icon: 'dot', tone: 'amber' },
  to_review: { icon: 'question', tone: 'amber' },
  closed: { icon: 'cross', tone: 'grey' },
};

const OBLIGATION_STATUS_STYLE: Record<ObligationDto['status'], BadgeStyle> = {
  applicable: { icon: 'check', tone: 'green' },
  not_applicable: { icon: 'cross', tone: 'grey' },
  to_verify: { icon: 'question', tone: 'amber' },
};

const FLOW_STATUS_STYLE: Record<ProcessorAlertDto['status'], BadgeStyle> = {
  draft: { icon: 'plus', tone: 'violet' },
  ready: { icon: 'check', tone: 'green' },
  sent: { icon: 'check', tone: 'violet' },
};

const BREACH_STATUS_STYLE: Record<'open' | 'closed', BadgeStyle> = {
  open: { icon: 'exclaim', tone: 'red' },
  closed: { icon: 'cross', tone: 'grey' },
};

const SEVERITY_STYLE: Record<SeverityLevel, BadgeStyle> = {
  low: { icon: 'dot', tone: 'green' },
  medium: { icon: 'dot', tone: 'amber' },
  high: { icon: 'exclaim', tone: 'red' },
  very_high: { icon: 'exclaim', tone: 'red' },
};

export function recordStatusBadge(status: RecordStatus, lang: Lang): PdfBadge {
  const style = RECORD_STATUS_STYLE[status];
  return { label: labels(lang).recordStatus[status], icon: style.icon, tone: style.tone };
}

export function obligationStatusBadge(status: ObligationDto['status'], lang: Lang): PdfBadge {
  const style = OBLIGATION_STATUS_STYLE[status];
  return { label: labels(lang).obligationStatus[status], icon: style.icon, tone: style.tone };
}

export function flowStatusBadge(status: ProcessorAlertDto['status'], lang: Lang): PdfBadge {
  const style = FLOW_STATUS_STYLE[status];
  return { label: labels(lang).flowStatus[status], icon: style.icon, tone: style.tone };
}

export function breachStatusBadge(status: 'open' | 'closed', lang: Lang): PdfBadge {
  const style = BREACH_STATUS_STYLE[status];
  return { label: labels(lang).breachStatus[status], icon: style.icon, tone: style.tone };
}

export function severityBadge(level: SeverityLevel, lang: Lang): PdfBadge {
  const style = SEVERITY_STYLE[level];
  return { label: labels(lang).severity[level], icon: style.icon, tone: style.tone };
}

function recordBadges(record: RecordDto, lang: Lang): PdfBadge[] {
  const l = labels(lang);
  const badges: PdfBadge[] = [recordStatusBadge(record.status, lang)];
  if (record.aiValidated) badges.push({ label: l.badges.aiValidated, icon: 'check', tone: 'violet' });
  if (record.humanReviewed) badges.push({ label: l.badges.humanReviewed, icon: 'check', tone: 'green' });
  return badges;
}

/* ------------------------------------------------------------------------- */
/* Shared section builders                                                   */
/* ------------------------------------------------------------------------- */

function recordName(record: RecordDto): string {
  const name = (record.data as { name?: string }).name;
  return name && name.trim() !== '' ? name : record.id;
}

/**
 * Facts resolved outside this pure module: the identity required by Article
 * 30.1.a / 30.2.a and the names behind party identifiers.
 */
export type ReportContext = {
  organisation?: {
    name: string;
    siren?: string;
    address?: string;
    country?: string;
    dpo?: { designated?: boolean; name?: string; contact?: string };
    representative?: { name?: string; contact?: string };
  };
  partyNames?: ReadonlyMap<string, string>;
};

function partyName(context: ReportContext, id: string): string {
  return context.partyNames?.get(id) ?? id;
}

function organisationSection(context: ReportContext, role: 'controller' | 'processor', lang: Lang): PdfSection[] {
  const organisation = context.organisation;
  if (!organisation) return [];
  const l = labels(lang);
  const person = (value: { name?: string; contact?: string } | undefined) =>
    present([value?.name, value?.contact].filter((item) => item?.trim()).join(' · '));
  return [{
    title: l.record.organisation[role],
    fields: [
      { label: l.record.organisationName, value: organisation.name },
      { label: l.record.siren, value: present(organisation.siren) },
      { label: l.record.address, value: present(organisation.address) },
      { label: l.record.country, value: present(organisation.country) },
      { label: l.record.dpo, value: person(organisation.dpo) },
      { label: l.record.representative, value: person(organisation.representative) },
    ],
  }];
}

function identificationSection(record: RecordDto, lang: Lang): PdfSection {
  const l = labels(lang);
  const data = record.data as { closedAt?: string };
  return {
    title: recordName(record),
    badges: recordBadges(record, lang),
    fields: [
      { label: l.common.identifier, value: record.id },
      { label: l.common.status, value: l.recordStatus[record.status] },
      { label: l.common.version, value: String(record.version), numeric: true },
      { label: l.common.revision, value: String(record.revision), numeric: true },
      { label: l.common.reviewDate, value: record.reviewDate ? formatPdfDate(record.reviewDate, lang) : PDF_DASH },
      { label: l.common.createdAt, value: formatPdfDateTime(record.createdAt, lang) },
      { label: l.common.updatedAt, value: formatPdfDateTime(record.updatedAt, lang) },
      ...(data.closedAt ? [{ label: l.record.closedAt, value: formatPdfDate(data.closedAt, lang) }] : []),
    ],
  };
}

function transfersSection(
  transfers: ControllerRecordData['transfers'] | ProcessorRecordData['transfers'],
  lang: Lang,
): PdfSection {
  const l = labels(lang);
  return {
    title: l.record.transfers,
    table: transfers?.length
      ? {
          headers: [l.record.country, l.record.recipient, l.record.guarantee, l.record.guaranteeReference],
          rows: transfers.map((transfer) => [
            transfer.country,
            transfer.recipient,
            transfer.guarantee ? l.transferGuarantee[transfer.guarantee] : PDF_DASH,
            present(transfer.guaranteeReference),
          ]),
        }
      : undefined,
  };
}

function securitySection(measures: string[] | undefined, lang: Lang): PdfSection {
  return { title: labels(lang).record.securityMeasures, paragraphs: bullets(measures) };
}

function guidanceSection(guidance: Guidance, lang: Lang): PdfSection | null {
  const l = labels(lang);
  const missing = guidance.missing ?? [];
  const warnings = guidance.warnings ?? [];
  if (missing.length === 0 && warnings.length === 0) return null;
  return {
    title: l.common.guidance,
    table: missing.length
      ? {
          headers: [l.common.field, l.common.label],
          rows: missing.map((item) => [item.field, item.label]),
        }
      : undefined,
    paragraphs: warnings.map((warning) => `${warning.message} (${warning.rule})`),
    articles: [
      ...missing.map((item) => ({ reference: item.article, text: item.label })),
      ...warnings.map((warning) => ({ reference: warning.article, text: warning.message })),
    ],
  };
}

/* ------------------------------------------------------------------------- */
/* Controller / processor record fiches and registers                        */
/* ------------------------------------------------------------------------- */

function controllerRecordSections(record: RecordDto, lang: Lang, context: ReportContext): PdfSection[] {
  const l = labels(lang);
  const data = record.data as ControllerRecordData;
  const sections: PdfSection[] = [identificationSection(record, lang)];
  pushSection(sections, {
    title: l.record.purposes,
    table: data.purposes?.length
      ? {
          headers: [l.record.purpose, l.record.legalBasis, l.record.legitimateInterest],
          rows: data.purposes.map((purpose) => [
            purpose.text,
            purpose.legalBasis ? l.legalBasis[purpose.legalBasis] : PDF_DASH,
            present(purpose.legitimateInterest),
          ]),
        }
      : undefined,
  });
  pushSection(sections, {
    title: l.record.dataSubjects,
    paragraphs: bullets(data.dataSubjectCategories),
    fields: [
      { label: l.record.vulnerablePeople, value: yesNo(data.vulnerablePeople, l) },
      { label: l.record.minors, value: yesNo(data.minors, l) },
      { label: l.record.volumeBand, value: data.volumeBand ? l.volumeBand[data.volumeBand] : PDF_DASH },
    ],
  });
  pushSection(sections, {
    title: l.record.dataCategories,
    table: data.dataCategories?.length
      ? {
          headers: [l.record.category, l.record.sensitive, l.record.article92Condition],
          rows: data.dataCategories.map((category) => [
            category.name,
            yesNo(category.sensitive, l),
            present(category.article92Condition),
          ]),
        }
      : undefined,
  });
  pushSection(sections, {
    title: l.record.recipients,
    paragraphs: bullets([...(data.recipientNames ?? []), ...(data.recipientIds ?? []).map((id) => partyName(context, id))]),
    fields: [{ label: l.record.noRecipients, value: yesNo(data.noRecipients, l) }],
  });
  pushSection(sections, {
    title: l.record.processors,
    paragraphs: bullets((data.processorIds ?? []).map((id) => partyName(context, id))),
  });
  pushSection(sections, {
    title: l.record.jointControllers,
    paragraphs: bullets((data.jointControllerIds ?? []).map((id) => partyName(context, id))),
  });
  pushSection(sections, {
    title: l.record.retentions,
    table: data.retentions?.length
      ? {
          headers: [l.record.category, l.record.activeDuration, l.record.archiveDuration, l.record.startPoint],
          rows: data.retentions.map((retention) => [
            retention.category,
            retention.activeDuration,
            present(retention.archiveDuration),
            present(retention.startPoint),
          ]),
        }
      : undefined,
  });
  pushSection(sections, securitySection(data.securityMeasures, lang));
  pushSection(sections, transfersSection(data.transfers, lang));
  pushSection(sections, {
    title: l.record.source,
    fields: [{ label: l.record.source, value: data.source ? l.recordSource[data.source] : PDF_DASH }],
  });
  pushSection(sections, {
    title: l.record.dpia,
    fields: [
      { label: l.record.dpiaReference, value: present(data.dpiaReference) },
      { label: l.record.dpiaDate, value: data.dpiaDate ? formatPdfDate(data.dpiaDate, lang) : PDF_DASH },
      { label: l.record.residualHighRisk, value: yesNo(data.residualHighRisk, l) },
    ],
  });
  const guidance = guidanceSection(record.guidance, lang);
  if (guidance) sections.push(guidance);
  return sections;
}

function processorRecordSections(record: RecordDto, lang: Lang, context: ReportContext): PdfSection[] {
  const l = labels(lang);
  const data = record.data as ProcessorRecordData;
  const sections: PdfSection[] = [identificationSection(record, lang)];
  pushSection(sections, {
    title: l.record.processingCategories,
    paragraphs: bullets(data.processingCategories),
  });
  pushSection(sections, {
    title: l.record.client,
    fields: [
      ...(data.clientId && context.partyNames?.has(data.clientId)
        ? [{ label: l.record.organisationName, value: partyName(context, data.clientId) }]
        : [{ label: l.record.clientId, value: present(data.clientId) }]),
      { label: l.record.clientDpo, value: present(data.clientDpo) },
      { label: l.record.clientRepresentative, value: present(data.clientRepresentative) },
    ],
  });
  pushSection(sections, {
    title: l.record.authorization,
    fields: [
      {
        label: l.record.authorizationType,
        value: data.authorizationType ? l.authorizationType[data.authorizationType] : PDF_DASH,
      },
      {
        label: l.record.authorizationDate,
        value: data.authorizationDate ? formatPdfDate(data.authorizationDate, lang) : PDF_DASH,
      },
    ],
  });
  pushSection(sections, {
    title: l.record.contract,
    fields: [
      { label: l.record.contractReference, value: present(data.contractReference) },
      { label: l.record.contractDate, value: data.contractDate ? formatPdfDate(data.contractDate, lang) : PDF_DASH },
      { label: l.record.alertHours, value: numText(data.alertHours), numeric: true },
    ],
  });
  pushSection(sections, {
    title: l.record.article283Clauses,
    paragraphs: bullets(data.article283Clauses?.map((code) => clauseLabel(code, lang))),
  });
  pushSection(sections, {
    title: l.record.subprocessors,
    paragraphs: bullets((data.subprocessorIds ?? []).map((id) => partyName(context, id))),
  });
  pushSection(sections, transfersSection(data.transfers, lang));
  pushSection(sections, securitySection(data.securityMeasures, lang));
  const guidance = guidanceSection(record.guidance, lang);
  if (guidance) sections.push(guidance);
  return sections;
}

function registerSummarySection(records: RecordDto[], lang: Lang): PdfSection {
  const l = labels(lang);
  return {
    title: l.register.summary,
    paragraphs: [l.register.count(records.length)],
    table: {
      headers: [l.common.name, l.common.status, l.common.version, l.common.reviewDate, l.common.updatedAt],
      rows: records.map((record) => [
        recordName(record),
        l.recordStatus[record.status],
        String(record.version),
        record.reviewDate ? formatPdfDate(record.reviewDate, lang) : PDF_DASH,
        formatPdfDate(record.updatedAt, lang),
      ]),
      numericColumns: [2],
    },
  };
}

export function controllerRecordFicheTemplate(record: RecordDto, lang: Lang, context: ReportContext = {}): ReportTemplate {
  const l = labels(lang);
  return {
    templateId: 'controller-record-fiche',
    title: l.titles.controllerRecordFiche,
    keyword: l.keywords.controllerRecordFiche,
    nature: l.natures.controllerRecordFiche,
    language: lang,
    sections: [...organisationSection(context, 'controller', lang), ...controllerRecordSections(record, lang, context)],
  };
}

export function processorRecordFicheTemplate(record: RecordDto, lang: Lang, context: ReportContext = {}): ReportTemplate {
  const l = labels(lang);
  return {
    templateId: 'processor-record-fiche',
    title: l.titles.processorRecordFiche,
    keyword: l.keywords.processorRecordFiche,
    nature: l.natures.processorRecordFiche,
    language: lang,
    sections: [...organisationSection(context, 'processor', lang), ...processorRecordSections(record, lang, context)],
  };
}

export function controllerRegisterTemplate(records: RecordDto[], lang: Lang, context: ReportContext = {}): ReportTemplate {
  const l = labels(lang);
  return {
    templateId: 'controller-register',
    title: l.titles.controllerRegister,
    keyword: l.keywords.controllerRegister,
    nature: l.natures.controllerRegister,
    language: lang,
    sections: [
      ...organisationSection(context, 'controller', lang),
      registerSummarySection(records, lang),
      ...records.flatMap((record) => controllerRecordSections(record, lang, context)),
    ],
  };
}

export function processorRegisterTemplate(records: RecordDto[], lang: Lang, context: ReportContext = {}): ReportTemplate {
  const l = labels(lang);
  return {
    templateId: 'processor-register',
    title: l.titles.processorRegister,
    keyword: l.keywords.processorRegister,
    nature: l.natures.processorRegister,
    language: lang,
    sections: [
      ...organisationSection(context, 'processor', lang),
      registerSummarySection(records, lang),
      ...records.flatMap((record) => processorRecordSections(record, lang, context)),
    ],
  };
}

/* ------------------------------------------------------------------------- */
/* Breach fiche                                                              */
/* ------------------------------------------------------------------------- */

export function breachFicheTemplate(breach: BreachDto, lang: Lang): ReportTemplate {
  const l = labels(lang);
  const data = breach.data;
  const sections: PdfSection[] = [];
  sections.push({
    title: l.breach.section,
    badges: [
      breachStatusBadge(data.status ?? 'open', lang),
      ...(breach.evaluation ? [severityBadge(breach.evaluation.level, lang)] : []),
    ],
    fields: [
      { label: l.common.identifier, value: breach.id },
      { label: l.breach.awarenessAt, value: data.awarenessAt ? formatPdfDateTime(data.awarenessAt, lang) : PDF_DASH },
      { label: l.breach.startedAt, value: data.startedAt ? formatPdfDateTime(data.startedAt, lang) : PDF_DASH },
      { label: l.breach.endedAt, value: data.endedAt ? formatPdfDateTime(data.endedAt, lang) : PDF_DASH },
      { label: l.breach.origin, value: data.origin ? l.breachOrigin[data.origin] : PDF_DASH },
      { label: l.breach.originIntent, value: data.originIntent ? l.originIntent[data.originIntent] : PDF_DASH },
      { label: l.breach.affectedPeopleCount, value: numText(data.affectedPeopleCount), numeric: true },
      { label: l.breach.affectedRecordCount, value: numText(data.affectedRecordCount), numeric: true },
      { label: l.common.createdAt, value: formatPdfDateTime(breach.createdAt, lang) },
      { label: l.common.updatedAt, value: formatPdfDateTime(breach.updatedAt, lang) },
    ],
    paragraphs: [
      ...(data.description ? [`${l.breach.description} : ${data.description}`] : []),
      ...(data.consequences ? [`${l.breach.consequences} : ${data.consequences}`] : []),
    ],
  });
  pushSection(sections, {
    title: l.breach.natureAndCircumstances,
    paragraphs: [
      ...(data.nature ?? []).map((nature) => `${l.breach.nature} : ${l.breachNature[nature]}`),
      ...(data.circumstances ?? []).map(
        (circumstance) => `${l.breach.circumstance} : ${l.breachCircumstance[circumstance]}`,
      ),
    ],
  });
  pushSection(sections, {
    title: l.breach.measures,
    paragraphs: [
      ...(data.measuresTaken ? [`${l.breach.measuresTaken} : ${data.measuresTaken}`] : []),
      ...(data.measuresPlanned ? [`${l.breach.measuresPlanned} : ${data.measuresPlanned}`] : []),
    ],
  });
  if (breach.evaluation) {
    const evaluation = breach.evaluation;
    sections.push({
      title: l.breach.enisaEvaluation,
      badges: [severityBadge(evaluation.level, lang)],
      fields: [
        { label: l.breach.dpc, value: String(evaluation.dpc), numeric: true },
        { label: l.breach.ei, value: String(evaluation.ei), numeric: true },
        { label: l.breach.cb, value: String(evaluation.cb), numeric: true },
        { label: l.breach.score, value: String(evaluation.score), numeric: true },
        { label: l.breach.level, value: l.severity[evaluation.level] },
      ],
      paragraphs: [
        `${l.breach.formula} : ${evaluation.formula}`,
        `${l.breach.source} : ${evaluation.source}`,
      ],
    });
  }
  sections.push({
    title: l.breach.deadlines,
    fields: [
      {
        label: l.breach.controllerDeadline,
        value: breach.controllerDeadline ? formatPdfDateTime(breach.controllerDeadline, lang) : PDF_DASH,
      },
    ],
    table: breach.processorDeadlines.length
      ? {
          headers: [l.breach.client, l.breach.deadline, l.breach.hours],
          rows: breach.processorDeadlines.map((deadline) => [
            deadline.clientName ?? deadline.clientId,
            deadline.deadline ? formatPdfDateTime(deadline.deadline, lang) : PDF_DASH,
            deadline.hours === null ? PDF_DASH : String(deadline.hours),
          ]),
          numericColumns: [2],
        }
      : undefined,
  });
  const guidance = guidanceSection(breach.guidance, lang);
  if (guidance) sections.push(guidance);
  return {
    templateId: 'breach-fiche',
    title: l.titles.breachFiche,
    keyword: l.keywords.breachFiche,
    nature: l.natures.breachFiche,
    language: lang,
    sections,
  };
}

/* ------------------------------------------------------------------------- */
/* CNIL notification dossier — always French (SPEC §21)                      */
/* ------------------------------------------------------------------------- */

const CNIL_CONTENT_FIELDS = [
  'organizationIdentity',
  'sector',
  'nature',
  'peopleCategories',
  'peopleCount',
  'recordCategories',
  'recordCount',
  'contactName',
  'contactDetails',
  'likelyConsequences',
  'measures',
  'startedAt',
  'endedAt',
  'awarenessAt',
  'circumstances',
  'origin',
  'processorInvolved',
  'otherMemberStatesExplanation',
  'communicationStatus',
  'communicationJustification',
  'lateReason',
  'sentAt',
  'cnilNumber',
] as const;

type CnilContentField = (typeof CNIL_CONTENT_FIELDS)[number];

const CNIL_DATE_FIELDS: ReadonlySet<CnilContentField> = new Set([
  'startedAt',
  'endedAt',
  'awarenessAt',
  'sentAt',
]);

function cnilContentFields(data: CnilNotificationInput, lang: Lang): PdfField[] {
  const l = labels(lang);
  const fields: PdfField[] = [];
  for (const key of CNIL_CONTENT_FIELDS) {
    const value = data[key];
    if (value === undefined || value === null || value === '') continue;
    let text: string;
    if (key === 'peopleCount' || key === 'recordCount') {
      text = String(value);
    } else if (CNIL_DATE_FIELDS.has(key)) {
      text = formatPdfDateTime(String(value), lang);
    } else if (key === 'communicationStatus') {
      text = l.communicationStatus[value as 'done' | 'planned' | 'not_done'] ?? String(value);
    } else {
      text = String(value);
    }
    fields.push({
      label: l.cnil.fields[key],
      value: text,
      numeric: key === 'peopleCount' || key === 'recordCount',
    });
  }
  return fields;
}

export function cnilNotificationTemplate(notification: CnilNotificationDto): ReportTemplate {
  // SPEC §21: the CNIL notification dossier is always in French, whatever the
  // requested export language. This builder intentionally takes no `lang`.
  const lang: Lang = 'fr';
  const l = labels(lang);
  const sections: PdfSection[] = [
    {
      title: l.cnil.section,
      badges: [
        flowStatusBadge(notification.status, lang),
        { label: l.notificationType[notification.type], icon: 'dot', tone: 'violet' },
      ],
      fields: [
        { label: l.common.identifier, value: notification.id },
        { label: l.cnil.breach, value: notification.breachId },
        { label: l.cnil.ready, value: yesNo(notification.ready, l) },
        { label: l.cnil.sentAt, value: notification.sentAt ? formatPdfDateTime(notification.sentAt, lang) : PDF_DASH },
        { label: l.cnil.cnilNumber, value: present(notification.cnilNumber) },
        { label: l.common.createdAt, value: formatPdfDateTime(notification.createdAt, lang) },
        { label: l.common.updatedAt, value: formatPdfDateTime(notification.updatedAt, lang) },
      ],
    },
    {
      title: l.cnil.content,
      fields: cnilContentFields(notification.data, lang),
    },
  ];
  const guidance = guidanceSection(notification.guidance, lang);
  if (guidance) sections.push(guidance);
  return {
    templateId: 'cnil-notification',
    title: l.titles.cnilNotification,
    keyword: l.keywords.cnilNotification,
    nature: l.natures.cnilNotification,
    language: lang,
    sections,
  };
}

/* ------------------------------------------------------------------------- */
/* Processor alert packet (language of the client)                           */
/* ------------------------------------------------------------------------- */

const ALERT_CONTENT_FIELDS = [
  'processorIdentity',
  'followUpContact',
  'processingAndContract',
  'awarenessAt',
  'description',
  'nature',
  'circumstances',
  'dataCategories',
  'peopleCategories',
  'peopleCount',
  'recordCount',
  'likelyConsequences',
  'measuresTaken',
  'subprocessors',
  'unknownElements',
  'nextComplementAt',
] as const;

type AlertContentField = (typeof ALERT_CONTENT_FIELDS)[number];

const ALERT_DATE_FIELDS: ReadonlySet<AlertContentField> = new Set(['awarenessAt', 'nextComplementAt']);

function alertContentFields(content: ProcessorAlertInput, lang: Lang): PdfField[] {
  const l = labels(lang);
  const fields: PdfField[] = [];
  for (const key of ALERT_CONTENT_FIELDS) {
    const value = content[key];
    if (value === undefined || value === null || value === '') continue;
    const text =
      key === 'peopleCount' || key === 'recordCount'
        ? String(value)
        : ALERT_DATE_FIELDS.has(key)
          ? formatPdfDateTime(String(value), lang)
          : String(value);
    fields.push({
      label: l.alert.fields[key],
      value: text,
      numeric: key === 'peopleCount' || key === 'recordCount',
    });
  }
  return fields;
}

export function processorAlertPacketTemplate(alert: ProcessorAlertDto, context: ReportContext = {}): ReportTemplate {
  const lang = alert.language;
  const l = labels(lang);
  const sections: PdfSection[] = [
    {
      title: l.alert.section,
      badges: [flowStatusBadge(alert.status, lang)],
      fields: [
        { label: l.common.identifier, value: alert.id },
        { label: l.alert.client, value: partyName(context, alert.clientId) },
        { label: l.alert.version, value: String(alert.version), numeric: true },
        { label: l.common.language, value: alert.language.toUpperCase() },
        { label: l.alert.sendMethod, value: present(alert.sendMethod) },
        {
          label: l.alert.acknowledgementAt,
          value: alert.acknowledgementAt ? formatPdfDateTime(alert.acknowledgementAt, lang) : PDF_DASH,
        },
        { label: l.common.createdAt, value: formatPdfDateTime(alert.createdAt, lang) },
        { label: l.common.updatedAt, value: formatPdfDateTime(alert.updatedAt, lang) },
      ],
    },
    {
      title: l.alert.content,
      fields: alertContentFields(alert.content, lang),
    },
  ];
  return {
    templateId: 'processor-alert-packet',
    title: l.titles.processorAlertPacket,
    keyword: l.keywords.processorAlertPacket,
    nature: l.natures.processorAlertPacket,
    language: lang,
    sections,
  };
}

/* ------------------------------------------------------------------------- */
/* Obligations report                                                        */
/* ------------------------------------------------------------------------- */

export function obligationsReportTemplate(obligations: ObligationDto[], lang: Lang): ReportTemplate {
  const l = labels(lang);
  const sections: PdfSection[] = [
    {
      title: l.obligations.summary,
      paragraphs: [l.register.count(obligations.length)],
      table: {
        headers: [l.obligations.obligation, l.common.status],
        rows: obligations.map((obligation) => [obligation.label, l.obligationStatus[obligation.status]]),
      },
    },
  ];
  for (const obligation of obligations) {
    sections.push({
      title: obligation.label,
      badges: [
        obligationStatusBadge(obligation.status, lang),
        ...(obligation.overridden ? [{ label: l.badges.overridden, icon: 'dot', tone: 'amber' } as PdfBadge] : []),
      ],
      paragraphs: [obligation.reasoning, ...obligation.alerts],
      articles: [{ reference: obligation.article }],
    });
  }
  return {
    templateId: 'obligations-report',
    title: l.titles.obligationsReport,
    keyword: l.keywords.obligationsReport,
    nature: l.natures.obligationsReport,
    language: lang,
    sections,
  };
}

/* ------------------------------------------------------------------------- */
/* Erasure report (procès-verbal)                                            */
/* ------------------------------------------------------------------------- */

export function erasurePvTemplate(erasure: ErasureDto, lang: Lang): ReportTemplate {
  const l = labels(lang);
  return {
    templateId: 'erasure-pv',
    title: l.titles.erasurePv,
    keyword: l.keywords.erasurePv,
    nature: l.natures.erasurePv,
    language: lang,
    sections: [
      {
        title: l.erasure.section,
        fields: [
          { label: l.erasure.entityType, value: l.entityType[erasure.entityType] },
          { label: l.erasure.entityId, value: erasure.entityId },
          { label: l.erasure.at, value: formatPdfDateTime(erasure.at, lang) },
          { label: l.erasure.actor, value: erasure.actor },
          { label: l.erasure.pvSha256, value: erasure.pvSha256 },
          { label: l.common.identifier, value: erasure.id },
        ],
      },
    ],
  };
}

