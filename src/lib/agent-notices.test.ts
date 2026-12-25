import test from 'node:test';
import assert from 'node:assert/strict';
import { splitNotices } from './agent-notices.ts';

const notices = [{ code: 'customer_lead_reply', to: ['rita@example.test'], data: { first: 'Rita' } }];
test('a confirmed change sends its emails and hides the address from the agent', () => {
  const r = splitNotices({ ok: true, result: { ok: true, notices } }, true);
  assert.deepEqual(r.send, notices);
  assert.deepEqual(r.out, { ok: true, result: { ok: true, emails: ['customer_lead_reply'] } });
  assert.ok(!JSON.stringify(r.out).includes('example.test'));
});
test('a preview sends nothing', () => {
  const r = splitNotices({ ok: true, preview: true, would_answer: { notices } }, false);
  assert.deepEqual(r.send, []);
  assert.deepEqual(r.out, { ok: true, preview: true, would_answer: { emails: ['customer_lead_reply'] } });
  assert.deepEqual(splitNotices({ ok: true, preview: true, would_answer: { notices } }, true).send, []);
});
test('a read, a refusal and no answer pass through', () => {
  assert.deepEqual(splitNotices({ ok: true, result: [1, 2] }, false), { out: { ok: true, result: [1, 2] }, send: [] });
  assert.deepEqual(splitNotices({ ok: true, refused: true, message: 'No' }, true), { out: { ok: true, refused: true, message: 'No' }, send: [] });
  assert.deepEqual(splitNotices(null, true), { out: null, send: [] });
});
