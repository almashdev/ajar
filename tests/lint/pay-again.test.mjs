import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// REQ-1309: a pay link opened again hours later still takes the payment. One reader (the kit's payLinkNow) opens a payment
// that was over again and books one that went through; a screen that reads the payment by itself would show a dead card form.
const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const page = read('src/app/(site)/pay/[token]/page.tsx');
const screens = [page, read('src/features/pay/CartPay.tsx'), read('src/features/pay/PurchasePay.tsx')];

test('the pay page opens the payment again before any screen is drawn', () => {
  assert.ok(page.indexOf('await payLinkNow(') > 0 && page.indexOf('await payLinkNow(') < page.indexOf("'pay_view'"));
  assert.match(page, /payLinkNow\([^\n]*settlePayment\(token\)\)/, 'a payment that went through is booked on the way');
  assert.match(page, /f = now\.facts/, 'the page shows the link as it is after that');
});
test('every pay screen draws that payment, and no card form while one is being checked', () => {
  for (const s of screens) {
    assert.doesNotMatch(s, /retrieveIntent/);
    assert.ok(s.indexOf('now.checking ?') > 0 && s.indexOf('now.checking ?') < s.indexOf('checkoutToken={now.intent.clientSecret}'));
  }
});
