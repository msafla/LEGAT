import type { Lang } from './core';

/** Stored traces are canonical English lines; this table gives their French wording. */
const FRENCH: Record<string, string> = {
  'CNIL mandatory list (deliberation 2018-327) -> required': 'Liste obligatoire de la CNIL (délibération 2018-327) : AIPD nécessaire',
  'CNIL mandatory list: not selected': 'Liste obligatoire de la CNIL : non retenue',
  'GDPR Article 35.3 case -> required': 'Cas de l’article 35.3 du RGPD : AIPD nécessaire',
  'GDPR Article 35.3: not selected': 'Article 35.3 du RGPD : non retenu',
  'CNIL exemption list (deliberation 2019-118) -> not required': 'Liste d’exemption de la CNIL (délibération 2019-118) : AIPD non nécessaire',
  'CNIL exemption list: not selected': 'Liste d’exemption de la CNIL : non retenue',
  'WP248: at least two criteria -> required': 'WP248 : au moins deux critères, AIPD nécessaire',
  'WP248: one criterion -> to assess with documented justification': 'WP248 : un critère, à apprécier avec une justification écrite',
  'WP248: no criterion -> not required a priori': 'WP248 : aucun critère, AIPD non nécessaire a priori',
};

export function dpiaTraceLine(line: string, lang: Lang): string {
  if (lang === 'en') return line.replace(' -> ', ': ');
  const count = /^WP248 criteria selected: (\d+)$/.exec(line);
  if (count) return `Critères WP248 retenus : ${count[1]}`;
  return FRENCH[line] ?? line;
}
