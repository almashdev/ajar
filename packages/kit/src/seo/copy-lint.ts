// The positive-copy rule of the SEO pages: a search page never
// tells the reader what we lack ("not available", "we don't have", "we don't offer", "no result matches"). It shows the
// nearest alternatives, a request form, or what we do instead. One list of phrases, used three ways:
//   1. CI: scripts/check-seo-copy.mjs fails on a phrase in an SEO template,
//   2. any copy writer (AI or imported) refuses text with a phrase,
//   3. the unit test (copy-lint.test.ts).
// Pure, relative imports only.

/** The phrases (regular expressions, case-insensitive), each with the positive way to say it. */
export const NEGATIVE_PHRASES: ReadonlyArray<{ re: RegExp; say: string }> = [
  { re: /\bnot\s+available\b|\bunavailable\b/i, say: 'show the similar items available now, or a request form' },
  { re: /\bwe\s+(?:do\s+not|don['’]t)\s+have\b|\bwe\s+have\s+no\b/i, say: 'say what we have: the similar items, the request form' },
  { re: /\b(?:do|does)\s+not\s+offer\b|\b(?:don['’]t|doesn['’]t)\s+offer\b|\bnot\s+something\s+we\s+offer\b/i, say: 'say what we arrange or offer instead' },
  { re: /\bno\s+(?:cars?|items?|results?)\s+match(?:es)?\b/i, say: 'show the nearest similar items' },
  { re: /\bsold\s+out\b|\bout\s+of\s+stock\b/i, say: 'show the similar items and the request form' },
  { re: /\bnot\s+right\s+now\b|\bnot\s+as\s+a\s+rule\b/i, say: 'say what the reader can do now' },
  { re: /\bno\s+longer\s+offered\b/i, say: 'say when it was last offered' },
  { re: /\bwe\s+do\s+not\s+publish\b/i, say: 'say what the page shows' },
  { re: /\b(?:can['’]t|cannot)\s+help\b/i, say: 'say what we can do' },
  { re: /\bha(?:s|ve)\s+no\b[^.]{0,40}\byet\b|\bnone\s+for\s+sale\b/i, say: 'say what the page has: what we offer, the similar items' }
];

export interface LintHit { phrase: string; say: string }
/** The negative phrases in a text. */
export function negativeHits(text: string): LintHit[] {
  const out: LintHit[] = [];
  for (const p of NEGATIVE_PHRASES) { const m = p.re.exec(text); if (m) out.push({ phrase: m[0], say: p.say }); }
  return out;
}

/** The source files whose visible text the CI check reads: a business lists its SEO templates (globs relative to the
 *  repository root) in scripts/check-seo-copy.mjs. */
export const DEFAULT_SEO_TEMPLATE_GLOBS = ['src/features/seo/**/*.ts', 'src/features/seo/**/*.tsx', 'src/app/(public)/**'];
/** Files of those globs that are not page text: tests, the lists themselves, admin screens. */
export const SEO_TEMPLATE_SKIP = /(\.test\.tsx?$|copy-lint\.ts$|[Aa]dmin)/;

/** The text of a source file without its comments (line, block and JSX comments), line numbers kept. */
export function stripComments(src: string, sql = false): string {
  let s = src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
  // in SQL, a WHERE line names the old text being replaced (an update's condition), not text a page shows
  s = s.split('\n').map((l) => (sql ? (/^\s*where\s/i.test(l) ? '' : l.replace(/--.*$/, '')) : l.replace(/(^|[\s;{}(),])\/\/.*$/, '$1'))).join('\n');
  return s;
}

/** The hits of a source file: [line, hit]. */
export function lintSource(src: string, sql = false): Array<{ line: number; hit: LintHit }> {
  const out: Array<{ line: number; hit: LintHit }> = [];
  stripComments(src, sql).split('\n').forEach((l, i) => { for (const h of negativeHits(l)) out.push({ line: i + 1, hit: h }); });
  return out;
}
