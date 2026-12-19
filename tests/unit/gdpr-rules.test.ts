/**
 * Unit tests for the pure GDPR rules in src/server/modules/gdpr/rules.ts.
 *
 * Spec references: SPEC.md §6 (controller register, art. 30.1), §8 (breach
 * register: ENISA severity method and the 72 h real-hours deadline), §11
 * (DPIA indicator, art. 35), §12 (obligations, art. 37 DPO), §20 (retention),
 * plus the owner-validated arbitration in docs/DECISIONS.md ("DPO rule inputs").
 *
 * All records, people and organisations in this file are fictitious.
 *
 * Convention: tests assert SPEC behavior. Where the spec is silent and the
 * source takes a position, the test is labelled "characterization" and the
 * point is listed in the discrepancy report delivered with this file. Tests
 * are never weakened to match a source bug.
 */
import { describe, expect, it } from 'vitest';
import {
  addRealHours,
  canValidateController,
  computeDpia,
  computeEnisa,
  computeObligations,
  controllerGuidance,
  ENISA_SOURCE,
  hoursBetween,
  prefillDpiaCriteria,
  retentionDeadline,
  severityForScore,
  suggestedDecisions,
} from '../../src/server/modules/gdpr/rules';
import type { Guidance } from '../../src/shared/core';
import type {
  BreachData,
  ControllerRecordData,
  DpiaCriterion,
  ObligationDto,
  OrganisationInput,
} from '../../src/shared/gdpr';

/* ------------------------------------------------------------------------- */
/* Fixtures (fictitious data only)                                           */
/* ------------------------------------------------------------------------- */

/** Complete record satisfying every "Obligatoire pour valider" field of SPEC §6.1. */
function validControllerRecord(): ControllerRecordData {
  return {
    name: 'Commandes de la boutique en ligne fictive',
    purposes: [
      { text: 'Honorer les commandes passées sur la boutique en ligne', legalBasis: 'contract' },
    ],
    dataSubjectCategories: ['Clients de la boutique fictive'],
    dataCategories: [{ name: 'Identité et coordonnées de livraison fictives' }],
    noRecipients: true,
    retentions: [
      {
        category: 'Identité et coordonnées fictives',
        activeDuration: '3 ans',
        startPoint: 'Dernière commande fictive',
      },
    ],
    securityMeasures: ['Chiffrement fictif des sauvegardes'],
  };
}

/** Controller record with a purpose marked as a core activity (SPEC §12 input). */
function coreActivityRecord(
  id: string,
  overrides: Partial<ControllerRecordData> = {},
): ControllerRecordData & { id: string } {
  return {
    ...validControllerRecord(),
    purposes: [{ text: 'Activité de base fictive', coreActivity: true }],
    ...overrides,
    id,
  };
}

function warningByCode(guidance: Guidance, code: string) {
  return guidance.warnings.find((warning) => warning.code === code);
}

function missingFields(guidance: Guidance): string[] {
  return guidance.missing.map((item) => item.field);
}

function obligation(result: ObligationDto[], id: string): ObligationDto | undefined {
  return result.find((item) => item.id === id);
}

const org = (overrides: Partial<OrganisationInput> = {}): OrganisationInput => ({
  name: 'Organisation fictive',
  ...overrides,
});

/* Europe/Paris wall clock, e.g. "2028-03-28 13:00" (independent of process TZ). */
const parisFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Paris',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function parisWallClock(iso: string): string {
  const parts = parisFormatter.formatToParts(new Date(iso));
  const value = (type: string): string => parts.find((part) => part.type === type)?.value ?? '';
  return `${value('year')}-${value('month')}-${value('day')} ${value('hour')}:${value('minute')}`;
}

/* ------------------------------------------------------------------------- */
/* SPEC §6.1 — required fields for validation                                */
/* ------------------------------------------------------------------------- */

describe('controllerGuidance — required fields (SPEC §6.1 "Obligatoire pour valider")', () => {
  it('an empty record reports every required field, in spec step order', () => {
    expect(missingFields(controllerGuidance({}))).toEqual([
      'name',
      'purposes',
      'dataSubjectCategories',
      'dataCategories',
      'recipients',
      'retentions',
      'securityMeasures',
    ]);
  });

  it('maps each missing field to the article of its spec step', () => {
    const guidance = controllerGuidance({});
    const articles = Object.fromEntries(guidance.missing.map((item) => [item.field, item.article]));
    expect(articles).toEqual({
      name: '30.1.a',
      purposes: '30.1.b',
      dataSubjectCategories: '30.1.c',
      dataCategories: '30.1.c',
      recipients: '30.1.d',
      retentions: '30.1.f',
      securityMeasures: '30.1.g, 32',
    });
  });

  it('points the "next" question at the first missing field', () => {
    expect(controllerGuidance({}).next?.field).toBe('name');
  });

  it('a complete record has no missing field, no warning and can be validated', () => {
    const record = validControllerRecord();
    const guidance = controllerGuidance(record);
    expect(guidance.missing).toEqual([]);
    expect(guidance.warnings).toEqual([]);
    expect(canValidateController(record)).toBe(true);
  });

  it('step 7: accepts « aucun » coché or at least one recipient', () => {
    const base = validControllerRecord();
    const noneChecked: ControllerRecordData = { ...base, noRecipients: true };
    const byName: ControllerRecordData = {
      ...base,
      noRecipients: undefined,
      recipientNames: ['Prestataire fictif'],
    };
    const byId: ControllerRecordData = {
      ...base,
      noRecipients: undefined,
      recipientIds: ['party-fictive-1'],
    };
    const neither: ControllerRecordData = { ...base, noRecipients: undefined };
    expect(missingFields(controllerGuidance(noneChecked))).not.toContain('recipients');
    expect(missingFields(controllerGuidance(byName))).not.toContain('recipients');
    expect(missingFields(controllerGuidance(byId))).not.toContain('recipients');
    expect(missingFields(controllerGuidance(neither))).toContain('recipients');
  });

  it('labels are bilingual (SPEC §21)', () => {
    expect(controllerGuidance({}, 'fr').missing[0]?.label).toBe('Nom du traitement');
    expect(controllerGuidance({}, 'en').missing[0]?.label).toBe('Processing name');
  });
});

/* ------------------------------------------------------------------------- */
/* SPEC §6.1 steps 5/8/9 + §6.2 — blocking rules                             */
/* ------------------------------------------------------------------------- */

describe('controllerGuidance — blocking rules (SPEC §6.1 steps 5, 8, 9 and §6.2)', () => {
  it('sensitive data without an art. 9.2 condition blocks validation', () => {
    const record: ControllerRecordData = {
      ...validControllerRecord(),
      dataCategories: [{ name: 'Données de santé fictives', sensitive: true }],
    };
    const warning = warningByCode(controllerGuidance(record), 'article_92_condition_missing');
    expect(warning?.blocking).toBe(true);
    expect(warning?.field).toBe('dataCategories.0.article92Condition');
    expect(warning?.article).toBe('9.1, 9.2');
    expect(canValidateController(record)).toBe(false);
  });

  it('sensitive data with an art. 9.2 condition passes', () => {
    const record: ControllerRecordData = {
      ...validControllerRecord(),
      dataCategories: [
        {
          name: 'Données de santé fictives',
          sensitive: true,
          article92Condition: 'Condition fictive de l’article 9.2.a',
        },
      ],
    };
    expect(
      warningByCode(controllerGuidance(record), 'article_92_condition_missing'),
    ).toBeUndefined();
    expect(canValidateController(record)).toBe(true);
  });

  it('SPEC §6.1/§6.2 — infringement data without basis warns but is not an Art. 30 validation blocker', () => {
    const record: ControllerRecordData = {
      ...validControllerRecord(),
      dataCategories: [{ name: 'Données d’infraction fictives', infraction: true }],
    };
    const warning = warningByCode(controllerGuidance(record), 'article_10_basis_missing');
    expect(warning?.blocking).toBe(false);
    expect(canValidateController(record)).toBe(true);
  });

  it('step 9: an « illimitée » duration blocks validation', () => {
    const record: ControllerRecordData = {
      ...validControllerRecord(),
      retentions: [{ category: 'Fictif', activeDuration: 'illimitée', startPoint: 'Début fictif' }],
    };
    const warning = warningByCode(controllerGuidance(record), 'unlimited_retention');
    expect(warning?.blocking).toBe(true);
    expect(warning?.article).toBe('5.1.e, 30.1.f');
    expect(canValidateController(record)).toBe(false);
  });

  it('step 9: the unlimited flag blocks validation even with a finite-looking duration', () => {
    const record: ControllerRecordData = {
      ...validControllerRecord(),
      retentions: [
        {
          category: 'Fictif',
          activeDuration: '3 ans',
          startPoint: 'Début fictif',
          unlimited: true,
        },
      ],
    };
    expect(warningByCode(controllerGuidance(record), 'unlimited_retention')?.blocking).toBe(true);
    expect(canValidateController(record)).toBe(false);
  });

  it('step 8: a transfer without guarantee blocks validation', () => {
    for (const guarantee of [undefined, 'none'] as const) {
      const record: ControllerRecordData = {
        ...validControllerRecord(),
        transfers: [{ country: 'Fictivia', recipient: 'Hébergeur fictif', guarantee }],
      };
      const warning = warningByCode(controllerGuidance(record), 'transfer_guarantee_missing');
      expect(warning?.blocking).toBe(true);
      expect(warning?.field).toBe('transfers.0.guarantee');
      expect(warning?.article).toBe('44–49');
      expect(canValidateController(record)).toBe(false);
    }
  });

  it('step 8: a transfer with a guarantee passes', () => {
    const record: ControllerRecordData = {
      ...validControllerRecord(),
      transfers: [{ country: 'Fictivia', recipient: 'Hébergeur fictif', guarantee: 'scc' }],
    };
    expect(warningByCode(controllerGuidance(record), 'transfer_guarantee_missing')).toBeUndefined();
    expect(canValidateController(record)).toBe(true);
  });
});

/* ------------------------------------------------------------------------- */
/* SPEC §6.2 — pedagogical warnings (non blocking)                           */
/* ------------------------------------------------------------------------- */

describe('controllerGuidance — pedagogical warnings, non blocking (SPEC §6.2)', () => {
  it('vague purposes: « gestion », « autres » or fewer than 4 words', () => {
    for (const text of ['gestion', 'Autres', 'Suivi client']) {
      const record: ControllerRecordData = {
        ...validControllerRecord(),
        purposes: [{ text, legalBasis: 'contract' }],
      };
      const warning = warningByCode(controllerGuidance(record), 'vague_purpose');
      expect(warning?.blocking).toBe(false);
      expect(canValidateController(record)).toBe(true);
    }
  });

  it('a determined purpose of at least 4 words raises no warning', () => {
    expect(
      warningByCode(controllerGuidance(validControllerRecord()), 'vague_purpose'),
    ).toBeUndefined();
  });

  it('legitimate interest without description warns; described interest passes', () => {
    const record: ControllerRecordData = {
      ...validControllerRecord(),
      purposes: [
        {
          text: 'Honorer les commandes passées sur la boutique',
          legalBasis: 'legitimate_interest',
        },
      ],
    };
    expect(warningByCode(controllerGuidance(record), 'legitimate_interest_missing')?.blocking).toBe(
      false,
    );
    const described: ControllerRecordData = {
      ...record,
      purposes: [
        {
          text: 'Honorer les commandes passées sur la boutique',
          legalBasis: 'legitimate_interest',
          legitimateInterest: 'Intérêt fictif documenté',
        },
      ],
    };
    expect(
      warningByCode(controllerGuidance(described), 'legitimate_interest_missing'),
    ).toBeUndefined();
  });

  it('legal obligation without the legal text warns; with text passes', () => {
    const record: ControllerRecordData = {
      ...validControllerRecord(),
      purposes: [
        {
          text: 'Conservation des factures fictives légalement requise',
          legalBasis: 'legal_obligation',
        },
      ],
    };
    expect(
      warningByCode(controllerGuidance(record), 'legal_obligation_text_missing')?.blocking,
    ).toBe(false);
    const withText: ControllerRecordData = {
      ...record,
      purposes: [
        {
          text: 'Conservation des factures fictives légalement requise',
          legalBasis: 'legal_obligation',
          legalText: 'Texte fictif imposant la obligation',
        },
      ],
    };
    expect(
      warningByCode(controllerGuidance(withText), 'legal_obligation_text_missing'),
    ).toBeUndefined();
  });

  it('consent as legal basis for employee data warns, non blocking', () => {
    const record: ControllerRecordData = {
      ...validControllerRecord(),
      purposes: [{ text: 'Gérer les comptes des salariés fictifs', legalBasis: 'consent' }],
      dataSubjectCategories: ['Salariés fictifs'],
    };
    expect(warningByCode(controllerGuidance(record), 'employee_consent')?.blocking).toBe(false);
    const clients: ControllerRecordData = { ...record, dataSubjectCategories: ['Clients fictifs'] };
    expect(warningByCode(controllerGuidance(clients), 'employee_consent')).toBeUndefined();
  });

  it('step 3: a purpose without legal basis raises no warning (conseillé, non obligatoire)', () => {
    const record: ControllerRecordData = {
      ...validControllerRecord(),
      purposes: [{ text: 'Honorer les commandes passées sur la boutique en ligne' }],
    };
    expect(controllerGuidance(record).warnings).toEqual([]);
    expect(canValidateController(record)).toBe(true);
  });

  it('a retention without start point warns, non blocking', () => {
    const record: ControllerRecordData = {
      ...validControllerRecord(),
      retentions: [{ category: 'Fictif', activeDuration: '3 ans' }],
    };
    expect(warningByCode(controllerGuidance(record), 'retention_start_missing')?.blocking).toBe(
      false,
    );
    expect(canValidateController(record)).toBe(true);
  });

  it('minors or vulnerable people raise the DPIA-screening reminder and the « aipd » term', () => {
    for (const flag of [{ minors: true }, { vulnerablePeople: true }] as const) {
      const record: ControllerRecordData = { ...validControllerRecord(), ...flag };
      const guidance = controllerGuidance(record);
      expect(warningByCode(guidance, 'vulnerable_people_dpia')?.blocking).toBe(false);
      expect(guidance.terms).toContain('aipd');
      expect(canValidateController(record)).toBe(true);
    }
  });

  it('always exposes the definition terms (SPEC §6.2: lien vers la définition)', () => {
    expect(controllerGuidance(validControllerRecord()).terms).toEqual(
      expect.arrayContaining([
        'finalite',
        'base_legale',
        'donnees_sensibles',
        'duree_conservation',
        'transfert',
      ]),
    );
  });
});

describe('canValidateController (SPEC §6.3: valider exige les champs obligatoires)', () => {
  it('rejects an empty record', () => {
    expect(canValidateController({})).toBe(false);
  });

  it('accepts a complete record that only has non-blocking warnings', () => {
    const record: ControllerRecordData = {
      ...validControllerRecord(),
      purposes: [{ text: 'gestion', legalBasis: 'contract' }],
    };
    expect(canValidateController(record)).toBe(true);
  });
});

/* ------------------------------------------------------------------------- */
/* SPEC §11 — DPIA indicator                                                 */
/* ------------------------------------------------------------------------- */

const ALL_WP248: DpiaCriterion[] = [
  'evaluation_scoring',
  'automated_decision',
  'systematic_monitoring',
  'sensitive_data',
  'large_scale',
  'data_matching',
  'vulnerable_people',
  'innovative_technology',
  'prevents_right_or_service',
];

describe('computeDpia — rule order (SPEC §11.1, rules applied in this order)', () => {
  it('1. CNIL mandatory list (délibération 2018-327) => required, before every other rule', () => {
    const result = computeDpia({
      mandatoryListType: true,
      article35_3: true,
      exemptionListType: true,
      criteria: ['large_scale', 'sensitive_data'],
    });
    expect(result.conclusion).toBe('required');
    expect(result.trace).toHaveLength(1);
    expect(result.trace[0]).toContain('2018-327');
  });

  it('2. art. 35.3 case => required, before the exemption list and the WP248 count', () => {
    const result = computeDpia({
      article35_3: true,
      exemptionListType: true,
      criteria: ['large_scale', 'sensitive_data'],
    });
    expect(result.conclusion).toBe('required');
    expect(result.trace[0]).toMatch(/mandatory list/i);
    expect(result.trace[1]).toMatch(/35\.3/);
    expect(result.trace).toHaveLength(2);
  });

  it('3. CNIL exemption list (délibération 2019-118) => not_required, before the WP248 count', () => {
    const result = computeDpia({
      exemptionListType: true,
      criteria: ['large_scale', 'sensitive_data'],
    });
    expect(result.conclusion).toBe('not_required');
    expect(result.trace.some((line) => line.includes('2019-118'))).toBe(true);
  });

  it('4. WP248: at least 2 criteria => required', () => {
    const result = computeDpia({ criteria: ['large_scale', 'sensitive_data'] });
    expect(result.conclusion).toBe('required');
    expect(result.trace.some((line) => line.includes('WP248'))).toBe(true);
  });

  it('4. WP248: all nine criteria => required', () => {
    expect(computeDpia({ criteria: ALL_WP248 }).conclusion).toBe('required');
  });

  it('4. WP248: exactly 1 criterion => to_assess (à apprécier, explication)', () => {
    const result = computeDpia({ criteria: ['large_scale'] });
    expect(result.conclusion).toBe('to_assess');
    expect(result.criteria).toEqual(['large_scale']);
  });

  it('4. WP248: 0 criterion => not_required_a_priori', () => {
    const result = computeDpia({});
    expect(result.conclusion).toBe('not_required_a_priori');
    expect(result.criteria).toEqual([]);
    expect(result.trace.at(-1)).toMatch(/no criterion/i);
  });

  it('counts distinct criteria only: a duplicated criterion is not two criteria', () => {
    const result = computeDpia({ criteria: ['large_scale', 'large_scale'] });
    expect(result.criteria).toEqual(['large_scale']);
    expect(result.conclusion).toBe('to_assess');
  });
});

describe('prefillDpiaCriteria and computeDpia record input (SPEC §11.2)', () => {
  it('pre-coches sensitive data => criterion 4 (sensitive_data)', () => {
    const record: ControllerRecordData = {
      ...validControllerRecord(),
      dataCategories: [{ name: 'Données de santé fictives', sensitive: true }],
    };
    expect(prefillDpiaCriteria(record)).toContain('sensitive_data');
  });

  it('characterization — infringement data is also pre-coché under criterion 4 (spec wording: « données sensibles ou à caractère hautement personnel »)', () => {
    const record: ControllerRecordData = {
      ...validControllerRecord(),
      dataCategories: [{ name: 'Données d’infraction fictives', infraction: true }],
    };
    expect(prefillDpiaCriteria(record)).toContain('sensitive_data');
  });

  it('pre-coches minors or vulnerable people => criterion 7 (vulnerable_people)', () => {
    expect(prefillDpiaCriteria({ ...validControllerRecord(), minors: true })).toContain(
      'vulnerable_people',
    );
    expect(prefillDpiaCriteria({ ...validControllerRecord(), vulnerablePeople: true })).toContain(
      'vulnerable_people',
    );
  });

  it('characterization — pre-coches volume bands 1000_10000 / gt10000 => criterion 5 (large_scale); the spec gives no threshold', () => {
    expect(prefillDpiaCriteria({ ...validControllerRecord(), volumeBand: '1000_10000' })).toContain(
      'large_scale',
    );
    expect(prefillDpiaCriteria({ ...validControllerRecord(), volumeBand: 'gt10000' })).toContain(
      'large_scale',
    );
    expect(
      prefillDpiaCriteria({ ...validControllerRecord(), volumeBand: '100_1000' }),
    ).not.toContain('large_scale');
    expect(prefillDpiaCriteria({ ...validControllerRecord(), volumeBand: 'lt100' })).not.toContain(
      'large_scale',
    );
  });

  it('characterization — pre-coches evaluation/scoring and systematic monitoring from purpose keywords', () => {
    const profiling: ControllerRecordData = {
      ...validControllerRecord(),
      purposes: [{ text: 'Profilage des clients fictifs', legalBasis: 'contract' }],
    };
    const monitoring: ControllerRecordData = {
      ...validControllerRecord(),
      purposes: [{ text: 'Surveillance systématique des accès fictifs', legalBasis: 'contract' }],
    };
    expect(prefillDpiaCriteria(profiling)).toContain('evaluation_scoring');
    expect(prefillDpiaCriteria(monitoring)).toContain('systematic_monitoring');
  });

  it('a record with no WP248-triggering answer pre-coches nothing', () => {
    expect(prefillDpiaCriteria(validControllerRecord())).toEqual([]);
  });

  it('computeDpia uses the record prefill when input.criteria is undefined', () => {
    const record: ControllerRecordData = {
      ...validControllerRecord(),
      dataCategories: [{ name: 'Données de santé fictives', sensitive: true }],
    };
    const result = computeDpia({}, record);
    expect(result.criteria).toEqual(['sensitive_data']);
    expect(result.conclusion).toBe('to_assess');
  });

  it('an explicit input.criteria (even empty) overrides the record prefill — the person confirms', () => {
    const record: ControllerRecordData = {
      ...validControllerRecord(),
      dataCategories: [{ name: 'Données de santé fictives', sensitive: true }],
    };
    expect(computeDpia({ criteria: [] }, record).conclusion).toBe('not_required_a_priori');
    const overridden = computeDpia({ criteria: ['vulnerable_people'] }, record);
    expect(overridden.criteria).toEqual(['vulnerable_people']);
    expect(overridden.conclusion).toBe('to_assess');
  });
});

/* ------------------------------------------------------------------------- */
/* SPEC §8.2 — ENISA severity method                                         */
/* ------------------------------------------------------------------------- */

describe('computeEnisa — formula, DPC/EI/CB (SPEC §8.2)', () => {
  it('returns null until both the DPC category and the EI level are set', () => {
    expect(computeEnisa({})).toBeNull();
    expect(computeEnisa({ dpcCategory: 'simple' })).toBeNull();
    expect(computeEnisa({ eiLevel: 'maximum' })).toBeNull();
  });

  it('DPC base scores: simple 1, behavioral 2, financial 3, sensitive 4 (annexe 1, tableau 1)', () => {
    const cases = [
      ['simple', 1],
      ['behavioral', 2],
      ['financial', 3],
      ['sensitive', 4],
    ] as const;
    for (const [category, base] of cases) {
      const evaluation = computeEnisa({ dpcCategory: category, eiLevel: 'maximum' });
      expect(evaluation?.dpc).toBe(base);
      expect(evaluation?.score).toBe(base); // EI = 1, CB = 0
    }
  });

  it('EI values: negligible 0.25, limited 0.5, significant 0.75, maximum 1 (§3.1.2)', () => {
    const cases = [
      ['negligible', 0.25],
      ['limited', 0.5],
      ['significant', 0.75],
      ['maximum', 1],
    ] as const;
    for (const [level, value] of cases) {
      const evaluation = computeEnisa({ dpcCategory: 'sensitive', eiLevel: level });
      expect(evaluation?.ei).toBe(value);
      expect(evaluation?.score).toBe(4 * value);
    }
  });

  it('formula SE = DPC × EI + CB, with the ENISA source (§2.2 and §3.2)', () => {
    const evaluation = computeEnisa({
      dpcCategory: 'behavioral',
      eiLevel: 'limited',
      cbConfidentiality: 0.25,
    });
    expect(evaluation?.formula).toBe('SE = DPC × EI + CB = 2 × 0.5 + 0.25 = 1.25');
    expect(evaluation?.score).toBe(1.25);
    expect(evaluation?.source).toBe(ENISA_SOURCE);
    expect(evaluation?.source).toContain('ENISA');
  });

  it('CB sums confidentiality + integrity + availability + malicious intent (+0.5)', () => {
    const evaluation = computeEnisa({
      dpcCategory: 'behavioral',
      eiLevel: 'maximum',
      cbConfidentiality: 0.5,
      cbIntegrity: 0.25,
      cbAvailability: 0.25,
      maliciousIntent: true,
    });
    expect(evaluation?.cb).toBe(1.5);
    expect(evaluation?.score).toBe(3.5);
    expect(evaluation?.level).toBe('high');
  });

  it('CB maximum is 2 (four elements at +0.5), as stated in SPEC §8.2', () => {
    const evaluation = computeEnisa({
      dpcCategory: 'simple',
      eiLevel: 'maximum',
      cbConfidentiality: 0.5,
      cbIntegrity: 0.5,
      cbAvailability: 0.5,
      maliciousIntent: true,
    });
    expect(evaluation?.cb).toBe(2);
    expect(evaluation?.score).toBe(3);
  });

  it('CB defaults to 0 and can only increase the score', () => {
    const withoutCb = computeEnisa({ dpcCategory: 'financial', eiLevel: 'limited' });
    expect(withoutCb?.cb).toBe(0);
    expect(withoutCb?.score).toBe(1.5);
    const withCb = computeEnisa({
      dpcCategory: 'financial',
      eiLevel: 'limited',
      cbAvailability: 0.5,
    });
    expect(withCb?.score).toBe(2);
    expect(withCb?.score).toBeGreaterThan(withoutCb?.score ?? 0);
  });

  it('multiple DPC categories: the highest base score is retained (SPEC §8.2)', () => {
    const evaluation = computeEnisa({
      dpcCategories: ['simple', 'behavioral', 'sensitive'],
      eiLevel: 'maximum',
    });
    expect(evaluation?.dpc).toBe(4);
    expect(evaluation?.score).toBe(4);
    const lower = computeEnisa({ dpcCategories: ['simple', 'behavioral'], eiLevel: 'maximum' });
    expect(lower?.dpc).toBe(2);
  });

  it('multiple EI levels: the highest applicable level is retained (SPEC §8.2)', () => {
    const evaluation = computeEnisa({
      dpcCategory: 'simple',
      eiLevels: ['negligible', 'limited', 'maximum'],
    });
    expect(evaluation?.ei).toBe(1);
    const limited = computeEnisa({ dpcCategory: 'simple', eiLevels: ['negligible', 'limited'] });
    expect(limited?.ei).toBe(0.5);
    expect(limited?.score).toBe(0.5);
  });

  it('an empty dpcCategories array falls back to the single dpcCategory', () => {
    const evaluation = computeEnisa({
      dpcCategories: [],
      dpcCategory: 'financial',
      eiLevel: 'maximum',
    });
    expect(evaluation?.dpc).toBe(3);
  });
});

describe('severity levels — boundaries (SPEC §8.2, §3.2 table)', () => {
  it('severityForScore: SE < 2 low, 2 ≤ SE < 3 medium, 3 ≤ SE < 4 high, SE ≥ 4 very_high', () => {
    expect(severityForScore(0)).toBe('low');
    expect(severityForScore(1.999)).toBe('low');
    expect(severityForScore(2)).toBe('medium');
    expect(severityForScore(2.999)).toBe('medium');
    expect(severityForScore(3)).toBe('high');
    expect(severityForScore(3.999)).toBe('high');
    expect(severityForScore(4)).toBe('very_high');
    expect(severityForScore(6)).toBe('very_high');
  });

  it('exact boundary scores through the formula land on the upper level', () => {
    expect(computeEnisa({ dpcCategory: 'simple', eiLevel: 'maximum' })?.level).toBe('low'); // 1
    expect(computeEnisa({ dpcCategory: 'behavioral', eiLevel: 'maximum' })?.level).toBe('medium'); // 2
    expect(computeEnisa({ dpcCategory: 'financial', eiLevel: 'maximum' })?.level).toBe('high'); // 3
    expect(computeEnisa({ dpcCategory: 'sensitive', eiLevel: 'maximum' })?.level).toBe('very_high'); // 4
    expect(computeEnisa({ dpcCategory: 'sensitive', eiLevel: 'significant' })?.level).toBe('high'); // 3.0
    expect(
      computeEnisa({ dpcCategory: 'behavioral', eiLevel: 'significant', cbIntegrity: 0.5 })?.level,
    ).toBe('medium'); // 2.0
  });
});

describe('computeEnisa — flags (SPEC §8.2, §3.3: displayed without modifying the score)', () => {
  const base: BreachData = { dpcCategory: 'simple', eiLevel: 'maximum' };

  it('over_100_people only above 100 people, and never changes the score', () => {
    const at100 = computeEnisa({ ...base, affectedPeopleCount: 100 });
    const at101 = computeEnisa({ ...base, affectedPeopleCount: 101 });
    expect(at100?.flags).toEqual([]);
    expect(at101?.flags).toEqual(['over_100_people']);
    expect(at101?.score).toBe(at100?.score);
  });

  it('unintelligible_data via the flag or the art. 34.3.a exception', () => {
    expect(computeEnisa({ ...base, unintelligibleData: true })?.flags).toContain(
      'unintelligible_data',
    );
    expect(computeEnisa({ ...base, communicationExceptions: ['unintelligible'] })?.flags).toContain(
      'unintelligible_data',
    );
    expect(computeEnisa(base)?.flags).toEqual([]);
  });

  it('both flags can combine, in a stable order', () => {
    const evaluation = computeEnisa({
      ...base,
      affectedPeopleCount: 5000,
      unintelligibleData: true,
    });
    expect(evaluation?.flags).toEqual(['over_100_people', 'unintelligible_data']);
  });
});

describe('computeEnisa — adjustments and overrides (SPEC §8.2)', () => {
  it('characterization — computeEnisa applies a dpcScore adjustment; the written-justification gate lives in breachGuidance (breaches.ts), not in this pure function', () => {
    const evaluation = computeEnisa({ dpcCategory: 'simple', dpcScore: 3, eiLevel: 'maximum' });
    expect(evaluation?.dpc).toBe(3);
    expect(evaluation?.score).toBe(3);
    expect(evaluation?.level).toBe('high');
  });

  it('a severity override WITHOUT justification is not applied (SPEC §8.2: correction « avec une justification »)', () => {
    const evaluation = computeEnisa({
      dpcCategory: 'sensitive',
      eiLevel: 'maximum',
      severityOverride: 'low',
    });
    expect(evaluation?.score).toBe(4);
    expect(evaluation?.level).toBe('very_high');
  });

  it('a severity override WITH a written justification is applied', () => {
    const evaluation = computeEnisa({
      dpcCategory: 'sensitive',
      eiLevel: 'maximum',
      severityOverride: 'low',
      severityJustification: 'Justification fictive documentée',
    });
    expect(evaluation?.score).toBe(4);
    expect(evaluation?.level).toBe('low');
  });
});

describe('suggestedDecisions — ASTRÉE MS suggestion thresholds (SPEC §8.2 step 4)', () => {
  it('no evaluation => no suggestion', () => {
    const suggestions = suggestedDecisions(null);
    expect(suggestions.notifyCnil).toBe(false);
    expect(suggestions.communicateToPeople).toBe(false);
  });

  it('notify the CNIL is suggested from Medium (SE ≥ 2), not below', () => {
    const low = computeEnisa({ dpcCategory: 'simple', eiLevel: 'maximum' }); // SE = 1
    expect(suggestedDecisions(low).notifyCnil).toBe(false);
    const medium = computeEnisa({ dpcCategory: 'behavioral', eiLevel: 'maximum' }); // SE = 2
    expect(suggestedDecisions(medium).notifyCnil).toBe(true);
    expect(suggestedDecisions(medium).communicateToPeople).toBe(false);
  });

  it('communicate to people is suggested from High (SE ≥ 3)', () => {
    const high = computeEnisa({ dpcCategory: 'financial', eiLevel: 'maximum' }); // SE = 3
    expect(suggestedDecisions(high).notifyCnil).toBe(true);
    expect(suggestedDecisions(high).communicateToPeople).toBe(true);
    const veryHigh = computeEnisa({ dpcCategory: 'sensitive', eiLevel: 'maximum' }); // SE = 4
    expect(suggestedDecisions(veryHigh).communicateToPeople).toBe(true);
  });

  it('the basis states the thresholds are an ASTRÉE MS choice, not ENISA (SPEC §8.2: « l’outil le dit »)', () => {
    expect(suggestedDecisions(null).basis).toMatch(/ASTRÉE MS/);
    expect(suggestedDecisions(null).basis).toMatch(/not ENISA/);
  });
});

/* ------------------------------------------------------------------------- */
/* SPEC §8.2 — 72 h real-hours deadline across Europe/Paris DST              */
/* ------------------------------------------------------------------------- */

describe('addRealHours / hoursBetween — 72 real hours, robust to DST (SPEC §8.2)', () => {
  it('spring-forward vector: 2028-03-25T12:00:00+01:00 + 72 h = 2028-03-28T11:00:00Z', () => {
    const awareness = '2028-03-25T12:00:00+01:00';
    const deadline = addRealHours(awareness, 72);
    expect(deadline).toBe('2028-03-28T11:00:00.000Z');
    expect(hoursBetween(awareness, deadline)).toBe(72);
    // The 2028 spring-forward (2028-03-26T01:00:00Z, 02:00 → 03:00 in Paris) falls inside the window…
    const transition = Date.parse('2028-03-26T01:00:00Z');
    expect(transition).toBeGreaterThan(Date.parse(awareness));
    expect(transition).toBeLessThan(Date.parse(deadline));
    // …so the Paris wall clock moves from 12:00 to 13:00: elapsed hours, not calendar days.
    expect(parisWallClock(awareness)).toBe('2028-03-25 12:00');
    expect(parisWallClock(deadline)).toBe('2028-03-28 13:00');
  });

  it('fall-back vector: 2028-10-28T12:00:00+02:00 + 72 h = 2028-10-31T10:00:00Z', () => {
    const awareness = '2028-10-28T12:00:00+02:00';
    const deadline = addRealHours(awareness, 72);
    expect(deadline).toBe('2028-10-31T10:00:00.000Z');
    expect(hoursBetween(awareness, deadline)).toBe(72);
    // The 2028 fall-back (2028-10-29T01:00:00Z, 03:00 → 02:00 in Paris) falls inside the window…
    const transition = Date.parse('2028-10-29T01:00:00Z');
    expect(transition).toBeGreaterThan(Date.parse(awareness));
    expect(transition).toBeLessThan(Date.parse(deadline));
    // …so the Paris wall clock moves from 12:00 to 11:00: elapsed hours, not calendar days.
    expect(parisWallClock(awareness)).toBe('2028-10-28 12:00');
    expect(parisWallClock(deadline)).toBe('2028-10-31 11:00');
  });

  it('control vector outside DST keeps the same Paris wall clock', () => {
    const awareness = '2028-01-15T12:00:00+01:00';
    const deadline = addRealHours(awareness, 72);
    expect(deadline).toBe('2028-01-18T11:00:00.000Z');
    expect(hoursBetween(awareness, deadline)).toBe(72);
    expect(parisWallClock(deadline)).toBe('2028-01-18 12:00');
  });

  it('normalizes offsets to UTC instants', () => {
    expect(addRealHours('2028-03-25T12:00:00+01:00', 0)).toBe('2028-03-25T11:00:00.000Z');
  });

  it('rejects invalid datetimes', () => {
    expect(() => addRealHours('not-a-date', 72)).toThrow(/invalid_datetime/);
  });
});

/* ------------------------------------------------------------------------- */
/* SPEC §20 — retention                                                       */
/* ------------------------------------------------------------------------- */

describe('retentionDeadline (SPEC §20: 5 years after closure by default)', () => {
  it('adds the given number of years to the closure date', () => {
    expect(retentionDeadline('2026-04-15', 5)).toBe('2031-04-15T00:00:00.000Z');
    expect(retentionDeadline('2026-04-15', 1)).toBe('2027-04-15T00:00:00.000Z');
    expect(retentionDeadline('2026-04-15T10:30:00.000Z', 5)).toBe('2031-04-15T10:30:00.000Z');
  });

  it('characterization — a leap-day closure rolls to March 1 on non-leap anniversaries (spec silent; reported)', () => {
    expect(retentionDeadline('2028-02-29', 1)).toBe('2029-03-01T00:00:00.000Z');
    expect(retentionDeadline('2028-02-29', 4)).toBe('2032-02-29T00:00:00.000Z'); // 2032 is leap
  });

  it('rejects invalid datetimes', () => {
    expect(() => retentionDeadline('not-a-date', 5)).toThrow(/invalid_datetime/);
  });
});

/* ------------------------------------------------------------------------- */
/* SPEC §12 — obligations, DPO (art. 37.1)                                   */
/* ------------------------------------------------------------------------- */

describe('computeObligations — DPO (SPEC §12 + DECISIONS.md "DPO rule inputs")', () => {
  it('art. 37.1.a: a public body => applicable, with the alert when no DPO is recorded', () => {
    const result = computeObligations(org({ publicBody: true }), [], [], [], []);
    const dpo = obligation(result, 'dpo');
    expect(dpo?.status).toBe('applicable');
    expect(dpo?.alerts).toContain('DPO obligatoire, aucun DPO renseigné');
  });

  it('art. 37.1.b: core activity with confirmed WP248 large_scale + systematic_monitoring => applicable', () => {
    const result = computeObligations(
      org(),
      [coreActivityRecord('rec-1')],
      [],
      [],
      [
        {
          recordId: 'rec-1',
          conclusion: 'required',
          confirmed: true,
          criteria: ['large_scale', 'systematic_monitoring'],
        },
      ],
    );
    expect(obligation(result, 'dpo')?.status).toBe('applicable');
  });

  it('art. 37.1.b requires BOTH criteria: systematic_monitoring alone is not enough', () => {
    const result = computeObligations(
      org(),
      [coreActivityRecord('rec-1')],
      [],
      [],
      [
        {
          recordId: 'rec-1',
          conclusion: 'to_assess',
          confirmed: true,
          criteria: ['systematic_monitoring'],
        },
      ],
    );
    expect(obligation(result, 'dpo')?.status).toBe('not_applicable');
  });

  it('characterization — criteria split across two core records do not combine (same-record reading of « activités de base = suivi … à grande échelle »)', () => {
    const result = computeObligations(
      org(),
      [coreActivityRecord('rec-a'), coreActivityRecord('rec-b')],
      [],
      [],
      [
        { recordId: 'rec-a', conclusion: 'to_assess', confirmed: true, criteria: ['large_scale'] },
        {
          recordId: 'rec-b',
          conclusion: 'to_assess',
          confirmed: true,
          criteria: ['systematic_monitoring'],
        },
      ],
    );
    expect(obligation(result, 'dpo')?.status).toBe('not_applicable');
  });

  it('confirmed criteria on a record that is not a core activity do not trigger art. 37.1.b', () => {
    const record = { id: 'rec-1', ...validControllerRecord() };
    const result = computeObligations(
      org(),
      [record],
      [],
      [],
      [
        {
          recordId: 'rec-1',
          conclusion: 'required',
          confirmed: true,
          criteria: ['large_scale', 'systematic_monitoring'],
        },
      ],
    );
    expect(obligation(result, 'dpo')?.status).toBe('not_applicable');
  });

  it('art. 37.1.c: core activity + confirmed large_scale + sensitive data => applicable', () => {
    const record = coreActivityRecord('rec-1', {
      dataCategories: [
        {
          name: 'Données de santé fictives',
          sensitive: true,
          article92Condition: 'Condition fictive 9.2.a',
        },
      ],
    });
    const result = computeObligations(
      org(),
      [record],
      [],
      [],
      [{ recordId: 'rec-1', conclusion: 'required', confirmed: true, criteria: ['large_scale'] }],
    );
    expect(obligation(result, 'dpo')?.status).toBe('applicable');
  });

  it('art. 37.1.c also covers infringement data (art. 10)', () => {
    const record = coreActivityRecord('rec-1', {
      dataCategories: [
        {
          name: 'Données d’infraction fictives',
          infraction: true,
          infractionBasis: 'Texte fictif',
        },
      ],
    });
    const result = computeObligations(
      org(),
      [record],
      [],
      [],
      [{ recordId: 'rec-1', conclusion: 'required', confirmed: true, criteria: ['large_scale'] }],
    );
    expect(obligation(result, 'dpo')?.status).toBe('applicable');
  });

  it('an unconfirmed screening never triggers the obligation (DECISIONS.md: no invented legal conclusion)', () => {
    const result = computeObligations(
      org(),
      [coreActivityRecord('rec-1')],
      [],
      [],
      [
        {
          recordId: 'rec-1',
          conclusion: 'required',
          confirmed: false,
          criteria: ['large_scale', 'systematic_monitoring'],
        },
      ],
    );
    const dpo = obligation(result, 'dpo');
    expect(dpo?.status).toBe('to_verify');
    expect(dpo?.alerts).toContain('Criblage WP248 confirmé manquant pour une activité de base');
  });

  it('a core activity without any confirmed screening => to_verify, not a legal conclusion', () => {
    const result = computeObligations(org(), [coreActivityRecord('rec-1')], [], [], []);
    const dpo = obligation(result, 'dpo');
    expect(dpo?.status).toBe('to_verify');
    expect(dpo?.alerts).toContain('Criblage WP248 confirmé manquant pour une activité de base');
  });

  it('no core activity => not_applicable, with no screening alert', () => {
    const record = { id: 'rec-1', ...validControllerRecord() };
    const result = computeObligations(org(), [record], [], [], []);
    const dpo = obligation(result, 'dpo');
    expect(dpo?.status).toBe('not_applicable');
    expect(dpo?.alerts).toEqual([]);
  });

  it('a confirmed screening with unrelated criteria => not_applicable (nothing is missing)', () => {
    const result = computeObligations(
      org(),
      [coreActivityRecord('rec-1')],
      [],
      [],
      [
        {
          recordId: 'rec-1',
          conclusion: 'to_assess',
          confirmed: true,
          criteria: ['vulnerable_people'],
        },
      ],
    );
    const dpo = obligation(result, 'dpo');
    expect(dpo?.status).toBe('not_applicable');
    expect(dpo?.alerts).toEqual([]);
  });

  it('alerts: designated DPO not declared to the CNIL (art. 37.7) and unpublished coordinates (SPEC §12)', () => {
    const result = computeObligations(
      org({ publicBody: true, dpo: { designated: true, coordinatesPublished: false } }),
      [],
      [],
      [],
      [],
    );
    const dpo = obligation(result, 'dpo');
    expect(dpo?.status).toBe('applicable');
    expect(dpo?.alerts).toContain('DPO désigné, non déclaré à la CNIL');
    expect(dpo?.alerts).toContain('Coordonnées du DPO non publiées');
    expect(dpo?.alerts).not.toContain('DPO obligatoire, aucun DPO renseigné');
  });

  it('alerts are bilingual (SPEC §21)', () => {
    const result = computeObligations(org({ publicBody: true }), [], [], [], [], 'en');
    expect(obligation(result, 'dpo')?.alerts).toContain('Mandatory DPO, no DPO recorded');
  });

  it('SPEC §12: the art. 26 joint-controller agreement obligation is emitted when joint controllers are declared', () => {
    // SPEC §12 row: « Accord de responsables conjoints (art. 26) — Responsables conjoints
    // déclarés — Accord absent ». computeObligations cannot read the party agreement
    // reference, so the obligation is « to_verify » with an alert rather than « applicable ».
    const withJoint = computeObligations(
      org(),
      [{ id: 'rec-1', ...validControllerRecord(), jointControllerIds: ['party-fictive-1'] }],
      [],
      [],
      [],
    );
    const joint = obligation(withJoint, 'joint_controllers');
    expect(joint?.article).toBe('26');
    expect(joint?.status).toBe('to_verify');
    expect(joint?.alerts.length).toBeGreaterThan(0);
    const without = computeObligations(
      org(),
      [{ id: 'rec-1', ...validControllerRecord() }],
      [],
      [],
      [],
    );
    expect(obligation(without, 'joint_controllers')?.status).toBe('not_applicable');
  });
});
