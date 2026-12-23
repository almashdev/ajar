import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareList, matches, split } from './path.ts';
import { pendingFor, readCallback } from './staff-signin.ts';

test('routes match like the server', () => {
  assert.deepEqual(split('/rent?q=a#x'), { path: '/rent', query: 'q=a' });
  assert.equal(matches('/listing/:slug', '/listing/tent?start=1'), true);
  assert.equal(matches('/listing/:slug', '/listing'), false);
  assert.equal(matches('/where/*', '/where'), true);
});
test('the compare list keeps four, adds and removes', () => {
  assert.deepEqual(compareList(['a', 'b', 'c', 'd'], 'add=e'), ['b', 'c', 'd', 'e']);
  assert.deepEqual(compareList(['a', 'b'], 'remove=a'), ['b']);
  assert.deepEqual(compareList(['a'], 'add=../x'), ['a']);
});
test('only our own callback is read, and only for the sign-in this phone started', () => {
  assert.equal(readCallback('https://evil.test/app/staff-callback?code=x'), null);
  assert.deepEqual(readCallback(`ajar://app/staff-callback?code=${'c'.repeat(30)}&state=${'s'.repeat(22)}`), { code: 'c'.repeat(30), state: 's'.repeat(22) });
  const raw = JSON.stringify({ verifier: 'v', state: 's1', at: 0 });
  assert.deepEqual(pendingFor(raw, { state: 's1' }, 1000), { ok: true, verifier: 'v' });
  assert.deepEqual(pendingFor(raw, { state: 's2' }, 1000), { ok: false, problem: 'mismatch' });
  assert.deepEqual(pendingFor(raw, { state: 's1' }, 700_000), { ok: false, problem: 'state' });
});
