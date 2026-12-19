import { describe, expect, it } from 'vitest';
import { aipdContent, enisaContent, fieldHelp, listDefinitions, validateContentFiles } from '../../src/server/core/content';
import { DpiaCriterionSchema } from '../../src/shared/gdpr';
import { computeEnisa } from '../../src/server/modules/gdpr/rules';

describe('versioned legal content', () => {
  it('validates schemas, offline citations and FR/EN parity', () => {
    const result = validateContentFiles();
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
    expect(result.definitionCount).toBeGreaterThanOrEqual(12);
    const fr = listDefinitions('fr');
    const en = listDefinitions('en');
    expect(fr.map((item) => item.id).sort()).toEqual(en.map((item) => item.id).sort());
    for (const item of [...fr, ...en]) {
      expect(item.source).toMatch(/^https:\/\//);
      expect(item.simpleExplanation).toBeTruthy();
      expect(item.example).toBeTruthy();
      expect(item.counterexample).toBeTruthy();
      expect(item.verificationStatus).toBe('pending_human_review');
    }
  });

  it('provides four-layer help in both languages for core fields', () => {
    for (const field of ['name', 'purposes', 'dataCategories', 'retentions']) {
      for (const language of ['fr', 'en'] as const) {
        const help = fieldHelp(field, language);
        expect(help.question).toBeTruthy();
        expect(help.term).toBeTruthy();
        expect(help.article).toBeTruthy();
        expect(help.explanation).toBeTruthy();
        expect(help.example).toBeTruthy();
        expect(help.counterexample).toBeTruthy();
      }
    }
  });

  it('keeps ENISA and WP248 identifiers aligned with the rule engine', () => {
    const enisa = enisaContent();
    expect(enisa.formula).toBe('SE = DPC × EI + CB');
    const evaluation = computeEnisa({
      dpcCategory: 'financial',
      eiLevel: 'significant',
      cbConfidentiality: 0.5,
      maliciousIntent: true,
      affectedPeopleCount: 101,
    });
    expect(evaluation?.score).toBe(3.25);
    expect(evaluation?.level).toBe('high');
    expect(evaluation?.flags).toContain('over_100_people');
    const aipd = aipdContent();
    expect(aipd.criteria.map((item) => item.id).sort()).toEqual([...DpiaCriterionSchema.options].sort());
  });
});
