import type BetterSqlite3 from 'better-sqlite3';

/** Case- and accent-insensitive form used on both sides of a text search. */
export function foldText(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function valueContains(value: unknown, needle: string): boolean {
  if (typeof value === 'string') return foldText(value).includes(needle);
  if (typeof value === 'number') return String(value).includes(needle);
  if (Array.isArray(value)) return value.some((item) => valueContains(item, needle));
  if (value && typeof value === 'object') return Object.values(value).some((item) => valueContains(item, needle));
  return false;
}

/**
 * SQL text search helpers. Unlike `LIKE` on a JSON column they never match
 * property names, and `%` or `_` typed by a person are ordinary characters.
 */
export function registerSearchFunctions(db: BetterSqlite3.Database): void {
  db.function('text_has', { deterministic: true }, (value: unknown, search: unknown) =>
    foldText(String(value ?? '')).includes(foldText(String(search ?? ''))) ? 1 : 0,
  );
  db.function('json_has_text', { deterministic: true }, (json: unknown, search: unknown) =>
    valueContains(JSON.parse(String(json ?? 'null')), foldText(String(search ?? ''))) ? 1 : 0,
  );
}
