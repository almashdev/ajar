import { test } from 'node:test';
import assert from 'node:assert/strict';
import { depositLines, invoiceState, lineWords, monthName, netWords, paidBy } from './words.ts';

test('the words of invoices, statements and expenses', () => {
  assert.equal(monthName('2026-12-01'), 'December 2026');
  assert.equal(invoiceState({ status: 'sent', overdue: true }), 'Late');
  assert.equal(invoiceState({ status: 'sent', overdue: false }), 'Waiting for payment');
  const l = { id: '1', kind: 'rental' as const, ref: 'AJ-1001', title: 'Drum machine', on_day: '2026-12-04', gross_cents: 10000, commission_cents: 1000, cents: 9000, correction: false };
  assert.equal(lineWords(l, (c) => `$${c / 100}`), 'AJ-1001, $100 less $10 commission');
  assert.equal(lineWords({ ...l, title: 'Paid out for AJ-1001', commission_cents: 0, correction: true }, String), 'Changed after the last statement');
  assert.equal(netWords(-5), 'Comes off your next earnings');
  const e = { by_staff: true, staff: 'Ada', paid_back_on: null, voided: false };
  assert.equal(paidBy(e, String), 'Ada, to pay back');
  assert.equal(paidBy({ ...e, paid_back_on: '2026-12-09' }, String), 'Ada, paid back 2026-12-09');
  assert.equal(paidBy({ ...e, by_staff: false }, String), 'Ajar');
});
test('a deposit on an invoice says its part and what is left', () => {
  const $ = (c: number) => `$${(c / 100).toFixed(2)}`, i = { deposit_cents: 20000, left_cents: 13900, deposit_at: null, rental: 'AJ-1001', status: 'draft' as const };
  assert.deepEqual(depositLines(i, $), [['From the held deposit of rental AJ-1001', '-$200.00'], ['Left to pay (CAD)', '$139.00']]);
  assert.deepEqual(depositLines({ ...i, deposit_at: '2027-01-02', left_cents: 0, status: 'paid' }, $)[1], ['Left to pay (CAD)', '$0.00']);
  assert.deepEqual(depositLines({ ...i, deposit_at: '2027-01-02', status: 'void' }, $), [['Paid from the deposit of rental AJ-1001', '-$200.00']]);
  assert.deepEqual(depositLines({ ...i, deposit_cents: 0 }, $), []);
});
