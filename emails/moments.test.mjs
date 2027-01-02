// The words that follow the state (REQ-150, 0264): what the database says about a person decides what they read.
import test from 'node:test';
import assert from 'node:assert/strict';
import { renderEmail } from '../src/emails/templates.ts';
import { problemLead } from '../src/features/rentals/problem.ts';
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
// 0279: what is said about a deposit and a return follows the rental
import { needsFacts, withFacts } from '../src/emails/facts.ts';
const ID = '00000000-0000-4000-8000-000000000001', R = { id: ID, number: 'AJ-1', title: 'Drill', currency: 'CAD', amount_cents: 5000, end_date: '2027-01-08' };
const told = (code, data, facts, off = false) => mail(code, withFacts(code, { ...R, ...data }, facts, off)).text;
const facts = (held_cents) => ({ end_date: '2027-01-08', back_by: 'Jan 8, 6:00 p.m.', agreed: false, held_cents });
test('a deposit is named only when one is held', () => {
  for (const [code, data] of [['lister_claim_decided', { approved: true, reason: 'Seen.' }], ['renter_claim_closed', {}], ['renter_charge_approved', { claim_number: 'C1', kind_label: 'Cleaning', reason: 'Seen.', deposit_cents: 20000 }], ['renter_late_return_first', {}], ['renter_late_return_final', {}]]) {
    assert.ok(needsFacts(code, { ...R, ...data }), code);
    assert.match(told(code, data, facts(20000)), /deposit hold/i, code);
    assert.doesNotMatch(told(code, data, facts(0)).replace('No deposit is held', ''), /deposit/i, code);
    assert.doesNotMatch(told(code, data, null).replace('No deposit is held', ''), /deposit/i, code);
  }
  assert.match(told('renter_payment_receipt', { deposit_cents: 20000 }, facts(0)), /deposit hold of \$200 is placed/);
  assert.match(told('renter_payment_receipt', { deposit_cents: 20000 }, facts(0), true), /No deposit is held on your card/);
});
test('an email says the time an item is due back, with one full stop', () => {
  for (const code of ['rental_return_due', 'renter_late_return_first', 'lister_late_return']) { const t = told(code, {}, facts(0)); assert.match(t, /due back by Jan 8, 6:00 p\.m\. /, code); assert.doesNotMatch(t, /\.\./, code); }
  assert.match(told('renter_payment_receipt', {}, facts(0)), /Jan 8, 6:00 p\.m\./);
  assert.doesNotMatch(told('renter_payment_receipt', { end_date: '2027-01-06' }, facts(0)), /6:00/); // other days than the rental has now: no time
});
test('extra days: to pay, paid, and not paid each have their own words', () => {
  const x = { old_end: '2099-01-08', new_end: '2099-01-10', days: 2, total_cents: 11300, lister_earnings_cents: 9000, pay_by: '2099-01-07T17:00:00Z', answer_hours: 12 };
  const pay = mail('renter_extension_payment', { ...R, ...x }); assert.match(pay.html, new RegExp(`requests/${ID}#owed`)); assert.match(pay.text, /\$113/); assert.match(pay.text, /Nothing is charged by itself/);
  assert.match(mail('lister_extension_booked', { ...R, ...x }).text, /only when the renter has paid/); assert.match(mail('lister_extension_booked', { ...R, ...x, paid: true }).text, /the renter has paid/);
  assert.match(mail('renter_extension_declined', { ...R, ...x, lapsed: true, unpaid: true }).text, /did not get a payment/); assert.doesNotMatch(mail('renter_extension_declined', { ...R, ...x, lapsed: true, unpaid: true }).text, /the lister/);
  const no = mail('renter_extension_declined', { ...R, ...x, lapsed: true, unpaid: true }).text; assert.match(no, /Nothing was charged/); assert.match(no, /late days can be charged/); assert.doesNotMatch(no, /do not owe|e-Transfer/);
  assert.match(mail('renter_extension_declined', { ...R, ...x, unpaid: true, sent: true }).text, /Did you send an e-Transfer/);
  const again = { ...R, reference: 'AJE-1', amount_cents: 11300, reason: 'The bank sent it back.', path: '/account' };
  assert.match(mail('renter_etransfer_declined', { ...again, pay_by: x.pay_by }).text, /Pay by[\s\S]*the extra days go back/); assert.doesNotMatch(mail('renter_etransfer_declined', again).text, /Pay by|extra days/);
});
test('a problem between two people who blocked each other: our team is not told to pass it on', () => {
  const x = { kind: 'broken', kind_label: 'It does not work' };
  assert.match(mail('staff_rental_incident', { ...R, ...x }).text, /then tell the lister/); assert.match(mail('staff_rental_incident', { ...R, ...x, team_only: true }).text, /the lister has not seen this report/);
  assert.match(problemLead(false), /the lister sees what you write/); assert.match(problemLead(true), /Only our team sees/);
});
test('a new device is not a changed password', () => {
  const m = mail('account_security_notice', { what: 'device', device: 'Chrome on Windows', at: '2027-01-01T15:00:00Z' });
  assert.match(m.subject, /New sign-in/); assert.match(m.text, /Chrome on Windows/); assert.doesNotMatch(m.text, /was just changed/);
  assert.match(mail('account_security_notice', { at: '2027-01-01T15:00:00Z' }).subject, /password was changed/);
});

// 0291: a change to a booked rental that waits for a yes
test('a proposed change says what it does, until when, and how it ended', () => {
  const x = { ...R, by: 'lister', old_start: '2027-01-05', old_end: '2027-01-08', start_date: '2027-01-05', end_date: '2027-01-10', old_cents: 10000, new_cents: 15000, expires_at: '2027-01-04T17:00:00Z', note: 'I need it on Friday.' };
  const asked = mail('renter_change_asked', x); assert.match(asked.subject, /The lister asks for a change/); assert.match(asked.text, /Nothing changes until you say yes/); assert.match(asked.text, /\$50 more/); assert.match(asked.text, /I need it on Friday/); assert.match(asked.html, new RegExp(`requests/${ID}#change`));
  assert.match(mail('renter_change_asked', { ...x, new_cents: 8000 }).text, /checks the refund/); assert.match(mail('renter_change_asked', { ...x, again: true }).subject, /Still waiting/);
  const lister = mail('lister_change_asked', { ...x, by: 'renter' }); assert.match(lister.text, /You would keep/); assert.doesNotMatch(lister.text, /total/i);
  assert.match(mail('renter_change_ended', { ...x, how: 'declined', mine: true }).text, /the lister did not agree/); assert.match(mail('lister_change_ended', { ...x, how: 'withdrawn', mine: false }).text, /taken back/);
  assert.match(mail('renter_change_ended', { ...x, how: 'expired', mine: true }).text, /did not answer/); assert.match(mail('lister_change_ended', { ...x, how: 'expired', mine: false }).text, /has passed/);
  const gone = mail('renter_change_ended', { ...x, how: 'ended', mine: true }); assert.match(gone.text, /changed before the lister answered you/); assert.doesNotMatch(gone.subject + gone.text, /stays as it is|as booked/);
  const offer = mail('lister_price_changed', { ...x, offer: true, lister_earnings_cents: 9000, old_earnings_cents: 9000 }); assert.match(offer.subject, /We sent an offer/); assert.match(offer.text, /when the renter accepts and pays/); assert.doesNotMatch(offer.text, /kept before/i);
  assert.match(mail('lister_price_changed', { ...x, agreed: true, lister_earnings_cents: 9000, old_earnings_cents: 9000 }).text, /as you and the renter agreed/);
});
// 0299: a held deposit on an invoice, and a greeting for a lister
test('an invoice says what the deposit paid, what is left and what went back', () => {
  const d = { number: 'AJV-1', total_cents: 33900, currency: 'CAD', due_on: '2027-01-20', path: '/invoice/x', rental: 'AJ-1' };
  const part = mail('invoice_sent', { ...d, deposit_cents: 20000, left_cents: 13900, rest_cents: 0 }).text, all = mail('invoice_sent', { ...d, deposit_cents: 33900, left_cents: 0, rest_cents: 16100 }).text;
  assert.match(part, /\$200/); assert.match(part, /\$139/); assert.doesNotMatch(part, /hold go/);
  assert.match(all, /nothing left to pay/); assert.match(all, /\$161/); assert.doesNotMatch(all, /Pay by/);
  assert.doesNotMatch(mail('invoice_sent', d).text, /deposit/);
});
test('a lister gets the words of a holiday and nothing to buy', () => {
  const d = { greeting: 'Happy holidays', hello: 'Hi Sam,', greeting_text: 'Enjoy the days off.', unsubscribe: 'https://ajar.rent/unsubscribe?e=x&t=y' };
  assert.match(mail('holiday_greeting', d).text, /Visit Ajar/); assert.doesNotMatch(mail('holiday_greeting', { ...d, partner: true }).text, /Visit Ajar/);
});
