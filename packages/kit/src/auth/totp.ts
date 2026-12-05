import { createHmac, randomBytes, createHash, timingSafeEqual } from 'node:crypto';

// RFC 6238 time-based one-time codes (SHA-1, 30 seconds, 6 digits), the kind every authenticator app reads. The hub
// uses this for the staff second factor; a business uses it for its local break-glass owner account (spec 6.5).
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function newSecret(): string {
  const b = randomBytes(20); let bits = ''; let out = '';
  for (const x of b) bits += x.toString(2).padStart(8, '0');
  for (let i = 0; i + 5 <= bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5), 2)];
  return out;
}
function decode(s: string): Buffer {
  let bits = '';
  for (const c of s.replace(/=+$/, '').toUpperCase()) { const v = B32.indexOf(c); if (v < 0) continue; bits += v.toString(2).padStart(5, '0'); }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}
export function codeAt(secret: string, t = Date.now()): string {
  const c = Buffer.alloc(8); c.writeBigUInt64BE(BigInt(Math.floor(t / 30_000)));
  const h = createHmac('sha1', decode(secret)).update(c).digest();
  const o = h[h.length - 1]! & 0xf;
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000)).padStart(6, '0');
}
/** True when the code matches now or one step either side (clock drift). Constant-time per candidate. */
export function checkCode(secret: string, code: string, t = Date.now()): boolean {
  const c = code.replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) return false;
  let ok = false;
  for (const k of [-1, 0, 1]) { const w = Buffer.from(codeAt(secret, t + k * 30_000)); if (timingSafeEqual(w, Buffer.from(c))) ok = true; }
  return ok;
}
/** The step a code was accepted at, so the same code cannot be used twice (store the last accepted step per person). */
export function acceptedStep(secret: string, code: string, t = Date.now()): number | null {
  const c = code.replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) return null;
  for (const k of [-1, 0, 1]) if (codeAt(secret, t + k * 30_000) === c) return Math.floor((t + k * 30_000) / 30_000);
  return null;
}
export const otpauthUri = (secret: string, account: string, issuer: string) =>
  `otpauth://totp/${encodeURIComponent(`${issuer}:${account}`)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;

/** Recovery codes: 10 single-use codes like `k7m2-x9pq-4dh8`. Store only the hashes; show the codes once. */
export function newRecoveryCodes(n = 10): { codes: string[]; hashes: string[] } {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  const codes = Array.from({ length: n }, () => Array.from({ length: 3 }, () => Array.from(randomBytes(4), (b) => alphabet[b % alphabet.length]).join('')).join('-'));
  return { codes, hashes: codes.map(hashRecoveryCode) };
}
export const hashRecoveryCode = (code: string): string => createHash('sha256').update(code.toLowerCase().replace(/[^a-z0-9]/g, '')).digest('hex');
/** Index of the stored hash a typed code matches (so the caller can delete it: single use), or -1. */
export function matchRecoveryCode(code: string, hashes: readonly string[]): number {
  const h = Buffer.from(hashRecoveryCode(code));
  let hit = -1;
  hashes.forEach((x, i) => { const b = Buffer.from(x); if (b.length === h.length && timingSafeEqual(b, h)) hit = i; });
  return hit;
}
