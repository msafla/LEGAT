const SECRET_KEYS = new Set([
  'secret',
  'keyhash',
  'authorization',
  'apikey',
  'token',
  'accesstoken',
  'refreshtoken',
  'password',
  'clientsecret',
  'privatekey',
  'cookie',
  'setcookie',
]);

function normalizedKey(key: string): string {
  return key.replace(/[-_]/g, '').toLowerCase();
}

/** Remove control characters and redact credentials even inside error text/logs. */
export function sanitizeText(value: string): string {
  const filtered = Array.from(value, (character) => {
    const code = character.codePointAt(0) ?? 0;
    const forbidden = code <= 0x08 || code === 0x0b || code === 0x0c ||
      (code >= 0x0e && code <= 0x1f) || code === 0x7f;
    return forbidden ? '' : character;
  }).join('');
  return filtered
    .replace(/astree_k1_[A-Za-z0-9_-]+/gi, 'astree_k1_[redacted]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+/gi, 'Bearer [redacted]')
    .slice(0, 100_000);
}

export function sanitizeValue(value: unknown, depth = 0): { value: unknown; changed: string[] } {
  const changed: string[] = [];
  if (depth > 12) return { value: null, changed: ['depth'] };
  if (typeof value === 'string') return { value: sanitizeText(value), changed: [] };
  if (Array.isArray(value)) {
    const items = value.map((item) => sanitizeValue(item, depth + 1));
    return { value: items.map((item) => item.value), changed: items.flatMap((item) => item.changed) };
  }
  if (value && typeof value === 'object') {
    const output: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      if (SECRET_KEYS.has(normalizedKey(key))) {
        changed.push(key);
        continue;
      }
      const sanitized = sanitizeValue(item, depth + 1);
      output[key] = sanitized.value;
      changed.push(...sanitized.changed.map((path) => `${key}.${path}`));
    }
    return { value: output, changed };
  }
  return { value, changed };
}
