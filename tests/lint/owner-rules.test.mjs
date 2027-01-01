import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { test } from 'node:test';
import { privateName } from '@almash/kit/src/seo/private-names.ts';

// Owner rules over the source itself. REQ-007: an owner's name is in no page, email, guide, seed or app file (the SEO
// audit reads the running pages; this reads what they are made from, signed-in pages included). REQ-020: the books are
// kept here, so no Xero or QuickBooks code (old migrations stay as written; 0058 took the sync out).
const ROOT = new URL('../..', import.meta.url).pathname;
const DIRS = ['src', 'emails', 'public', 'db/migrations', 'docs/guides', 'docs/academy', 'apps/ajar-native/app', 'apps/ajar-native/src', 'apps/ajar-native/parity'];
const TEXT = /\.(tsx?|mjs|js|json|sql|md|css|svg|html|txt)$/;
const walk = (d) => { try { return readdirSync(d).flatMap((f) => { if (f === 'node_modules') return []; const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : TEXT.test(f) ? [p] : []; }); } catch { return []; } };
const files = DIRS.flatMap((d) => walk(join(ROOT, d))).map((f) => ({ f: relative(ROOT, f), text: readFileSync(f, 'utf8') }));

test('no owner name in anything a page, an email or the app is made from (REQ-007)', () => {
  assert.ok(files.length > 500);
  // the file name only: the log of a failed check must not print the name
  assert.deepEqual(files.filter((x) => privateName(x.text)).map((x) => x.f), []);
});
test('no Xero or QuickBooks code: the books are on the site (REQ-020)', () => {
  assert.deepEqual(files.filter((x) => !x.f.startsWith('db/migrations/') && /\b(xero|quickbooks|intuit)\b/i.test(x.text)).map((x) => x.f), []);
});

test('no two files have names that differ only in upper and lower case: a Mac reads them as one', () => {
  const seen = new Map(), twice = [];
  for (const f of execFileSync('git', ['ls-files', '-z']).toString().split('\0')) {
    const name = f.replace(/\.(tsx?|mjs|js)$/, ''), k = name.toLowerCase();
    if (seen.has(k) && seen.get(k) !== name) twice.push(f);
    seen.set(k, name);
  }
  assert.deepEqual(twice, []);
});

test('a tap in the app works the first time while the keyboard is up', () => {
  const dir = new URL('../../apps/ajar-native/src/', import.meta.url), missed = [];
  for (const f of readdirSync(dir, { recursive: true }).map(String).filter((n) => n.endsWith('.tsx')))
    for (const [tag] of readFileSync(new URL(f, dir), 'utf8').matchAll(/<(?:ScrollView|FlatList|SectionList)[ \n][^\n]*/g))
      if (!tag.includes('keyboardShouldPersistTaps="handled"')) missed.push(`${f}: ${tag.slice(0, 80)}`);
  assert.deepEqual(missed, [], 'without keyboardShouldPersistTaps the first tap only closes the keyboard');
});
