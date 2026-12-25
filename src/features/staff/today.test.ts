import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isMine, nowLines } from './today.ts';

const o = { late: 2, chats_waiting: 1, disputes_open: 1, requests_new: 3, claims_open: 3, claims_collect: 1, refunds_waiting: 1, payouts_waiting: 1, leads_new: 4, ids_waiting: 0 };
test('Today shows a role its own work only, urgent first, and never a desk it cannot open', () => {
  assert.deepEqual(nowLines('finance', o).map((l) => l.id), ['disputes_open', 'claims_collect']);
  assert.deepEqual(nowLines('marketing', o).map((l) => `${l.n} ${l.label}`), ['4 new leads']);
  assert.equal(nowLines('trust_safety', o).find((l) => l.id === 'claims_decide')?.n, 2);
  const urgent = nowLines('admin', o).map((l) => l.urgent);
  assert.deepEqual(urgent, [...urgent].sort((a, b) => Number(b) - Number(a)));
  assert.deepEqual(nowLines('support', o, () => true), []);
});
test('a to-do is mine when it is given to me, or to my role with nobody on it yet', () => {
  const me = { id: 'a', role: 'support' };
  assert.ok(isMine({ role: 'support' }, me) && isMine({ role: null }, me) && isMine({ role: 'finance', assignee_id: 'a' }, me));
  assert.ok(!isMine({ role: 'finance' }, me) && !isMine({ role: 'support', assignee_id: 'b' }, me));
});
