import type { Lang } from './core';

/**
 * Mandatory contract clauses of GDPR Article 28(3), points (a) to (h). The
 * codes are the values stored in `article283Clauses`; other values are kept as
 * free text so that imported data is never lost.
 */
export const ARTICLE_28_3_CLAUSES = [
  { code: 'instructions_documented', point: 'a', fr: 'Traitement sur instruction documentée du responsable', en: 'Processing only on documented instructions from the controller' },
  { code: 'confidentiality', point: 'b', fr: 'Confidentialité des personnes autorisées à traiter les données', en: 'Confidentiality of the persons authorised to process the data' },
  { code: 'security', point: 'c', fr: 'Mesures de sécurité de l’article 32', en: 'Security measures required by Article 32' },
  { code: 'subprocessing_authorization', point: 'd', fr: 'Conditions de recours à un autre sous-traitant', en: 'Conditions for engaging another processor' },
  { code: 'assistance_rights', point: 'e', fr: 'Aide pour répondre aux demandes des personnes', en: 'Assistance in responding to data subject requests' },
  { code: 'breach_notification', point: 'f', fr: 'Aide pour la sécurité, les violations et l’AIPD (articles 32 à 36)', en: 'Assistance with security, breaches and DPIA (Articles 32 to 36)' },
  { code: 'delete_or_return', point: 'g', fr: 'Suppression ou restitution des données en fin de prestation', en: 'Deletion or return of the data at the end of the services' },
  { code: 'audits', point: 'h', fr: 'Informations de conformité mises à disposition et audits', en: 'Compliance information made available and audits' },
] as const;

export function clauseLabel(code: string, lang: Lang): string {
  const clause = ARTICLE_28_3_CLAUSES.find((item) => item.code === code);
  return clause ? `${clause[lang]} (28.3.${clause.point})` : code;
}
