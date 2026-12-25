import { test } from 'node:test';
import assert from 'node:assert/strict';
import { minutesWord, nextLine, offerWord, STATE, STEP, stepWord, TO_ME, type Chain } from './leads.ts';
import { inviteBlock } from './staff.ts';

const STATUSES = ['waiting', 'talking', 'answered', 'passed', 'declined', 'taken', 'stopped'];
test('every status of an ask has words on both sides', () => { for (const s of STATUSES) { assert.ok(STEP[s], s); assert.ok(TO_ME[s], s); } });
test('a shop that has not joined never reads as if it had the request', () => {
  assert.match(stepWord({ status: 'waiting', joined: false }), /our team contacts it/);
  assert.equal(stepWord({ status: 'answered', joined: false }), STEP.answered);
});
test('answer time, offers and the next line', () => {
  assert.equal(minutesWord(null), 'No answers yet'); assert.equal(minutesWord(1), '1 minute'); assert.equal(minutesWord(180), '3 hours'); assert.equal(minutesWord(4320), '3 days');
  assert.match(offerWord({ offer_cents: 7000, offer_start: null, offer_end: null, currency: 'CAD' }), /70.*for all the days/);
  const c = { state: 'asking', passing: true, stopped: false, steps: [{ joined: true }] } as unknown as Chain, alone = { ...c, steps: [{ joined: false }] } as unknown as Chain;
  assert.match(nextLine(c)!, /first yes wins/); assert.equal(nextLine({ ...c, passing: false }), null); assert.ok(STATE.price);
  assert.match(nextLine(alone)!, /our team contacts the shop/, 'a shop that has not joined was not asked');
  assert.doesNotMatch(nextLine({ ...alone, state: 'ended' })!, /asked/);
});
test('the invitations say what is still missing', () => {
  const set = { address: '100 Sample Street, Toronto', contact: 'ask@example.test', reports: true, ready: 1, sent: 0 };
  assert.match(inviteBlock({ ...set, contact: '' })!, /questions/); assert.match(inviteBlock({ ...set, reports: false })!, /complaint reports/);
  assert.match(inviteBlock({ ...set, address: '', ready: 5 })!, /mailing address/);
  assert.match(inviteBlock({ ...set, ready: 0 })!, /no shop is ready/);
  assert.equal(inviteBlock(set), null);
});
