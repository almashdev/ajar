// The words that follow the state (REQ-150, 0255): what the database says about a person decides what they read.
import test from 'node:test';
import assert from 'node:assert/strict';
import { renderEmail } from '../src/emails/templates.ts';
const mail = (code, data) => renderEmail(code, { first: 'Sam', ...data }, 'https://ajar.rent');

test('a lister who was approved reads that the listings are paused, a new one does not', () => {
  const was = mail('lister_declined', { was_approved: true, why: 'The licence ran out.' });
  assert.match(was.subject, /paused/); assert.match(was.text, /The licence ran out\./);
  assert.doesNotMatch(mail('lister_declined', { why: 'No match.' }).text, /paused/);
});
test('a payout by e-Transfer asks for nothing; one that cannot go asks for the bank account', () => {
  const choice = mail('lister_payout_bank_needed', { amount_cents: 7200, currency: 'CAD', needed: false }), must = mail('lister_payout_bank_needed', { amount_cents: 7200, currency: 'CAD', needed: true });
  assert.match(choice.text, /You do not have to do anything/); assert.doesNotMatch(choice.subject, /waiting/);
  assert.match(must.subject, /waiting/); assert.doesNotMatch(must.text, /e-Transfer/);
});
test('the follow-up of a quiet lead is an offer with an unsubscribe link', () => {
  const m = mail('lead_follow_up', { form: 'contact', unsubscribe: 'https://ajar.rent/unsubscribe?e=x&t=y' });
  assert.equal(m.category, 'marketing'); assert.match(m.text, /unsubscribe\?e=x/);
});
