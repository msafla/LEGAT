import { createHash, randomBytes } from 'node:crypto';
import type { Clock } from '../clock';

/** UUIDv7: Unix milliseconds, version 7 and RFC 4122 variant. */
export function uuidv7(nowMs: number, random: Buffer = randomBytes(10)): string {
  const time = BigInt(nowMs) & ((1n << 48n) - 1n);
  const bytes = Buffer.alloc(16);
  bytes.writeUIntBE(Number((time >> 16n) & 0xffffffffn), 0, 4);
  bytes.writeUIntBE(Number(time & 0xffffn), 4, 2);
  random.copy(bytes, 6, 0, 10);
  bytes.writeUInt8((bytes.readUInt8(6) & 0x0f) | 0x70, 6);
  bytes.writeUInt8((bytes.readUInt8(8) & 0x3f) | 0x80, 8);
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function newId(clock?: Clock): string {
  const now = clock ? Date.parse(clock.nowUtc()) : Date.now();
  return uuidv7(Number.isFinite(now) ? now : Date.now());
}

export function demoUuid(key: string): string {
  const digest = createHash('sha256').update(`astree-demo:${key}`).digest();
  return uuidv7(Date.parse('2028-04-15T10:00:00Z'), digest.subarray(0, 10));
}
