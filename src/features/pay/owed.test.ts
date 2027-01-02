import assert from 'node:assert/strict';
import { test } from 'node:test';
import { owedRows, type OwedRaw } from './owed.ts';

const row = (x: Partial<OwedRaw>): OwedRaw => ({ kind: 'change', reference: 'AJD-1001', id: 'r1', title: 'Tile saw', words: null, cents: 2260, currency: 'CAD', due_on: null, overdue: false, sent: false, ...x });
test('each kind of open amount has its words, and only an accepted rental links to its page', () => {
  const rows = owedRows([row({ kind: 'rental', reference: 'AJ-1' }), row({ kind: 'instalment', words: '2', due_on: '2026-12-01', overdue: true }), row({ kind: 'extension', words: '2026-12-06' }), row({ kind: 'charge', words: 'Cleaning' }), row({})]);
  assert.deepEqual(rows.map((r) => r.note), ['Sign and pay to book it.', 'Monthly payment 2.', 'Extra days, until Dec 6, 2026.', 'Cleaning charge.', 'The price changed.']);
  assert.deepEqual(rows.map((r) => r.href), ['/account/requests/r1#pay', null, null, null, null]);
  assert.ok(rows.every((r) => !r.how));
});
test('cash, an invoice and an e-Transfer on its way say how, with no button', () => {
  const rows = owedRows([row({ kind: 'cash' }), row({ kind: 'invoice', reference: 'AJB-7', title: null }), row({ sent: true })]);
  assert.ok(rows.every((r) => r.how && !r.href));
  assert.match(rows[1]!.how!, /AJB-7/); assert.equal(rows[1]!.title, 'Invoice AJB-7'); assert.match(rows[2]!.how!, /on its way/);
});
test('while cards are off the row names the e-Transfer, the amount and the reference', () => {
  assert.match(owedRows([row({})], 'pay@example.test')[0]!.note!, /e-Transfer of \$22\.60.* to pay@example\.test with AJD-1001/);
});
test('an amount in another currency never asks for an e-Transfer', () => {
  const [r] = owedRows([row({ currency: 'USD' })], 'pay@example.test');
  assert.match(r!.note!, /Write to us with AJD-1001/); assert.doesNotMatch(r!.note!, /e-Transfer/);
});
test('a payment that was taken back is asked for again, under its own name', () => {
  const [r] = owedRows([{ kind: 'again', reference: 'AJ-1', id: 'x', title: null, words: 'Tape echo', cents: 5000, currency: 'CAD', due_on: null, overdue: false, sent: false }], 'pay@example.test');
  assert.equal(r!.title, 'Tape echo'); assert.match(r!.note!, /taken back, so it is open again\. Send an e-Transfer of \$50 to pay@example\.test with AJ-1/); assert.equal(r!.href, null); assert.equal(r!.how, null);
});
