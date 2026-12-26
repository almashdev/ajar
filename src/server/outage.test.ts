import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isOutage } from './outage.ts';

const err = (status: number, message = 'x') => Object.assign(new Error(message), { status });
test('a processor that fails is not a bank that says no', () => {
  for (const e of [err(500), err(503), err(429), err(401), err(403), err(408), new TypeError('fetch failed'), Object.assign(new Error('The operation was aborted'), { name: 'AbortError' }), new Error('connect ECONNREFUSED'), new Error('Request timed out')]) assert.equal(isOutage(e), true, String(e));
  for (const e of [err(402, 'Your card was declined.'), err(400, 'The payment was refused'), new Error('Your card has insufficient funds.'), null, 'declined']) assert.equal(isOutage(e), false, String(e));
});
