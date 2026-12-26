import { test } from 'node:test';
import assert from 'node:assert/strict';
import { didOf } from './did.ts';
test('the counts are added, what waits is not', () => {
  assert.equal(didOf({ notices: 2, sent: 1, held: 9, outcome: '200' }), 3);
  assert.equal(didOf('4 closed'), 4); assert.equal(didOf(3), 3);
  for (const x of [null, undefined, true, 'off', { held: true }, { failed: 3 }]) assert.equal(didOf(x), 0);
});
