import { describe, expect, it } from 'vitest';
import { sanitizeText, sanitizeValue } from '../../src/mcp/sanitize';

describe('MCP secret redaction', () => {
  it('redacts mixed-case credential keys and credentials embedded in errors', () => {
    const result = sanitizeValue({
      Authorization: 'Bearer fictive-token',
      API_KEY: 'astree_k1_fictiveSecret',
      Key_Hash: 'abc123',
      nested: { clientSecret: 'fictive' },
      message: 'failed Authorization: Bearer abc.def and astree_k1_leakedValue',
      safe: 'organisation',
    });
    expect(result.value).toEqual({
      nested: {},
      message: 'failed Authorization: Bearer [redacted] and astree_k1_[redacted]',
      safe: 'organisation',
    });
    expect(result.changed.sort()).toEqual(['API_KEY', 'Authorization', 'Key_Hash', 'nested.clientSecret'].sort());
  });

  it('keeps control-character filtering', () => {
    expect(sanitizeText('a\u0000b\u0007c')).toBe('abc');
  });
});
