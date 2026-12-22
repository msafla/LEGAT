import { describe, expect, it } from 'vitest';
import { fr } from '../../src/web/lib/i18n/fr';
import { en } from '../../src/web/lib/i18n/en';
import { fromDateTimeLocalValue, toDateTimeLocalValue } from '../../src/web/lib/format';
import { dpiaTraceLine } from '../../src/shared/dpia-trace';
import { computeDpia } from '../../src/server/modules/gdpr/rules';

describe('local date and time entry', () => {
  it.each([
    ['2028-04-14T10:30', '2028-04-14T08:30:00.000Z'],
    ['2028-01-14T10:30', '2028-01-14T09:30:00.000Z'],
    // Around both clock changes of 2028.
    ['2028-03-26T01:59', '2028-03-26T00:59:00.000Z'],
    ['2028-03-26T03:00', '2028-03-26T01:00:00.000Z'],
    ['2028-10-29T03:30', '2028-10-29T02:30:00.000Z'],
  ])('reads %s in Paris as %s and back', (local, utc) => {
    expect(fromDateTimeLocalValue(local, 'Europe/Paris')).toBe(utc);
    expect(toDateTimeLocalValue(utc, 'Europe/Paris')).toBe(local);
  });

  it('follows the organisation timezone', () => {
    expect(fromDateTimeLocalValue('2028-04-14T10:30', 'America/Cayenne')).toBe('2028-04-14T13:30:00.000Z');
  });

  it('ignores the incomplete years browsers emit while typing', () => {
    expect(fromDateTimeLocalValue('0020-04-14T10:30', 'Europe/Paris')).toBeUndefined();
    expect(fromDateTimeLocalValue('', 'Europe/Paris')).toBeUndefined();
  });
});

describe('interface texts', () => {
  it('has the same keys in both languages and no internal reference', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(fr).sort());
    expect([...Object.values(fr), ...Object.values(en)].filter((text) => text.includes('SPEC'))).toEqual([]);
  });

  it('translates every DPIA trace line', () => {
    const inputs = [{ mandatoryListType: true }, { article35_3: true }, { exemptionListType: true }, { criteria: ['large_scale'] }, { criteria: ['large_scale', 'minors'] }, {}];
    for (const input of inputs) {
      for (const line of computeDpia(input as never).trace) expect(dpiaTraceLine(line, 'fr')).not.toBe(line);
    }
  });
});
