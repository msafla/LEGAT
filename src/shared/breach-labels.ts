import type { Lang } from './core';

/**
 * Human labels of the breach enumerations, shared by the CNIL dossier and the
 * client alert prefill so that no technical code reaches a legal document.
 */
export const BREACH_LABELS = {
  fr: {
    nature: {
      confidentiality: 'Perte de confidentialité',
      integrity: 'Perte d’intégrité',
      availability: 'Perte de disponibilité',
    },
    circumstance: {
      lost_equipment: 'Perte ou vol d’équipement',
      unwanted_publication: 'Publication non voulue',
      wrong_recipient: 'Envoi au mauvais destinataire',
      hacking: 'Piratage',
      malware: 'Logiciel malveillant',
      internal_error: 'Erreur interne',
      other: 'Autre',
    },
    origin: { internal: 'Interne', external: 'Externe', unknown: 'Origine inconnue' },
    originIntent: { accidental: 'accidentelle', malicious: 'malveillante', unknown: 'intention inconnue' },
  },
  en: {
    nature: {
      confidentiality: 'Loss of confidentiality',
      integrity: 'Loss of integrity',
      availability: 'Loss of availability',
    },
    circumstance: {
      lost_equipment: 'Lost or stolen equipment',
      unwanted_publication: 'Unintended publication',
      wrong_recipient: 'Sent to the wrong recipient',
      hacking: 'Hacking',
      malware: 'Malware',
      internal_error: 'Internal error',
      other: 'Other',
    },
    origin: { internal: 'Internal', external: 'External', unknown: 'Unknown origin' },
    originIntent: { accidental: 'accidental', malicious: 'malicious', unknown: 'unknown intent' },
  },
} as const;

type LabelGroup = keyof (typeof BREACH_LABELS)['fr'];

export function breachLabel(group: LabelGroup, code: string, lang: Lang): string {
  return (BREACH_LABELS[lang][group] as Record<string, string>)[code] ?? code;
}

export function breachLabels(group: LabelGroup, codes: readonly string[] | undefined, lang: Lang): string {
  return (codes ?? []).map((code) => breachLabel(group, code, lang)).join(', ');
}

/** Reads labels (or codes) written by a processor alert back into enum codes. */
export function breachCodes<T extends string>(group: LabelGroup, text: string | undefined, allowed: readonly T[]): T[] {
  const tokens = new Set((text ?? '').split(/[,;\n]/).map((token) => token.trim().toLowerCase()).filter(Boolean));
  return allowed.filter(
    (code) =>
      tokens.has(code) ||
      tokens.has(breachLabel(group, code, 'fr').toLowerCase()) ||
      tokens.has(breachLabel(group, code, 'en').toLowerCase()),
  );
}

/** Labels of the chronology entries written by LEGAT itself; a person's own text is returned unchanged. */
const CHRONOLOGY_LABELS: Record<string, Record<Lang, string>> = {
  'breach.opened': { fr: 'Violation enregistrée', en: 'Breach recorded' },
  'breach.updated': { fr: 'Violation modifiée', en: 'Breach updated' },
  'breach.closed': { fr: 'Violation clôturée', en: 'Breach closed' },
  'breach.reopened': { fr: 'Violation rouverte', en: 'Breach reopened' },
  'cnil_notification.prepared': { fr: 'Notification CNIL préparée', en: 'CNIL notification prepared' },
  'cnil_notification.updated': { fr: 'Dossier CNIL modifié', en: 'CNIL dossier updated' },
  'cnil_notification.sent': { fr: 'Notification CNIL envoyée', en: 'CNIL notification sent' },
  'processor_alert.prepared': { fr: 'Alerte client préparée', en: 'Client alert prepared' },
  'processor_alert.sent': { fr: 'Alerte client envoyée', en: 'Client alert sent' },
};

export function chronologyLabel(label: string, lang: Lang): string {
  return CHRONOLOGY_LABELS[label]?.[lang] ?? label;
}
