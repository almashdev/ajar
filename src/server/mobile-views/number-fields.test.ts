import assert from 'node:assert/strict';
import { test } from 'node:test';
import { numberField } from './number-fields.ts';

test('opens the number keyboard for prices and counts, and letters for everything else', () => {
  for (const id of ['price', 'credit', 'sale_was', 'delivery_per_km', 'net_days', 'min_days', 'weight_kg', 'sort']) assert.equal(numberField(id), true, id);
  // a minus, a clock, a tax number and a setting's words need letters
  for (const id of ['percent', 'start_time', 'quiet_from', 'tax_number', 'value', 'name', 'price_note', 'code']) assert.equal(numberField(id), false, id);
});
