import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { listDefinitions } from '../../src/server/core/content';

describe('guidance terms', () => {
  it('only names terms that exist in the glossary', () => {
    const known = new Set(listDefinitions('fr').map((item) => item.id));
    const directory = 'src/server/modules/gdpr/';
    const used = readdirSync(directory).flatMap((file) => {
      const source = readFileSync(`${directory}${file}`, 'utf8');
      const groups = [
        ...source.matchAll(/guidance\.terms(?:\.push\(| = \[)([^)\]]*)/g),
        ...source.matchAll(/for \(const term of \[([^\]]*)\]/g),
      ];
      return groups.flatMap((group) => [...(group[1] ?? '').matchAll(/'([a-z_]+)'/g)].map((match) => match[1] as string));
    });
    expect(used.length).toBeGreaterThan(5);
    expect(used.filter((term) => !known.has(term))).toEqual([]);
  });
});
