import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { badSegment, canonicalFilePath, fields, fileName, MONEY_ACTIONS, websiteOnlySetting } from './rules.ts';

test('a request body cannot name the action', () => {
  assert.deepEqual(fields({ id: '1', _do: 'refund_ask', _done: '/x', $ACTION_ID: 'y' }), { id: '1' });
});

test('a signed link covers the path and query in one order, without the signature', () => {
  const a = canonicalFilePath(new URL('https://x.test/staff/file?kind=media&key=k&st=s&sid=d&exp=1&sig=z'));
  assert.equal(a, canonicalFilePath(new URL('https://x.test/staff/file?key=k&kind=media')));
  assert.notEqual(a, canonicalFilePath(new URL('https://x.test/staff/file?key=other&kind=media')));
});

test('file names are safe', () => {
  assert.equal(fileName('../My Claim (1)', 'pdf'), 'my-claim-1.pdf');
  assert.equal(fileName('***', 'csv'), 'file.csv');
});

test('settings that move money are website only', () => {
  for (const k of ['payout_auto', 'refund_admin_above_cents', 'wallet_credit_limit_cents', 'ledger_on', 'cancel_late_refund_percent', 'cancel_full_refund_hours', 'claim_finance_limit_cents', 'deposit_debit_percent', 'deposit_hold_days', 'late_fee_percent', 'renter_fee_min_cents', 'commission_min_cents', 'instalments_on', 'sale_return_days', 'pay_link_hours', 'a_new_setting'])
    assert.ok(websiteOnlySetting(k), k);
  for (const k of ['digest_hour', 'brand_name', 'seo_min_listings', 'listing_max_photos']) assert.ok(!websiteOnlySetting(k), k);
  assert.ok(websiteOnlySetting('listing_max_price_day_cents'));
});

test('a view path cannot walk off its route', () => {
  for (const s of ['.', '..', '../x', 'a/b', 'a\\b', '%2e', 'a?b', 'a#b']) assert.ok(badSegment(s), s);
  for (const s of ['listing', 'no-such', 'abc123', 'file.pdf']) assert.ok(!badSegment(s), s);
});

test('no staff or Admin view runs a money action', () => {
  const dir = new URL('../', import.meta.url);
  const files = ['staff', 'admin'].flatMap((d) => readdirSync(new URL(`${d}/`, dir)).filter((f) => f.endsWith('.ts') && !f.startsWith('rules')).map((f) => new URL(`${d}/${f}`, dir)));
  assert.ok(files.length > 8);
  for (const f of files) {
    const code = readFileSync(f, 'utf8');
    const calls = [...code.matchAll(/\b(?:dos|staffDoIn|staffAction)\(([^;\n]*)/g)].map((m) => m[1]!);
    for (const name of MONEY_ACTIONS) assert.ok(!calls.some((c) => c.includes(`'${name}'`)), `${f.pathname} offers ${name}`);
    // the doors a view could call past staffDo
    assert.ok(!new RegExp(`'staff_write',\\s*'(${[...MONEY_ACTIONS].join('|')})'`).test(code), `${f.pathname} writes money`);
  }
});
