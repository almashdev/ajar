import assert from 'node:assert/strict';
import { test } from 'node:test';
import { KEEP } from './kept.ts';

const kept = (p: string) => KEEP.some((k) => k.test(p));
test('my rentals and what is on offer stay on the phone', () => {
  for (const p of ['/session', '/v/', '/v/?q=1', '/v/search?q=tent', '/v/rent/cameras/toronto', '/v/listing/tent-4', '/v/account', '/v/account/requests/1f', '/v/account/requests/1f/check?stage=pickup', '/v/account/calendar']) assert.ok(kept(p), p);
});
test('money, ID, chat, keys, investors and the team do not', () => {
  for (const p of ['/v/account/payouts', '/v/account/earnings', '/v/account/id', '/v/account/wallet', '/v/account/gift-cards', '/v/account/company/invoices/3', '/v/account/profile', '/v/account/requests/1f/claim', '/v/pay/abc', '/v/answer/abc', '/v/claim/abc', '/v/sign-in/link?t=1',
    '/v/reset-password', '/v/investor', '/v/staff', '/v/staff/id-checks', '/v/admin/team', '/chat', '/live-map', '/push', '/me']) assert.ok(!kept(p), p);
});
