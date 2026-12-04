import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('the Today tiles show three a row on a phone (ported from carmacars b7ac4b3f)', () => {
  const css = readFileSync(new URL('./ajar.css', import.meta.url), 'utf8');
  const m = css.match(/@media \(max-width: 39\.99rem\) \{ \.statgrid \{[^}]*\}/);
  assert.ok(m, 'phone rule for .statgrid');
  assert.ok(m[0].includes('repeat(3, minmax(0, 1fr))'));
});
