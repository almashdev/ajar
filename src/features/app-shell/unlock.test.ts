import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lockDue, UNLOCK_AFTER_MS } from './unlock.ts';

test('the app asks for Face ID or the fingerprint again after 5 minutes away, not sooner', () => {
  const t = Date.UTC(2026, 10, 13, 15);
  assert.equal(lockDue(null, t), false);
  assert.equal(lockDue(t - 60_000, t), false);
  assert.equal(lockDue(t - UNLOCK_AFTER_MS, t), true);
});
