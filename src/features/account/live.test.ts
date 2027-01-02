import test from 'node:test';
import assert from 'node:assert/strict';
import { next, Typed } from './live.ts';

test('the first key only counts as known, a new one asks for an update, and that stays until it is done', () => {
  assert.deepEqual(next(null, 'a', false), { key: 'a', waits: false });
  assert.deepEqual(next('a', 'a', false), { key: 'a', waits: false });
  assert.deepEqual(next('a', 'b', false), { key: 'b', waits: true });
  assert.deepEqual(next('b', 'b', true), { key: 'b', waits: true });
});
test('a form that was typed in holds the update until it is sent or gone', () => {
  const t = new Typed<string>();
  t.typed('one'); assert.equal(t.open(() => true), true);
  t.sent('one'); assert.equal(t.open(() => true), false);
  t.typed('two'); assert.equal(t.open(() => false), false); // it left the page
  assert.equal(t.open(() => true), false);
});
