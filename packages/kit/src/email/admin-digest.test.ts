import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adminDigest } from './admin-digest.ts';

test('one line per kind, the biggest first, with how many more', () => {
  const d = adminDigest([{ id: 1, template: 'review_new', subject: 'New review A', day: '2026-11-27' }, { id: 2, template: 'refund', subject: 'Refund issued', times: 2, day: '2026-11-27' },
    { id: 3, template: 'review_new', subject: 'New review B', day: '2026-11-27' }], 'https://example.test/admin');
  assert.equal(d.subject, 'Your daily summary: 4 updates');
  assert.deepEqual(d.items, [{ line: 'New review B', more: 1 }, { line: 'Refund issued', more: 1 }]);
  assert.deepEqual(d.ids, [1, 2, 3]);
});
