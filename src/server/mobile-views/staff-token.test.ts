import { test } from 'node:test';
import assert from 'node:assert/strict';
import { challengeOf, newVerifier, open, seal, sealFlow, type Flow } from './staff-token.ts';

const S = 'x'.repeat(32);
test('a flow opens only as a flow, with the same secret, in its 10 minutes', () => {
  const v = newVerifier();
  const { f, state } = sealFlow(v, S, 0);
  const flow = open<Flow>('flow', f, S, 1000);
  assert.equal(flow?.c, challengeOf(v));
  assert.equal(flow?.n, state);
  assert.equal(open('code', f, S, 1000), null);
  assert.equal(open('flow', f, 'y'.repeat(32), 1000), null);
  assert.equal(open('flow', f, S, 601_000), null);
  assert.equal(open('flow', `${f}x`, S, 1000), null);
  assert.equal(open('flow', 5, S, 1000), null);
});
test('a short secret signs nothing', () => { assert.throws(() => seal('flow', {}, 'short')); });
