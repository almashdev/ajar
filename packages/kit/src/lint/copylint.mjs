#!/usr/bin/env node
// Copy lint over the rendered pages of a running app: no em or en dashes, plus the business's own rules.
//   BASE_URL=http://localhost:3000 COPYLINT_EXTRA=./copylint.rules.mjs node node_modules/@almash/kit/src/lint/copylint.mjs
// COPYLINT_EXTRA: a module whose default export is { paths?: string[], rules?: [RegExp, string][], ignore?: RegExp[] }
// (the business's brand spelling, banned words, addresses that are not copy).
import { crawl } from './crawl.mjs';

const base = process.env.BASE_URL || 'http://localhost:3000';
const extra = process.env.COPYLINT_EXTRA ? (await import(new URL(process.env.COPYLINT_EXTRA, `file://${process.cwd()}/`).href)).default : {};
const pages = await crawl(base, ['/sign-in', '/no-such-page', ...(extra.paths ?? [])]);
const RULES = [[/[\u2014]|&mdash;/, 'em dash'], [/[\u2013]|&ndash;/, 'en dash'], ...(extra.rules ?? [])];
const problems = [];
let checked = 0;
for (const [path, p] of pages) {
  if (!p.html) continue;
  checked++;
  let text = p.html
    .replace(/<script\b(?![^>]*application\/ld\+json)[^>]*>[\s\S]*?<\/script>/g, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/g, ' ')
    .replace(/\b(href|src|srcset|content|action)="[^"]*"/gi, ' ')
    .replace(/https?:\/\/[^\s"<]+/g, ' ');
  for (const re of extra.ignore ?? []) text = text.replace(re, ' ');
  for (const [re, what] of RULES) {
    const m = text.match(re);
    if (m) problems.push(`${path}: ${what}: ...${text.slice(Math.max(0, m.index - 40), m.index + 40).replace(/\s+/g, ' ')}...`);
  }
}
console.log(`copylint: ${checked} pages checked`);
if (problems.length) { console.log(problems.join('\n')); console.log(`FAILED: ${problems.length}`); process.exit(1); }
console.log('copylint: 0 problems');
