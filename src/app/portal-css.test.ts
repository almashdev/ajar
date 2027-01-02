import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('./ajar.css', import.meta.url), 'utf8');

test('the Today tiles leave no lone tile on a phone (ported from carmacars b7ac4b3f)', () => {
  // the kit draws them three a row (today.css); two or four of ours go two by two
  assert.match(css, /@media \(max-width: 47\.99rem\) \{ [^{]*:has\(> :nth-child\(2\):last-child\), [^{]*:has\(> :nth-child\(4\):last-child\) \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\); \}/);
});

test('live refresh waits while the error panel is shown (ported from ddfd7354)', () => {
  const live = readFileSync(new URL('../features/staff/Live.tsx', import.meta.url), 'utf8');
  const panel = readFileSync(new URL('../lib/client-error/Recover.tsx', import.meta.url), 'utf8');
  assert.ok(live.includes(`!document.querySelector('[data-testid="error-panel"]')`), 'Live skips its refresh on an error panel');
  assert.ok(panel.includes('data-testid="error-panel"'), 'the error panel carries the marker');
});
