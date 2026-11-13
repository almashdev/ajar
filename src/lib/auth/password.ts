import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

// Passwords: scrypt with a per-password salt, stored as scrypt$N$salt$hash. Only the server sees a password.
const N = 16384, KEYLEN = 32;
const derive = (password: string, salt: Buffer, n: number): Promise<Buffer> =>
  new Promise((res, rej) => scrypt(password.normalize('NFKC'), salt, KEYLEN, { N: n, r: 8, p: 1 }, (e, k) => (e ? rej(e) : res(k))));

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `scrypt$${N}$${salt.toString('base64url')}$${(await derive(password, salt, N)).toString('base64url')}`;
}
export async function verifyPassword(password: string, stored: string | null | undefined): Promise<boolean> {
  const [alg, n, salt, hash] = (stored ?? '').split('$');
  if (alg !== 'scrypt' || !n || !salt || !hash) { await derive(password, Buffer.alloc(16), N); return false; }   // same work either way
  const want = Buffer.from(hash, 'base64url');
  const got = await derive(password, Buffer.from(salt, 'base64url'), Number(n));
  return want.length === got.length && timingSafeEqual(want, got);
}
/** Plain-word problems with a new password; empty when it will do. */
export function passwordProblem(p: string): string | null {
  if (p.length < 10) return 'Use at least 10 characters for the password.';
  if (p.length > 200) return 'Use a shorter password.';
  if (/^(.)\1+$/.test(p) || /^(password|1234567890|qwertyuiop)/i.test(p)) return 'Choose a password that is harder to guess.';
  return null;
}
