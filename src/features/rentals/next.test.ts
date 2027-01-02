import assert from 'node:assert/strict';
import { test } from 'node:test';
import { idStep, nextStep, trackAt } from './next.ts';
import { quickDays } from './quick.ts';

const x = { other: 'Lena', ends: 'Jan 6, 2027', total: '$40', reviewed: false };
test('every open status says whose turn it is, and only one side has it', () => {
  for (const s of ['new', 'needs_info', 'offered', 'accepted']) assert.notEqual(nextStep('lister', s, x)!.mine, nextStep('renter', s, x)!.mine, s);
  for (const s of ['new', 'needs_info', 'offered', 'accepted', 'confirmed', 'active', 'returned', 'closed']) for (const side of ['lister', 'renter'] as const) { const n = nextStep(side, s, x)!; assert.ok(n.title && n.body); assert.equal(!!n.to, !!n.label); }
  assert.equal(nextStep('renter', 'disputed', x), null);
  for (const s of ['declined', 'cancelled', 'expired', 'disputed']) { assert.equal(nextStep('lister', s, x), null); assert.equal(trackAt(s), null); }
  assert.equal(nextStep('renter', 'closed', { ...x, reviewed: true }), null);
});
test('a renter whose ID is not checked is sent there first, before the payment', () => {
  assert.equal(nextStep('renter', 'accepted', { ...x, id: 'do' })!.to, '/account/id');
  assert.equal(nextStep('renter', 'accepted', { ...x, id: 'wait' })!.mine, false);
  assert.equal(nextStep('renter', 'accepted', x)!.to, '#pay');
  assert.equal(nextStep('renter', 'new', { ...x, id: 'do' })!.to, '/account/id');
});
test('nothing ends without a next step for the renter: ask again, choose new days, or pay what is left', () => {
  for (const s of ['declined', 'cancelled', 'expired']) assert.equal(nextStep('renter', s, x)!.to, '#again', s);
  for (const s of ['offered', 'accepted']) { assert.equal(nextStep('renter', s, { ...x, past: true })!.to, '#again', s); assert.notEqual(nextStep('renter', s, x)!.to, '#again', s); }
  for (const s of ['confirmed', 'active', 'returned', 'closed']) { const n = nextStep('renter', s, { ...x, owed: true, deposit: true })!; assert.equal(n.to, '#owed', s); assert.doesNotMatch(n.title + n.body, /\$/, 'the list says how much'); }
  assert.equal(nextStep('renter', 'accepted', { ...x, sent: true })!.mine, false);
  assert.notEqual(nextStep('lister', 'active', { ...x, owed: true })?.to, '#owed');
});
test('an ID that runs out before the rental ends, and a refused deposit, come first', () => {
  const st = (s: string, short = false, ok = false) => idStep({ on: true, ok, short: short ? { rental_ends: '2027-01-06' } : null, current: { status: s } });
  assert.deepEqual([st('rejected'), st('pending'), st('approved', true, true), st('pending', true, true), st('approved', false, true), idStep(null)], ['do', 'wait', 'short', 'wait', null, null]);
  assert.equal(nextStep('renter', 'accepted', { ...x, id: 'short' })!.to, '/account/id');
  assert.equal(nextStep('renter', 'confirmed', { ...x, deposit: true })!.to, '#deposit');
  assert.notEqual(nextStep('lister', 'confirmed', { ...x, deposit: true })!.to, '#deposit');
});
test('quick days: weekends, the shortest rental, booked days and the first available day', () => {
  const wed = '2027-01-06', q = (o: Partial<Parameters<typeof quickDays>[0]> = {}) => quickDays({ today: wed, minDays: 1, from: null, booked: [], ...o });
  assert.deepEqual(q().map((d) => [d.label, d.start, d.end]), [['Tomorrow', '2027-01-07', '2027-01-07'], ['This weekend', '2027-01-09', '2027-01-10'], ['Next weekend', '2027-01-16', '2027-01-17'], ['A week', '2027-01-07', '2027-01-13']]);
  assert.equal(q({ minDays: 3 }).find((d) => d.label === 'This weekend')!.end, '2027-01-11');
  assert.deepEqual(q({ booked: [{ from: '2027-01-10', to: '2027-01-12' }] }).map((d) => d.label), ['Tomorrow', 'Next weekend']);
  assert.deepEqual(q({ from: '2027-01-12' }).map((d) => d.label), ['Next weekend']);
  assert.equal(quickDays({ today: '2027-01-10', minDays: 1, from: null, booked: [] }).find((d) => d.label === 'This weekend'), undefined);
});
