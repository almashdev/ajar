import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VIEWS, isDay, isView, ledgerCsv, ledgerTables } from './index.ts';
import { ledgerPdf } from './pdf.ts';
import { render } from '../bin/render.mjs';

test('views and dates are checked before the database is asked', () => {
  assert.ok(isView('tb') && isView('tax') && !isView('constructor') && !isView('__proto__'));
  assert.ok(isDay('2026-11-01') && !isDay('2026-11-1') && !isDay("2026-11-01'; drop"));
  assert.equal(Object.keys(VIEWS).length, 7);
});

test('trial balance nets each account and totals both sides equally', () => {
  const [t] = ledgerTables({ view: 'tb', currency: 'CAD', rows: [{ code: '1000', name: 'Stripe balance', debit_cents: 15000, credit_cents: 5000 }, { code: '2000', name: 'Payable', debit_cents: 0, credit_cents: 10000 }] }, true);
  assert.deepEqual(t.rows, [['1000', 'Stripe balance', '100.00', ''], ['2000', 'Payable', '', '100.00'], ['', 'Total', '100.00', '100.00']]);
});

test('a business chooses its own words and money format', () => {
  const [t] = ledgerTables({ view: 'payouts', currency: 'cad', total_cents: 1234, rows: [{ name: 'Pat', email: 'pat@example.test', cents: 1234 }] }, false, { payee: 'Lister' });
  assert.deepEqual(t.head, ['Lister', 'Email', 'Owed']);
  assert.match(t.rows[0][2], /12\.34/);
  assert.equal(ledgerTables({ view: 'gl', rows: [] }, false, { party: 'Lister or renter' })[0].head.at(-1), 'Lister or renter');
});

test('the CSV quotes commas and defuses spreadsheet formulas', () => {
  const csv = ledgerCsv([{ title: 'General ledger', head: ['What', 'Amount'], rows: [['Refund, partial', '-12.50'], ['=HYPERLINK("http://x")', '1.00'], ['+1 555 0100', '2.00'], ['-not a number', '3.00']] }]);
  assert.ok(csv.includes('"Refund, partial",-12.50'));
  assert.ok(csv.includes(`"'=HYPERLINK(""http://x"")",1.00`));
  assert.ok(csv.includes("'+1 555 0100,2.00") && csv.includes("'-not a number,3.00"));
});

test('the PDF is a PDF with every table, long cells cut to fit', async () => {
  const bytes = await ledgerPdf('Books: Trial balance', 'As of 2026-11-30, in CAD', [{ title: 'Trial balance', head: ['Account', 'Name', 'Debit', 'Credit'], rows: Array.from({ length: 120 }, (_, i) => [String(1000 + i), 'A very long account name '.repeat(8), '1.00', '']) }]);
  assert.equal(Buffer.from(bytes.slice(0, 5)).toString(), '%PDF-');
  assert.ok(bytes.length > 2000);
});

test('templates render fully, refuse unsafe values and upgrade in place', () => {
  const core = render('core');
  assert.ok(!/\{\{/.test(core) && core.includes("at time zone 'America/Toronto'") && core.includes('create table app.journal_line'));
  assert.throws(() => render('core', { TZ: "UTC'; drop table app.journal; --" }), /unsafe/);
  assert.throws(() => render('core', { PARTY_TABLE: 'app.account; drop' }), /unsafe/);
  const up = render('core', {}, { only: ['functions'], replace: true });
  assert.ok(!up.includes('create table') && !up.includes('ledger_extra_due') && up.includes('create or replace function app.ledger_post'));
  assert.ok(render('kit-payments').includes("app.ledger_extra_post(r.k, r.o, r.i)"));
});
