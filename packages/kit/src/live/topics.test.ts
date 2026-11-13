import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LiveTopics, topic } from './topics.ts';
test('topics are normalised and versions say what changed', () => {
  assert.equal(topic('Chat', 42, 'A b'), 'chat:42:a-b');
  const l = new LiveTopics(); l.bump('orders'); const seen = { orders: l.version('orders'), chat: 0 };
  assert.deepEqual(l.changed(seen), {}); l.bump('orders', 'chat'); assert.deepEqual(l.changed(seen), { orders: 2, chat: 1 });
});
