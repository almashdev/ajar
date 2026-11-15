import { test } from 'node:test';
import assert from 'node:assert/strict';
import { saleActions } from './sale.ts';

const now = new Date('2026-11-20T12:00:00Z');
test('the seller hands over or cancels a paid order', () => {
  assert.deepEqual(saleActions({ status: 'paid', final_sale: false, return_until: null, paid_at: '2026-11-19T12:00:00Z' }, 'seller', 7, now), ['handed', 'cancel', 'message']);
});
test('the buyer cancels only after the handover days', () => {
  assert.deepEqual(saleActions({ status: 'paid', final_sale: false, return_until: null, paid_at: '2026-11-19T12:00:00Z' }, 'buyer', 7, now), ['message']);
  assert.deepEqual(saleActions({ status: 'paid', final_sale: false, return_until: null, paid_at: '2026-11-10T12:00:00Z' }, 'buyer', 7, now), ['cancel', 'message']);
});
test('a return shows inside the window, never on a final sale', () => {
  assert.deepEqual(saleActions({ status: 'handed_over', final_sale: false, return_until: '2026-11-25T00:00:00Z', paid_at: null }, 'buyer', 7, now), ['return', 'message']);
  assert.deepEqual(saleActions({ status: 'handed_over', final_sale: false, return_until: '2026-11-19T00:00:00Z', paid_at: null }, 'buyer', 7, now), ['message']);
  assert.deepEqual(saleActions({ status: 'handed_over', final_sale: true, return_until: null, paid_at: null }, 'buyer', 7, now), ['message']);
});
test('a finished order has no buttons', () => {
  assert.deepEqual(saleActions({ status: 'closed', final_sale: false, return_until: null, paid_at: null }, 'seller', 7, now), []);
});
