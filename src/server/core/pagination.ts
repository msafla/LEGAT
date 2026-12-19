import { AppError } from '../http/errors';

export function encodeCursor(offset: number): string {
  return Buffer.from(JSON.stringify({ offset }), 'utf8').toString('base64url');
}

export function decodeCursor(cursor: string | undefined): number {
  if (!cursor) return 0;
  try {
    const value = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as { offset?: unknown };
    if (typeof value.offset !== 'number' || !Number.isInteger(value.offset) || value.offset < 0) {
      throw new Error('invalid');
    }
    return value.offset;
  } catch {
    throw new AppError(422, 'invalid_cursor', 'Invalid pagination cursor');
  }
}

export function pageSlice<T>(rows: T[], limit: number, offset: number): { items: T[]; nextCursor: string | null } {
  const items = rows.slice(0, limit);
  const nextCursor = rows.length > limit ? encodeCursor(offset + limit) : null;
  return { items, nextCursor };
}
