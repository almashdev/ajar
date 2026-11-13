import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRepo } from '../db/repo.ts';
import { postgresClient } from '../db/postgres.ts';
import { fakePayments } from './fake.ts';
import { captureHold, chargeCardOnFile, connectOnboarding, connectRefresh, createPayLink, holdCardOnFile, payLinkFacts, paymentsDb, releaseHold, runPayouts, settlePayLink } from './flows.ts';
import { paymentEventCalls } from './steps.ts';

// The flows end to end: the fake provider on one side, the real SQL of sql/payments.sql.tmpl on the other, through the
// real driver. Runs when KIT_TEST_PGURL points at a database that has the kit templates (npm run test:sql runs it
// against the database it just built); skipped otherwise.
const url = process.env.KIT_TEST_PGURL;
test('payments and payouts end to end on the fake provider', { skip: !url && 'KIT_TEST_PGURL is not set' }, async (t) => {
  const sql = await postgresClient(url!, { max: 2, onnotice: () => {} });
  try {
    const has = await sql.query<{ ok: boolean }>(`select to_regclass('app.payout') is not null as ok`);
    if (!has[0]!.ok) { t.skip('the database has no kit templates'); return; }
    const db = paymentsDb(createRepo(sql));
    const p = fakePayments();
    const run = randomUUID().slice(0, 8), ref = (n: string) => `FLOW-${run}-${n}`;
    const staff = randomUUID(), party = { id: randomUUID(), email: `guest-${run}@example.test`, name: 'Pat Lee' }, host = { id: randomUUID(), email: `host-${run}@example.test`, name: 'Host' };
    await sql.query(`insert into app.staff (id, email, name, role, owner) values ($1, $2, 'Flow Tester', 'ops', true)`, [staff, `flow-${run}@example.test`]);
    const one = async <T,>(text: string, params: unknown[] = []) => (await sql.query<T>(text, params))[0]!;

    // a charge by pay link: the token is not in the database, the charge is authorized then captured, the link is paid once
    const link = await createPayLink(p, db, { staffId: staff, reference: ref('1'), party, kind: 'charge', amountCents: 7500 });
    assert.equal((await one<{ n: string }>(`select count(*)::text as n from app.payment_request where token_sha256 = $1 or reference = $1`, [link.token])).n, '0');
    assert.equal(await payLinkFacts(db, 'not-a-token'), null);
    const facts = (await payLinkFacts(db, link.token))!;
    assert.deepEqual([facts.kind, Number(facts.amount_cents), facts.status, facts.intent_id], ['charge', 7500, 'open', link.intentId]);
    assert.equal((await settlePayLink(p, db, facts)).ok, false, 'not confirmed yet');
    await p.confirm(link.intentId, { number: '4000056655665556' });
    const refused = await settlePayLink(p, db, facts, { acceptFunding: ['credit'] });
    assert.deepEqual([refused.ok, (refused as { reason: string }).reason], [false, 'card_not_accepted']);
    assert.equal((await p.retrieveIntent(link.intentId)).status, 'canceled', 'the debit card was never charged');
    const again = (await payLinkFacts(db, link.token))!;
    assert.notEqual(again.intent_id, link.intentId);
    await p.confirm(again.intent_id!, { number: '4242424242424242', name: 'Pat Lee' });
    const paid = await settlePayLink(p, db, again, { acceptFunding: ['credit'] });
    assert.equal(paid.ok, true);
    assert.equal((await settlePayLink(p, db, again)).ok, true, 'the webhook settling it again is a repeat');
    const row = await one<{ status: string; captured_cents: string; n: string }>(`select max(status) as status, sum(captured_cents)::text as captured_cents, count(*)::text as n from app.payment where reference = $1`, [ref('1')]);
    assert.deepEqual([row.status, row.captured_cents, row.n], ['succeeded', '7500', '1']);
    const card = await one<{ customer_id: string; method_id: string; card_last4: string }>(`select customer_id, method_id, card_last4 from app.payment_customer where party_id = $1`, [party.id]);
    assert.equal(card.card_last4, '4242');
    const onFile = { customerId: card.customer_id, paymentMethodId: card.method_id };

    // one charge of the card on file for the balance and the fees; the same key again charges nothing more
    const c1 = await chargeCardOnFile(p, db, { reference: ref('1'), partyId: party.id, card: onFile, parts: [{ part: 'balance', openCents: 4000 }, { part: 'fees', openCents: 1000 }], description: 'Balance and fees', chargeKey: `${ref('1')}:balance` });
    const c2 = await chargeCardOnFile(p, db, { reference: ref('1'), partyId: party.id, card: onFile, parts: [{ part: 'balance', openCents: 4000 }, { part: 'fees', openCents: 1000 }], description: 'Balance and fees', chargeKey: `${ref('1')}:balance` });
    assert.equal(c1.ok && c2.ok && c1.paymentId === c2.paymentId, true);
    assert.equal(p.intents().filter((i) => i.amountCents === 5000).length, 1);
    assert.equal((await one<{ parts: string }>(`select string_agg(part || '=' || amount_cents, ',' order by part) as parts from app.payment_part where payment_id = $1`, [(c1 as { paymentId: string }).paymentId])).parts, 'balance=4000,fees=1000');
    p.offSessionDecline = 'Your card has insufficient funds.';
    const declined = await chargeCardOnFile(p, db, { reference: ref('1'), partyId: party.id, card: onFile, parts: [{ part: 'extra', openCents: 300 }], description: 'Extra', chargeKey: `${ref('1')}:extra` });
    assert.deepEqual([declined.ok, (declined as { message: string }).message], [false, 'Your card has insufficient funds.']);
    p.offSessionDecline = null;

    // a deposit hold on the card on file: extended, one per reference, captured in part, the second one voided
    const h = await holdCardOnFile(p, db, { reference: ref('1'), partyId: party.id, card: onFile, amountCents: 50000, extendedHold: true, holdKey: `${ref('1')}:deposit` });
    assert.equal(h.ok && h.extended, true);
    const h2 = await holdCardOnFile(p, db, { reference: ref('1'), partyId: party.id, card: onFile, amountCents: 50000, holdKey: `${ref('1')}:deposit-2` });
    assert.deepEqual([h2.ok, (h2 as { reason: string }).reason], [false, 'not_recorded']);
    assert.equal(p.intents().filter((i) => i.status === 'requires_capture').length, 1, 'the second authorization was voided: never two holds');
    const holdIntent = p.intents().find((i) => i.status === 'requires_capture')!;
    await captureHold(p, db, holdIntent.id, 12000);
    assert.deepEqual(await one(`select status, captured_cents::int as c from app.payment where intent_id = $1`, [holdIntent.id]), { status: 'succeeded', c: 12000 });
    const h3 = await holdCardOnFile(p, db, { reference: ref('2'), partyId: party.id, card: onFile, amountCents: 20000, holdKey: `${ref('2')}:deposit` });
    assert.equal(h3.ok, true);
    await releaseHold(p, db, p.intents().find((i) => i.status === 'requires_capture')!.id);
    assert.equal((await one<{ n: string }>(`select count(*)::text as n from app.payment where reference = $1 and status = 'released'`, [ref('2')])).n, '1');

    // Connect: onboarding, a payout held for its window, sent once, not sent again by a second tick
    const ob = await connectOnboarding(p, db, { party: host, refreshUrl: 'https://s.test/r', returnUrl: 'https://s.test/done' });
    assert.match(ob.url, /connect\.example\.test/);
    const source = (await one<{ id: string }>(`select id from app.payment where reference = $1 and kind = 'charge' and amount_cents = 7500`, [ref('1')])).id;
    const payout = await db.rpc<string>('payout_queue', { p: { party_id: host.id, reference: ref('1'), amount_cents: 6375, source_payment: source, hold: '3 days' } });
    assert.deepEqual(await runPayouts(p, db), { sent: 0, failed: 0, errors: [] }, 'inside the hold window nothing is sent');
    await sql.query(`update app.payout set eligible_at = now() - interval '1 minute' where id = $1`, [payout]);
    assert.equal((await runPayouts(p, db)).sent, 0, 'the account is not onboarded yet');
    await p.completeOnboarding(ob.accountId);
    assert.deepEqual(await connectRefresh(p, db, ob.accountId), { payoutsEnabled: true, currentlyDue: [] });
    p.balanceCents = 100;
    const short = await runPayouts(p, db);
    assert.deepEqual([short.sent, short.failed], [0, 1]); assert.match(short.errors[0]!.error, /insufficient available funds/);
    assert.equal((await one<{ status: string }>(`select status from app.payout where id = $1`, [payout])).status, 'pending');
    p.balanceCents = null;
    await sql.query(`update app.payout set eligible_at = now() - interval '1 minute' where id = $1`, [payout]);
    assert.equal((await runPayouts(p, db)).sent, 1);
    assert.equal((await runPayouts(p, db)).sent, 0);
    assert.deepEqual(p.transfers().map((x) => [x.amountCents, x.metadata.payout_id]), [[6375, payout]]);
    assert.equal((await one<{ status: string }>(`select status from app.payout where id = $1`, [payout])).status, 'sent');

    // a webhook's calls run as they are (objects reach SQL as jsonb objects)
    for (const c of paymentEventCalls({ type: 'charge.refunded', data: { object: { object: 'charge', id: 'ch_none', payment_intent: again.intent_id, amount_refunded: 7500 } } })) await db.rpc(c.fn, c.args);
    assert.equal((await one<{ r: string }>(`select refunded_cents::text as r from app.payment where id = $1`, [source])).r, '7500');
    assert.equal(await db.rpc('payment_event_once', { p_id: `evt_${run}`, p_type: 'x' }), true); assert.equal(await db.rpc('payment_event_once', { p_id: `evt_${run}`, p_type: 'x' }), false);
  } finally { await sql.end(); }
});
