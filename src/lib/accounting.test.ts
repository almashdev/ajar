import { test } from 'node:test';
import assert from 'node:assert/strict';
import { xeroRequest, xeroId, type AcctPayload } from './accounting.ts';

const codes = { sales: '200', fees: '260', payouts: '310', tax: '820' };
const inv: AcctPayload = { kind: 'invoice', ref: 'AJR-1001', date: '2026-11-15', currency: 'CAD', contact: { name: 'Rae Books', email: 'rae@example.test' },
  lines: [{ text: 'Rental: Carpet cleaner', cents: 8000 }, { text: 'Service fee', cents: 800 }], tax_cents: 1144, total_cents: 9944 };
test('a paid rental becomes a sales invoice with tax as its own line', () => {
  const r = xeroRequest(inv, codes);
  assert.equal(r.path, 'Invoices');
  const i = (r.body.Invoices as Array<Record<string, unknown>>)[0]!;
  assert.equal(i.Type, 'ACCREC'); assert.equal(i.InvoiceNumber, 'AJR-1001');
  assert.deepEqual((i.LineItems as Array<{ UnitAmount: number; AccountCode: string }>).map((l) => [l.UnitAmount, l.AccountCode]), [[80, '200'], [8, '260'], [11.44, '820']]);
});
test('a refund is a credit note pointing at the rental', () => {
  const r = xeroRequest({ ...inv, kind: 'refund', ref: 'R-AJR-1001-4', of: 'AJR-1001', lines: [{ text: 'Refund for AJR-1001', cents: 500 }], tax_cents: 0, total_cents: 500 }, codes);
  assert.equal(r.path, 'CreditNotes');
  assert.equal((r.body.CreditNotes as Array<{ Reference: string }>)[0]!.Reference, 'AJR-1001');
});
test('a payout is a bill to the lister', () => {
  const r = xeroRequest({ ...inv, kind: 'payout', ref: 'PO-1', lines: [{ text: 'Payout to lister: AJR-1001', cents: 7000 }], tax_cents: 0, total_cents: 7000 }, codes);
  assert.equal((r.body.Invoices as Array<{ Type: string }>)[0]!.Type, 'ACCPAY');
  assert.equal((r.body.Invoices as Array<{ LineItems: Array<{ AccountCode: string }> }>)[0]!.LineItems[0]!.AccountCode, '310');
});
test('lines that do not add up are refused', () => {
  assert.throws(() => xeroRequest({ ...inv, total_cents: 1 }, codes), /add up/);
});
test('the id comes back from either reply', () => {
  assert.equal(xeroId({ Invoices: [{ InvoiceID: 'abc' }] }), 'abc');
  assert.equal(xeroId({ CreditNotes: [{ CreditNoteID: 'def' }] }), 'def');
  assert.equal(xeroId({}), null);
});
