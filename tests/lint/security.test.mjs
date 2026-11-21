import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

// Security audit items held in code (docs/handoff/SECURITY_AUDIT.md): 7 ReDoS, 11 spoofed IP header, 13 token
// randomness, 15 no CBC crypto, 16 prototype pollution, 17 template injection, 18 XML parsing.
const walk = (dir) => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx|mjs)$/.test(f) && !/\.test\./.test(f) ? [p] : []; });
const files = ['../../src', '../../apps/ajar-native/src', '../../packages/ledger/src'].flatMap((d) => walk(new URL(d, import.meta.url).pathname)).map((p) => ({ p, text: readFileSync(p, 'utf8') }));
const hits = (re, keep = () => true) => files.filter((f) => re.test(f.text) && keep(f)).map((f) => f.p.replace(/^.*?\/(src|apps|packages)\//, '$1/'));

test('7: no nested quantifier in a regex literal (the shape that backtracks without end)', () => {
  assert.deepEqual(hits(/\/[^/\n]*\([^)\n]*[+*]\)[+*{][^/\n]*\/[gimsuy]*/), []);
});
test('11: X-Forwarded-For is never read for an address', () => {
  assert.deepEqual(hits(/get\(['"]x-forwarded-for/i), []);
});
test('13: tokens and codes never come from Math.random (only the game animations use it, never for a prize or a code)', () => {
  assert.deepEqual(hits(/Math\.random/, (f) => !/src\/features\/games\//.test(f.p)), []);
});
test('15, 17, 18: no CBC cipher, no code from strings, no XML parser', () => {
  assert.deepEqual(hits(/createCipheriv|createDecipheriv|-cbc['"]/i), []);
  assert.deepEqual(hits(/new Function\(|\beval\(/), []);
  assert.deepEqual(hits(/DOMParser|xml2js|fast-xml-parser|libxmljs|XMLParser/), []);
});
test('16: no deep merge of request JSON', () => {
  assert.deepEqual(hits(/deepMerge|lodash\.merge|from 'lodash'|structuredMerge/), []);
});
test('go-live: no public value is fixed at build time (the image is built without keys; read it with env() when the page is drawn)', () => {
  assert.deepEqual(hits(/process\.env\.NEXT_PUBLIC_/, (f) => /src\/(app|features|lib|server|integrations)\//.test(f.p)), []);
});
