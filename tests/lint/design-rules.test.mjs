import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

// The owner's design rules, held by a test (docs/almash-port/design-rules-reels.md, Enforcement). A line that must
// break a rule says why in a comment `lint: spinner | progress | hero`.
const css = readFileSync(new URL('../../src/app/ajar.css', import.meta.url), 'utf8');
const lines = css.split('\n').map((text, i) => ({ text, n: i + 1 }));
const walk = (dir) => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? walk(p) : /\.tsx$/.test(f) ? [p] : []; });
const tsx = walk(new URL('../../src', import.meta.url).pathname).map((p) => ({ p, text: readFileSync(p, 'utf8') }));
const ms = (v) => (v.endsWith('ms') ? Number(v.slice(0, -2)) : Number(v.slice(0, -1)) * 1000);

// an older phone reads no dvh: the vh line may stand right before the same rule in dvh, and nowhere else
test('full-height sections use 100dvh, and 100vh only as the older-phone line before it', () => {
  const alone = (t) => [...t.matchAll(/([a-z-]+): ([^;{}]*\b100vh\b[^;{}]*);\s*([^;{}]*)/g)].some(([, p, v, next]) => next !== `${p}: ${v.replace(/(\d)vh/g, '$1dvh')}`);
  assert.deepEqual(lines.filter((l) => /\b100vh\b/.test(l.text) && alone(l.text)).map((l) => l.n), []);
  assert.deepEqual(tsx.filter((f) => /\b100vh\b/.test(f.text)).map((f) => f.p), []);
});

test('hover styles live inside @media (hover: hover)', () => {
  assert.deepEqual(lines.filter((l) => /:hover/.test(l.text) && !/hover: hover/.test(l.text)).map((l) => l.n), []);
});

test('borders use alpha colours or tokens, not solid hex', () => {
  assert.deepEqual(lines.filter((l) => /border(-[a-z]+)*:[^;}]*#[0-9a-fA-F]{3,8}\b/.test(l.text)).map((l) => l.n), []);
});

test('UI motion is short and never linear (spinners, progress and the hero draw are marked)', () => {
  const bad = [];
  for (const l of lines) {
    if (/lint: (spinner|progress|hero)/.test(l.text)) continue;
    for (const m of l.text.matchAll(/(?:transition|animation)(?:-duration)?:\s*([^;}]+)/g)) {
      if (/\blinear\b/.test(m[1])) bad.push(`${l.n}: linear`);
      for (const d of m[1].matchAll(/(?<![\w.-])(\d*\.?\d+m?s)\b/g)) if (ms(d[1]) > 300) bad.push(`${l.n}: ${d[1]}`);
    }
  }
  assert.deepEqual(bad, []);
  for (const [k, v] of css.matchAll(/--(t-\d):\s*(\d+ms)/g).map((m) => [m[1], m[2]])) assert.ok(ms(v) <= 300, `${k} is ${v}`);
});

test('inputs are at least 16px so phones do not zoom', () => {
  assert.match(css, /input, select, textarea \{ font-size: max\(16px, 1rem\); \}/);
  assert.deepEqual(lines.filter((l) => /(input|select|textarea)[^{]*\{[^}]*font-size:\s*(1[0-5]px|0?\.\d+rem)/.test(l.text)).map((l) => l.n), []);
});

test('reduced motion and the pause control stop every animation', () => {
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.match(css, /html\[data-motion="off"\]/);
});

test('fields carry the mobile attributes', () => {
  const bad = [];
  for (const f of tsx) {
    for (const m of f.text.matchAll(/<input\b[^>]*>/g)) {
      const t = m[0];
      if (/name="email"/.test(t) && !/type="email"/.test(t) && !/type="hidden"/.test(t)) bad.push(`${f.p}: an email field without type="email"`);
      if (/name="(otp|totp|sign_in_code)"/.test(t) && !/autoComplete="one-time-code"/.test(t) && !/type="hidden"/.test(t)) bad.push(`${f.p}: a code field without autocomplete one-time-code`);
      if (/type="number"/.test(t) && !/inputMode=/.test(t)) bad.push(`${f.p}: a number field without inputMode`);
    }
  }
  assert.deepEqual(bad, []);
});

test('every text-like field is styled, with or without a type', () => {
  // an <input> with no type matches no [type=...] selector, so the field rule names what it is not, never what it is
  assert.match(css, /input:where\(:not\(\[type=checkbox\], \[type=radio\], \[type=range\], \[type=file\]/);
  assert.deepEqual(lines.filter((l) => /^\s*input\[type=(text|email|tel|number|search)\][^{]*\{[^}]*(min-height|padding|width)/.test(l.text)).map((l) => l.n), []);
  assert.match(css, /input\[type=range\] \{[^}]*min-height: 44px/);
  assert.match(css, /input\[type=file\] \{[^}]*min-height: 46px/);
});
