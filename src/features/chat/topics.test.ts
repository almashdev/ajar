import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rulesAgent, handoffFor, type BrandChat } from '@almash/kit/chat';
import { ESCALATE, HOLD } from './topics.ts';

const brand: BrandChat = { brand: 'Ajar', about: 'the Ajar assistant', facts: () => '', allowed: () => ({ cents: [], percents: [] }), tools: {}, lead: async () => ({ ok: false }), escalate: ESCALATE, hold: HOLD };
const hold = async (text: string) => handoffFor(await rulesAgent(brand, { history: [], text })).hold;

test('REQ-103: an insurance, damage or payment question gets a fixed answer at once', async () => {
  assert.match((await hold('does the renter need insurance for the kayak'))!, /card hold/);
  assert.match((await hold('the drill is broken and I am hurt'))!, /911/);
  assert.match((await hold('I was charged twice'))!, /check the payment/);
  assert.equal(await hold('can I speak to a manager'), undefined);
  for (const l of Object.values(HOLD)) assert.ok(!/\$\d|@|\d{3}[- ]\d{4}/.test(l!), 'no amount or contact in a fixed line');
});
