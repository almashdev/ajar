import { test } from 'node:test';
import assert from 'node:assert/strict';
import { knownAnswer, rulesAgent, handoffFor, type BrandChat } from '@almash/kit/chat';
import { ESCALATE, FAQS, HOLD } from './topics.ts';

const brand: BrandChat = { brand: 'Ajar', about: 'the Ajar assistant', facts: () => '', allowed: () => ({ cents: [], percents: [] }), tools: {}, lead: async () => ({ ok: false }), escalate: ESCALATE, hold: HOLD, faqs: FAQS };
const hold = async (text: string) => handoffFor(await rulesAgent(brand, { history: [], text })).hold;

test('REQ-103: an insurance, damage or payment question gets a fixed answer at once', async () => {
  assert.match((await hold('does the renter need insurance for the kayak'))!, /card hold/);
  assert.match((await hold('the drill is broken and I am hurt'))!, /911/);
  assert.match((await hold('I was charged twice'))!, /check the payment/);
  assert.equal(await hold('can I speak to a manager'), undefined);
  for (const l of Object.values(HOLD)) assert.ok(!/\$\d|@|\d{3}[- ]\d{4}/.test(l!), 'no amount or contact in a fixed line');
});

test('a money question reads the answer of the side that asks: a lister or a renter', () => {
  const topic = (text: string) => knownAnswer(brand, { history: [], text })?.topic;
  for (const q of ['How much does it cost to list an item?', 'Is it free to list my drill?', 'What commission do you take?', 'how much can I make renting out my tent', 'Can I earn if I rent my camera out?', 'What are your listing fees?', 'Do you charge for listing items?']) assert.equal(topic(q), 'listing_cost', q);
  for (const q of ['How much does it cost?', 'How much is this listing?', 'What does the lister charge, what is the price?', 'How much to rent a tent?', 'how much is the item I saw in your list']) assert.equal(topic(q), 'pricing', q);
  for (const q of ['Is there a deposit?', 'how do deposits work?', 'Do I pay a deposit']) assert.equal(topic(q), 'deposit', q);
  assert.equal(topic('how does it work'), 'how'); assert.equal(topic('can I cancel'), 'cancel');
  assert.match(knownAnswer(brand, { history: [], text: 'How much does it cost to list an item?' })!.reply, /Listing an item is free.*\/list-your-items/);
});
