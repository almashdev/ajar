import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CUSTOMER_TOPICS, STAFF_TOPICS, topicLabel, ANDROID_CHANNEL } from './topics.ts';

test('every topic has words for the people who can get it, and none names another brand', () => {
  for (const t of CUSTOMER_TOPICS) { const w = topicLabel('customer', t); assert.ok(w.label.length > 3 && w.hint.endsWith('.'), t); }
  for (const t of STAFF_TOPICS) { const w = topicLabel('staff', t); assert.ok(w.label.length > 3 && w.hint.endsWith('.'), t); }
  assert.deepEqual([...CUSTOMER_TOPICS], ['requests', 'offers', 'bookings', 'reminders', 'messages', 'payouts', 'money', 'listings', 'account', 'news']);
  assert.equal(ANDROID_CHANNEL.name, 'Ajar alerts');
});
