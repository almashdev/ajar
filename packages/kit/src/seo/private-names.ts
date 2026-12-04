import { createHash } from 'node:crypto';

// The owners' names never appear anywhere public (Almash REQ-026, reference platform REQ-181, Nov 29). One check for the
// SEO audit (every crawled public page and sitemap file) and for any copy check a business adds (emails to customers).
// The names are held as SHA-256 hashes of their lower-case words, never as text. A first name next to a role is private
// too, so every word is checked.

/** SHA-256 of the private words (lower case). The same list as the reference platform's tests/lint/private-names.mjs. */
export const PRIVATE_NAME_HASHES: ReadonlySet<string> = new Set([
  '66cc6f6a245ee3a70ff54c9e96319aa85e6d57debaf6a67929d5977dc30a0e12',
  '48e28eba09bc389f068626a16eaa6381bb867671e3c401125daf3fba6cf3341f',
  'ca91ad19e9e881097d3a1d6cae34396453116429479b37ace96eceb028b8a725',
  'a7600f2ea2c6d05176d8374a2174a9f0ab9b31385c99507fd052d9d3085715ac'
]);

const sha = (w: string) => createHash('sha256').update(w).digest('hex');

/** The first private word in a text, with 30 characters of context each side, or null. */
export function privateName(text: string | null | undefined, hashes: ReadonlySet<string> = PRIVATE_NAME_HASHES): string | null {
  const s = String(text ?? '');
  const seen = new Set<string>();
  for (const m of s.matchAll(/\p{L}+/gu)) {
    const w = m[0].toLowerCase();
    if (seen.has(w)) continue;
    seen.add(w);
    if (hashes.has(sha(w))) return s.slice(Math.max(0, m.index - 30), m.index + w.length + 30).replace(/\s+/g, ' ');
  }
  return null;
}
