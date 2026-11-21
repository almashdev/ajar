// How the site reads who someone is (security audit items 11 and 20). Pure code, unit tested.

/** Identity text as the site compares it: Unicode NFKC, then lower case, trimmed. Used at sign-up, sign-in, links and
 *  resets alike, so "ＡＤＡ@example.test" and "ada@example.test" are one address. */
export const foldIdentity = (v: unknown): string => (typeof v === 'string' ? v.normalize('NFKC').toLowerCase().trim() : '');

/** A new account's address must be plain ASCII after folding: look-alike letters from other scripts (a Cyrillic "а" in
 *  place of a Latin "a") cannot register a second account that reads the same as someone else's. */
export const signupEmailProblem = (folded: string): string | null =>
  /^[\x21-\x7e]+$/.test(folded) ? null : 'Use an email address with plain letters, numbers and symbols only.';

const IPV4 = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/;
const IPV6 = /^[0-9a-fA-F:.]{2,45}$/;
/** The caller's address: Cloudflare's CF-Connecting-IP only (Caddy accepts traffic from Cloudflare's ranges only and
 *  overwrites the header). X-Forwarded-For is never read: anyone can write it. Anything that is not an address is
 *  "unknown", which shares one rate-limit bucket, so a forged value gains nothing. */
export function clientIp(h: { get(name: string): string | null }): string {
  const v = (h.get('cf-connecting-ip') ?? '').trim().slice(0, 45);
  return IPV4.test(v) || (v.includes(':') && IPV6.test(v)) ? v : 'unknown';
}
