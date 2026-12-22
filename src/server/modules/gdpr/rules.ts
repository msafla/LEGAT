import type {
  BreachData,
  BreachEvaluation,
  ControllerRecordData,
  DpiaCriterion,
  DpiaScreeningInput,
  ObligationDto,
  OrganisationInput,
  ProcessorRecordData,
  SeverityLevel,
} from '../../../shared/gdpr';
import type { Guidance, Lang } from '../../../shared/core';

export const CONTENT_VERSION = '2026.12.20-brand.1';
export const ENISA_SOURCE =
  'ENISA, Recommendations for a methodology of the assessment of severity of personal data breaches, v1.0, 2013';

const DPC_BASE = { simple: 1, behavioral: 2, financial: 3, sensitive: 4 } as const;
const EI_VALUE = { negligible: 0.25, limited: 0.5, significant: 0.75, maximum: 1 } as const;

const text = (lang: Lang, fr: string, en: string) => (lang === 'fr' ? fr : en);

export function emptyGuidance(): Guidance {
  return { missing: [], warnings: [], next: null, terms: [] };
}

function addMissing(
  guidance: Guidance,
  field: string,
  label: string,
  article: string,
  lang: Lang,
  question?: string,
  help?: string,
): void {
  guidance.missing.push({ field, label, article });
  if (!guidance.next) {
    guidance.next = {
      field,
      question: question ?? label,
      help: help ?? text(lang, 'Renseignez ce champ pour compléter la fiche.', 'Fill this field to complete the record.'),
    };
  }
}

function addWarning(
  guidance: Guidance,
  code: string,
  field: string,
  message: string,
  rule: string,
  article: string,
  blocking = false,
): void {
  guidance.warnings.push({ code, field, message, rule, article, blocking });
}

export function normalizeControllerData(data: ControllerRecordData): ControllerRecordData {
  return {
    ...data,
    jointControllerIds: data.jointControllerIds ?? [],
    purposes: data.purposes ?? [],
    dataSubjectCategories: data.dataSubjectCategories ?? [],
    dataCategories: data.dataCategories ?? [],
    recipientNames: data.recipientNames ?? [],
    recipientIds: data.recipientIds ?? [],
    processorIds: data.processorIds ?? [],
    transfers: data.transfers ?? [],
    retentions: data.retentions ?? [],
    securityMeasures: data.securityMeasures ?? [],
  };
}

export function normalizeProcessorData(data: ProcessorRecordData): ProcessorRecordData {
  return {
    ...data,
    processingCategories: data.processingCategories ?? [],
    subprocessorIds: data.subprocessorIds ?? [],
    transfers: data.transfers ?? [],
    securityMeasures: data.securityMeasures ?? [],
    article283Clauses: data.article283Clauses ?? [],
  };
}

export function controllerGuidance(
  input: ControllerRecordData,
  lang: Lang = 'fr',
): Guidance {
  const data = normalizeControllerData(input);
  const guidance = emptyGuidance();
  const purposes = data.purposes ?? [];
  const categories = data.dataCategories ?? [];
  const retentions = data.retentions ?? [];
  const transfers = data.transfers ?? [];

  if (!data.name?.trim()) {
    addMissing(guidance, 'name', text(lang, 'Nom du traitement', 'Processing name'), '30.1.a', lang,
      text(lang, 'Quel est le nom de ce traitement ?', 'What is the name of this processing operation?'));
  }
  if (purposes.length === 0) {
    addMissing(guidance, 'purposes', text(lang, 'Finalités', 'Purposes'), '30.1.b', lang,
      text(lang, 'Pourquoi collectez-vous ces données ?', 'Why do you collect this data?'));
  }
  if ((data.dataSubjectCategories ?? []).length === 0) {
    addMissing(guidance, 'dataSubjectCategories', text(lang, 'Catégories de personnes concernées', 'Data subject categories'), '30.1.c', lang);
  }
  if (categories.length === 0) {
    addMissing(guidance, 'dataCategories', text(lang, 'Catégories de données', 'Data categories'), '30.1.c', lang);
  }
  if (!(data.noRecipients || (data.recipientNames?.length ?? 0) > 0 || (data.recipientIds?.length ?? 0) > 0)) {
    addMissing(guidance, 'recipients', text(lang, 'Destinataires ou absence de destinataires', 'Recipients or no recipients'), '30.1.d', lang);
  }
  if (retentions.length === 0) {
    addMissing(guidance, 'retentions', text(lang, 'Durées de conservation', 'Retention periods'), '30.1.f', lang);
  }
  if ((data.securityMeasures ?? []).length === 0) {
    addMissing(guidance, 'securityMeasures', text(lang, 'Mesures de sécurité', 'Security measures'), '30.1.g, 32', lang);
  }

  for (const [index, purpose] of purposes.entries()) {
    const words = purpose.text.trim().split(/\s+/).filter(Boolean).length;
    if (words < 4 || /^(gestion|divers|autres|management|miscellaneous|other)\.?$/i.test(purpose.text.trim())) {
      addWarning(guidance, 'vague_purpose', `purposes.${index}.text`,
        text(lang, 'Finalité trop vague : précisez le résultat attendu.', 'Purpose is too vague: specify the expected outcome.'),
        'Une finalité doit être déterminée, explicite et légitime.', '5.1.b, 30.1.b');
    }
    if (purpose.legalBasis === 'legitimate_interest' && !purpose.legitimateInterest?.trim()) {
      addWarning(guidance, 'legitimate_interest_missing', `purposes.${index}.legitimateInterest`,
        text(lang, 'Décrivez l’intérêt légitime poursuivi.', 'Describe the legitimate interest pursued.'),
        'L’intérêt légitime doit être documenté et mis en balance.', '6.1.f');
    }
    if (purpose.legalBasis === 'legal_obligation' && !purpose.legalText?.trim()) {
      addWarning(guidance, 'legal_obligation_text_missing', `purposes.${index}.legalText`,
        text(lang, 'Indiquez le texte qui impose cette obligation.', 'Identify the law imposing this obligation.'),
        'Une obligation légale doit être fondée sur un texte.', '6.1.c');
    }
    const subjects = (data.dataSubjectCategories ?? []).join(' ').toLowerCase();
    if (purpose.legalBasis === 'consent' && /(salari|employ|candidate|candidat|worker)/.test(subjects)) {
      addWarning(guidance, 'employee_consent', `purposes.${index}.legalBasis`,
        text(lang, 'Le consentement d’un salarié ou candidat est rarement libre : vérifiez la base légale.', 'Employee or candidate consent is rarely free: verify the legal basis.'),
        'Le consentement doit être libre, spécifique, éclairé et univoque.', '4.11, 7, 88');
    }
  }

  for (const [index, category] of categories.entries()) {
    if (category.sensitive && !category.article92Condition?.trim()) {
      addWarning(guidance, 'article_92_condition_missing', `dataCategories.${index}.article92Condition`,
        text(lang, 'Condition de l’article 9.2 manquante pour une donnée sensible.', 'Article 9.2 condition is missing for sensitive data.'),
        'Une donnée sensible exige une exception de l’article 9.2.', '9.1, 9.2', true);
    }
    if (category.infraction && !category.infractionBasis?.trim()) {
      addWarning(guidance, 'article_10_basis_missing', `dataCategories.${index}.infractionBasis`,
        text(lang, 'Fondement de l’article 10 manquant.', 'Article 10 legal basis is missing.'),
        'Les données d’infraction nécessitent un fondement habilité.', '10', false);
    }
  }

  for (const [index, retention] of retentions.entries()) {
    if (retention.unlimited || /illimit|indéfin|unlimited|indefinite/i.test(retention.activeDuration)) {
      addWarning(guidance, 'unlimited_retention', `retentions.${index}.activeDuration`,
        text(lang, 'Une durée illimitée est refusée : définissez une durée ou un critère de suppression.', 'Unlimited retention is refused: define a duration or deletion criterion.'),
        'La durée de conservation doit être limitée et documentée.', '5.1.e, 30.1.f', true);
    }
    if (!retention.startPoint?.trim()) {
      addWarning(guidance, 'retention_start_missing', `retentions.${index}.startPoint`,
        text(lang, 'Précisez le point de départ de la durée.', 'Specify the starting point of the retention period.'),
        'Le point de départ rend la durée vérifiable.', '5.1.e, 30.1.f');
    }
  }

  for (const [index, transfer] of transfers.entries()) {
    if (!transfer.guarantee || transfer.guarantee === 'none') {
      addWarning(guidance, 'transfer_guarantee_missing', `transfers.${index}.guarantee`,
        text(lang, 'Garantie manquante pour ce transfert hors UE.', 'Missing safeguard for this transfer outside the EEA.'),
        'Un transfert hors UE doit reposer sur un mécanisme des articles 44 à 49.', '44–49', true);
    }
  }

  if (data.minors || data.vulnerablePeople) {
    addWarning(guidance, 'vulnerable_people_dpia', 'vulnerablePeople',
      text(lang, 'Personnes vulnérables ou mineurs : revérifiez le criblage AIPD.', 'Vulnerable people or minors: review the DPIA screening.'),
      'Ce facteur est un critère du WP248 et peut imposer une AIPD.', '35', false);
    if (!guidance.terms.includes('aipd')) guidance.terms.push('aipd');
  }
  for (const term of ['finalite', 'base_legale', 'donnees_sensibles', 'duree_conservation', 'transfert_hors_ue']) {
    if (!guidance.terms.includes(term)) guidance.terms.push(term);
  }
  return guidance;
}

export function processorGuidance(input: ProcessorRecordData, lang: Lang = 'fr'): Guidance {
  const data = normalizeProcessorData(input);
  const guidance = emptyGuidance();
  if (!data.name?.trim()) addMissing(guidance, 'name', text(lang, 'Nom de la fiche', 'Record name'), '30.2', lang);
  if (!data.clientId) addMissing(guidance, 'clientId', text(lang, 'Client responsable', 'Controller client'), '30.2.a', lang);
  if ((data.processingCategories ?? []).length === 0) addMissing(guidance, 'processingCategories', text(lang, 'Catégories de traitements', 'Processing categories'), '30.2.b', lang);
  if ((data.securityMeasures ?? []).length === 0) addMissing(guidance, 'securityMeasures', text(lang, 'Mesures de sécurité', 'Security measures'), '30.2.d, 32', lang);
  if (!data.contractReference?.trim()) {
    addWarning(guidance, 'processor_contract_missing', 'contractReference',
      text(lang, 'Référence du contrat de sous-traitance manquante.', 'Processor contract reference is missing.'),
      'Le contrat doit préciser les clauses de l’article 28.3.', '28.3', true);
  }
  if ((data.article283Clauses ?? []).length === 0) {
    addWarning(guidance, 'article_283_clauses_missing', 'article283Clauses',
      text(lang, 'Cochez les clauses de l’article 28.3 une à une.', 'Check each Article 28.3 clause individually.'),
      'Les clauses obligatoires doivent être documentées.', '28.3', true);
  }
  for (const [index, transfer] of (data.transfers ?? []).entries()) {
    if (!transfer.guarantee || transfer.guarantee === 'none') {
      addWarning(guidance, 'transfer_guarantee_missing', `transfers.${index}.guarantee`,
        text(lang, 'Garantie manquante pour ce transfert hors UE.', 'Missing safeguard for this transfer outside the EEA.'),
        'Un transfert hors UE doit être encadré.', '44–49', true);
    }
  }
  guidance.terms.push('sous_traitant', 'sous_traitant_ulterieur');
  return guidance;
}

export function canValidateController(data: ControllerRecordData): boolean {
  const guidance = controllerGuidance(data);
  return guidance.missing.length === 0 && !guidance.warnings.some((warning) => warning.blocking);
}

export function canValidateProcessor(data: ProcessorRecordData): boolean {
  const guidance = processorGuidance(data);
  return guidance.missing.length === 0 && !guidance.warnings.some((warning) => warning.blocking);
}

export function prefillDpiaCriteria(record: ControllerRecordData): DpiaCriterion[] {
  const data = normalizeControllerData(record);
  const criteria = new Set<DpiaCriterion>();
  if ((data.dataCategories ?? []).some((category) => category.sensitive || category.infraction)) {
    criteria.add('sensitive_data');
  }
  if (data.minors || data.vulnerablePeople) criteria.add('vulnerable_people');
  if (data.volumeBand === '1000_10000' || data.volumeBand === 'gt10000') criteria.add('large_scale');
  if ((data.purposes ?? []).some((purpose) => /profil|scor|évalu|evaluat/i.test(purpose.text))) {
    criteria.add('evaluation_scoring');
  }
  if ((data.purposes ?? []).some((purpose) => /surveillance|monitoring|suivi systématique/i.test(purpose.text))) {
    criteria.add('systematic_monitoring');
  }
  return [...criteria];
}

export function computeDpia(
  input: DpiaScreeningInput,
  record?: ControllerRecordData,
): { conclusion: 'required' | 'not_required' | 'to_assess' | 'not_required_a_priori'; trace: string[]; criteria: DpiaCriterion[] } {
  const criteria = [...new Set([...(input.criteria ?? (record ? prefillDpiaCriteria(record) : []))])];
  const trace: string[] = [];
  if (input.mandatoryListType) {
    trace.push('CNIL mandatory list (deliberation 2018-327) -> required');
    return { conclusion: 'required', trace, criteria };
  }
  trace.push('CNIL mandatory list: not selected');
  if (input.article35_3) {
    trace.push('GDPR Article 35.3 case -> required');
    return { conclusion: 'required', trace, criteria };
  }
  trace.push('GDPR Article 35.3: not selected');
  if (input.exemptionListType) {
    trace.push('CNIL exemption list (deliberation 2019-118) -> not required');
    return { conclusion: 'not_required', trace, criteria };
  }
  trace.push('CNIL exemption list: not selected');
  trace.push(`WP248 criteria selected: ${criteria.length}`);
  if (criteria.length >= 2) {
    trace.push('WP248: at least two criteria -> required');
    return { conclusion: 'required', trace, criteria };
  }
  if (criteria.length === 1) {
    trace.push('WP248: one criterion -> to assess with documented justification');
    return { conclusion: 'to_assess', trace, criteria };
  }
  trace.push('WP248: no criterion -> not required a priori');
  return { conclusion: 'not_required_a_priori', trace, criteria };
}

export function severityForScore(score: number): SeverityLevel {
  if (score < 2) return 'low';
  if (score < 3) return 'medium';
  if (score < 4) return 'high';
  return 'very_high';
}

export function computeEnisa(data: BreachData): BreachEvaluation | null {
  const categories = data.dpcCategories?.length ? data.dpcCategories : data.dpcCategory ? [data.dpcCategory] : [];
  const levels = data.eiLevels?.length ? data.eiLevels : data.eiLevel ? [data.eiLevel] : [];
  if (categories.length === 0 || levels.length === 0) return null;
  const base = Math.max(...categories.map((category) => DPC_BASE[category]));
  const dpc = data.dpcScore ?? base;
  const ei = Math.max(...levels.map((level) => EI_VALUE[level]));
  const cb = Math.min(
    2,
    (data.cbConfidentiality ?? 0) +
      (data.cbIntegrity ?? 0) +
      (data.cbAvailability ?? 0) +
      (data.maliciousIntent ? 0.5 : 0),
  );
  const rawScore = dpc * ei + cb;
  const score = Math.round(rawScore * 100) / 100;
  const flags: Array<'over_100_people' | 'unintelligible_data'> = [];
  if ((data.affectedPeopleCount ?? 0) > 100) flags.push('over_100_people');
  if (data.unintelligibleData || data.communicationExceptions?.includes('unintelligible')) {
    flags.push('unintelligible_data');
  }
  const level = data.severityOverride && data.severityJustification?.trim()
    ? data.severityOverride
    : severityForScore(score);
  return {
    dpc,
    ei,
    cb: Math.round(cb * 100) / 100,
    score,
    level,
    flags,
    formula: `SE = DPC × EI + CB = ${dpc} × ${ei} + ${cb} = ${score}`,
    source: ENISA_SOURCE,
  };
}

/** LEGAT's suggestion thresholds are deliberately not attributed to ENISA. */
export function suggestedDecisions(evaluation: BreachEvaluation | null): {
  notifyCnil: boolean;
  communicateToPeople: boolean;
  basis: string;
} {
  // The retained level drives the suggestion, so a justified human correction counts (SPEC §8.2).
  const level = evaluation?.level ?? 'low';
  return {
    notifyCnil: level !== 'low',
    communicateToPeople: level === 'high' || level === 'very_high',
    basis: 'LEGAT choice (not ENISA): notify from Medium (SE ≥ 2), communicate from High (SE ≥ 3)',
  };
}

/** Adds elapsed hours, not calendar days: DST changes cannot alter a 72h deadline. */
export function addRealHours(iso: string, hours: number): string {
  const timestamp = Date.parse(iso);
  if (!Number.isFinite(timestamp)) throw new Error('invalid_datetime');
  return new Date(timestamp + hours * 3_600_000).toISOString();
}

export function hoursBetween(from: string, to: string): number {
  return (Date.parse(to) - Date.parse(from)) / 3_600_000;
}

export function retentionDeadline(closedAt: string, years: number): string {
  const date = new Date(closedAt);
  if (!Number.isFinite(date.getTime())) throw new Error('invalid_datetime');
  date.setUTCFullYear(date.getUTCFullYear() + years);
  return date.toISOString();
}

export function computeObligations(
  org: OrganisationInput & { id?: string },
  controllerRecords: Array<ControllerRecordData & { id?: string }>,
  processorRecords: ProcessorRecordData[],
  breaches: Array<BreachData & { cnilNotifiedAt?: string | null }>,
  dpiaConclusions: Array<{
    recordId: string;
    conclusion: string;
    residualHighRisk?: boolean;
    dpiaReference?: string;
    confirmed?: boolean;
    criteria?: DpiaCriterion[];
  }>,
  lang: Lang = 'fr',
  facts: {
    /** Processors used by the organisation as a controller. */
    processors?: Array<{ name: string; contractReference?: string }>;
    recordsToReview?: number;
    now?: string;
    formatDateTime?: (value: string) => string;
  } = {},
): ObligationDto[] {
  const t = (fr: string, en: string) => text(lang, fr, en);
  const result: ObligationDto[] = [];
  const add = (
    id: string,
    label: string,
    article: string,
    status: ObligationDto['status'],
    reasoning: string,
    alerts: string[] = [],
  ) => result.push({ id, label, article, status, reasoning, alerts, overridden: false });
  const dpo = org.dpo;
  const core = controllerRecords.filter((record) => (record.purposes ?? []).some((purpose) => purpose.coreActivity));
  const screeningFor = (record: ControllerRecordData & { id?: string }) =>
    dpiaConclusions.find((item) => item.recordId === record.id && item.confirmed);
  const hasConfirmed = (record: ControllerRecordData & { id?: string }, criterion: DpiaCriterion) =>
    screeningFor(record)?.criteria?.includes(criterion) ?? false;
  const monitoring = core.some(
    (record) => hasConfirmed(record, 'large_scale') && hasConfirmed(record, 'systematic_monitoring'),
  );
  const sensitiveLarge = core.some(
    (record) =>
      hasConfirmed(record, 'large_scale') &&
      (record.dataCategories ?? []).some((category) => category.sensitive || category.infraction),
  );
  const missingDpoScreening = core.some((record) => !screeningFor(record));
  const dpoRequired = Boolean(org.publicBody || monitoring || sensitiveLarge);
  const dpoStatus: ObligationDto['status'] = dpoRequired
    ? 'applicable'
    : missingDpoScreening
      ? 'to_verify'
      : 'not_applicable';
  const dpoAlerts: string[] = [];
  if (dpoRequired && !dpo?.designated) dpoAlerts.push(t('DPO obligatoire, aucun DPO renseigné', 'Mandatory DPO, no DPO recorded'));
  if (dpo?.designated && !dpo.cnilDeclarationDate) dpoAlerts.push(t('DPO désigné, non déclaré à la CNIL', 'DPO designated but not declared to the CNIL'));
  if (dpo?.designated && dpo.coordinatesPublished === false) dpoAlerts.push(t('Coordonnées du DPO non publiées', 'DPO contact details not published'));
  if (missingDpoScreening && !dpoRequired) dpoAlerts.push(t('Criblage WP248 confirmé manquant pour une activité de base', 'Confirmed WP248 screening missing for a core activity'));
  add('dpo', t('Désigner un DPO', 'Designate a DPO'), '37.1, 37.7', dpoStatus,
    dpoRequired ? t('Au moins une condition de l’article 37.1 est remplie avec des critères WP248 confirmés.', 'At least one Article 37.1 condition is met with confirmed WP248 criteria.') : missingDpoScreening ? t('Une activité de base attend un criblage WP248 confirmé avant de conclure.', 'A core activity needs a confirmed WP248 screening before a conclusion.') : t('Aucune condition de l’article 37.1 n’est détectée ; à revérifier si les activités changent.', 'No Article 37.1 condition is detected; review if activities change.'), dpoAlerts);

  const representativeRequired = org.establishedInEu === false && org.targetsPeopleInEu === true;
  add('representative', t('Représentant dans l’UE', 'EU representative'), '27', representativeRequired ? 'applicable' : 'not_applicable',
    representativeRequired ? t('Organisation hors UE ciblant des personnes dans l’UE.', 'Organization outside the EU targeting people in the EU.') : t('La règle de l’article 27 n’est pas déclenchée par le profil.', 'Article 27 is not triggered by this profile.'),
    representativeRequired && !org.representative?.name ? [t('Mandat absent', 'Mandate missing')] : []);

  const registerRequired = (org.roles ?? ['controller']).length > 0;
  add('records', t('Tenir les registres', 'Maintain records'), '30', registerRequired ? 'applicable' : 'not_applicable',
    t('L’exemption de l’article 30.5 est étroite ; en pratique le registre est presque toujours requis.', 'The Article 30.5 exemption is narrow; in practice records are almost always required.'),
    [
      ...(controllerRecords.length === 0 && (org.roles ?? []).includes('controller') ? [t('Registre responsable vide', 'Controller register is empty')] : []),
      ...(processorRecords.length === 0 && (org.roles ?? []).includes('processor') ? [t('Registre sous-traitant vide', 'Processor register is empty')] : []),
      ...(facts.recordsToReview ? [t(`${facts.recordsToReview} fiche(s) à réviser`, `${facts.recordsToReview} record(s) to review`)] : []),
    ]);

  const recordById = new Map(controllerRecords.map((record) => [record.id, record]));
  const recordName = (id: string | undefined) => recordById.get(id)?.name?.trim() || id || t('fiche sans nom', 'unnamed record');
  const requiredDpia = dpiaConclusions.filter((item) => item.conclusion === 'required');
  const missingDpia = requiredDpia.filter(
    (item) => !item.dpiaReference?.trim() && !recordById.get(item.recordId)?.dpiaReference?.trim(),
  );
  const unscreened = controllerRecords.filter(
    (record) => !dpiaConclusions.some((item) => item.recordId === record.id && item.confirmed && item.conclusion !== 'to_assess'),
  );
  add('dpia', t('Réaliser une AIPD lorsque nécessaire', 'Carry out a DPIA when required'), '35',
    requiredDpia.length > 0 ? 'applicable' : controllerRecords.length === 0 || unscreened.length > 0 ? 'to_verify' : 'not_applicable',
    [
      t('L’indicateur est calculé fiche par fiche selon les listes CNIL, l’article 35.3 puis WP248.', 'The indicator is calculated per record using CNIL lists, Article 35.3 then WP248.'),
      ...(unscreened.length > 0 ? [t(`${unscreened.length} fiche(s) sans criblage confirmé et concluant.`, `${unscreened.length} record(s) without a confirmed, conclusive screening.`)] : []),
    ].join(' '),
    missingDpia.map((item) => t(`AIPD nécessaire non référencée (${recordName(item.recordId)})`, `Required DPIA not referenced (${recordName(item.recordId)})`)));
  const residual = [...new Set([
    ...dpiaConclusions.filter((item) => item.residualHighRisk).map((item) => item.recordId),
    ...controllerRecords.filter((record) => record.residualHighRisk).map((record) => record.id),
  ])];
  add('prior_consultation', t('Consultation préalable de la CNIL', 'Prior CNIL consultation'), '36', residual.length > 0 ? 'applicable' : 'not_applicable',
    residual.length > 0 ? t('Un risque résiduel élevé est déclaré.', 'A residual high risk is declared.') : t('Aucun risque résiduel élevé déclaré.', 'No residual high risk declared.'),
    residual.map((id) => t(`Consultation préalable requise (${recordName(id)})`, `Prior consultation required (${recordName(id)})`)));

  const processors = facts.processors ?? [];
  const missingContracts = [
    ...processors.filter((party) => !party.contractReference?.trim()).map((party) => party.name),
    ...processorRecords.filter((record) => !record.contractReference?.trim()).map((record) => record.name?.trim() || t('fiche ST', 'processor record')),
  ];
  const missingClauses = processorRecords
    .filter((record) => record.contractReference?.trim() && (record.article283Clauses ?? []).length === 0)
    .map((record) => record.name?.trim() || t('fiche ST', 'processor record'));
  const hasProcessors = processors.length + processorRecords.length > 0;
  add('processor_contracts', t('Contrats de sous-traitance', 'Processor contracts'), '28.3', hasProcessors ? 'applicable' : 'not_applicable',
    hasProcessors ? t('Chaque sous-traitant doit être lié par un contrat documenté.', 'Every processor must be bound by a documented contract.') : t('Aucune relation de sous-traitance déclarée dans les fiches.', 'No processing relationship is declared in the records.'),
    [
      ...missingContracts.map((name) => t(`Contrat absent (${name})`, `Contract missing (${name})`)),
      ...missingClauses.map((name) => t(`Clauses de l’article 28.3 non renseignées (${name})`, `Article 28.3 clauses not recorded (${name})`)),
    ]);
  const hasJointControllers = controllerRecords.some((record) => (record.jointControllerIds ?? []).length > 0);
  add('joint_controllers', t('Accord de responsables conjoints', 'Joint controller agreement'), '26', hasJointControllers ? 'to_verify' : 'not_applicable',
    hasJointControllers ? t('Des responsables conjoints sont déclarés ; vérifiez l’accord écrit de l’article 26.', 'Joint controllers are declared; verify the written Article 26 agreement.') : t('Aucun responsable conjoint déclaré.', 'No joint controllers declared.'),
    hasJointControllers ? [t('Accord à vérifier', 'Agreement to verify')] : []);
  add('information', t('Information des personnes', 'Information of data subjects'), '13, 14', 'applicable',
    t('Chaque traitement doit faire l’objet des mentions d’information attendues.', 'Each processing operation requires the applicable information notices.'));
  add('rights', t('Procédure d’exercice des droits', 'Data subject rights procedure'), '12–22', 'applicable',
    t('Prévoir une procédure et suivre le délai d’un mois de l’article 12.3.', 'Maintain a procedure and track the one-month period in Article 12.3.'));
  const transferring = [...controllerRecords, ...processorRecords].filter((record) => (record.transfers ?? []).length > 0);
  const unframed = transferring.filter((record) =>
    (record.transfers ?? []).some((transfer) => !transfer.guarantee || transfer.guarantee === 'none'),
  );
  add('transfers', t('Encadrer les transferts hors UE', 'Frame transfers outside the EU'), '44–49', transferring.length > 0 ? 'applicable' : 'not_applicable',
    transferring.length > 0 ? t(`${transferring.length} fiche(s) déclarent un transfert hors UE.`, `${transferring.length} record(s) declare a transfer outside the EU.`) : t('Aucun transfert hors UE déclaré.', 'No transfer outside the EU declared.'),
    unframed.map((record) => t(`Garantie absente (${record.name?.trim() || 'fiche sans nom'})`, `Safeguard missing (${record.name?.trim() || 'unnamed record'})`)));
  const openBreaches = breaches.filter((breach) => breach.status !== 'closed');
  const formatDateTime = facts.formatDateTime ?? ((value: string) => value);
  const overdue = (breach: (typeof openBreaches)[number]) =>
    Boolean(facts.now && breach.awarenessAt && !breach.cnilNotifiedAt && breach.notifyCnil !== false &&
      ((breach.controllerRecordIds ?? []).length > 0 || breach.importedFromAlert || (breach.processorRecordIds ?? []).length === 0) &&
      Date.parse(facts.now) > Date.parse(addRealHours(breach.awarenessAt, 72)));
  add('breaches', t('Documenter et traiter les violations', 'Document and handle breaches'), '33, 34', 'applicable',
    t('Toutes les violations sont documentées, notifiées ou non.', 'All breaches are documented, whether notified or not.'),
    openBreaches.map((breach) => {
      const since = breach.awarenessAt ? formatDateTime(breach.awarenessAt) : t('date à renseigner', 'date missing');
      return overdue(breach)
        ? t(`Violation ouverte, délai de 72 h dépassé sans notification enregistrée (${since})`, `Open breach, 72-hour period exceeded with no notification recorded (${since})`)
        : t(`Violation ouverte (${since})`, `Open breach (${since})`);
    }));
  return result;
}
