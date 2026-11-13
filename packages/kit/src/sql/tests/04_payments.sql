-- kit/payments: the ledger, holds, pay links, manual payments within role limits, unlinked payments, refunds.
select test.suite('kit payments');
select test.mk_staff('PayAdmin', 'admin'), test.mk_staff('PayClerk', 'clerk'), test.mk_staff('PayOwner', 'staff', true), test.mk_staff('PayOps', 'ops');
create temp table pv (k text primary key, v text);
grant all on pv to public;
create function pg_temp.intent(p_id text, p_status text, p_amount bigint, p_extra jsonb default '{}'::jsonb) returns jsonb language sql as
  $$ select jsonb_build_object('id', p_id, 'status', p_status, 'amount', p_amount, 'customer_id', 'cus_1', 'method_id', 'pm_1',
       'card', jsonb_build_object('brand', 'visa', 'last4', '4242', 'exp_month', 12, 'exp_year', 2034, 'funding', 'credit')) || p_extra $$;

set role service_role;
select test.throws('the server role cannot write the ledger directly', $$insert into app.payment (reference, kind, status, amount_cents) values ('X', 'charge', 'succeeded', 100)$$, 'permission denied');
reset role;
set role service_role;
select test.throws('nor change a payout', $$update app.payout set status = 'sent'$$, 'permission denied');
reset role;

-- events are applied once
select test.eq('an event is new the first time', app.payment_event_once('evt_1', 'payment_intent.succeeded'), true);
select test.eq('and a repeat the second', app.payment_event_once('evt_1', 'payment_intent.succeeded'), false);

-- a charge: pending, then succeeded; the card on file is kept; a late "processing" does not undo it
insert into pv select 'charge', app.payment_record(jsonb_build_object('reference', 'ORD-1', 'party_id', test.id('party:a'), 'kind', 'charge', 'intent', pg_temp.intent('pi_1', 'requires_payment_method', 5000),
  'parts', jsonb_build_array(jsonb_build_object('part', 'balance', 'amount_cents', 4000), jsonb_build_object('part', 'fees', 'amount_cents', 1000))))::text;
select test.eq('a new intent is pending', (select status from app.payment where intent_id = 'pi_1'), 'pending');
select test.eq('the same intent again is the same row', app.payment_record(jsonb_build_object('reference', 'ORD-1', 'kind', 'charge', 'intent', pg_temp.intent('pi_1', 'succeeded', 5000, '{"amount_received": 5000, "charge_id": "ch_1"}')))::text, (select v from pv where k = 'charge'));
select test.eq('it succeeded with the amount taken', (select status || ':' || captured_cents from app.payment where intent_id = 'pi_1'), 'succeeded:5000');
select app.payment_record(jsonb_build_object('reference', 'ORD-1', 'kind', 'charge', 'intent', pg_temp.intent('pi_1', 'processing', 5000)));
select test.eq('a late event does not take it backwards', (select status from app.payment where intent_id = 'pi_1'), 'succeeded');
select test.eq('one charge is split across its parts, written once', (select string_agg(part || '=' || amount_cents, ',' order by part) from app.payment_part), 'balance=4000,fees=1000');
select test.eq('the card on file is kept, never its number', (select customer_id || ' ' || method_id || ' ' || card_brand || ' ' || card_last4 from app.payment_customer where party_id = test.id('party:a')), 'cus_1 pm_1 visa 4242');
select test.throws('parts must add up to the charge', $$select app.payment_record(jsonb_build_object('reference', 'ORD-2', 'kind', 'charge', 'intent', pg_temp.intent('pi_2', 'succeeded', 5000), 'parts', '[{"part": "a", "amount_cents": 1}]'::jsonb))$$, 'add up');
select test.throws('an intent cannot move to another reference', $$select app.payment_record(jsonb_build_object('reference', 'ORD-9', 'kind', 'charge', 'intent', pg_temp.intent('pi_1', 'succeeded', 5000)))$$, 'another record');
select test.throws('a payment needs a known kind', $$select app.payment_record(jsonb_build_object('reference', 'ORD-1', 'kind', 'gift', 'intent', pg_temp.intent('pi_3', 'succeeded', 1)))$$, 'charge, a hold');

-- a hold: authorized with its expiry, one per reference, captured in part or released
select app.payment_record(jsonb_build_object('reference', 'ORD-1', 'kind', 'hold', 'intent', pg_temp.intent('pi_h1', 'requires_capture', 50000, jsonb_build_object('capture_before', now() + interval '30 days', 'extended', true))));
select test.eq('a hold is authorized, extended, with the processor''s expiry', (select status || ':' || extended || ':' || (capture_before > now() + interval '29 days') from app.payment where intent_id = 'pi_h1'), 'authorized:true:true');
select test.throws('a second hold for the same reference is refused', $$select app.payment_record(jsonb_build_object('reference', 'ORD-1', 'kind', 'hold', 'intent', pg_temp.intent('pi_h2', 'requires_capture', 50000)))$$, 'already been taken');
select test.eq('the refused hold left no row behind as authorized', (select count(*) from app.payment where kind = 'hold' and status = 'authorized'), 1::bigint);
select app.payment_record(jsonb_build_object('reference', 'ORD-7', 'kind', 'hold', 'intent', pg_temp.intent('pi_h7', 'requires_capture', 100)));
select test.eq('a hold without an expiry from the processor gets 7 days', (select capture_before between now() + interval '6 days' and now() + interval '8 days' from app.payment where intent_id = 'pi_h7'), true);
select test.eq('holds that lapse soon are listed', jsonb_array_length(app.holds_expiring('8 days')), 1);
select test.throws('a capture cannot be more than the hold', $$select app.hold_captured('pi_h1', 50001)$$, 'no more than the hold');
select test.lives('a hold is captured in part', $$select app.hold_captured('pi_h1', 12000)$$);
select test.eq('the rest is released', (select status || ':' || captured_cents || ':' || (capture_before is null) from app.payment where intent_id = 'pi_h1'), 'succeeded:12000:true');
select test.lives('capturing again is a repeat', $$select app.hold_captured('pi_h1', 12000)$$);
select test.throws('a captured hold cannot be released', $$select app.hold_released('pi_h1')$$, 'Refund it');
select test.lives('a hold in place is released', $$select app.hold_released('pi_h7')$$);
select test.eq('and reads released', (select status from app.payment where intent_id = 'pi_h7'), 'released');
select test.lives('after a release a new hold may be taken', $$select app.payment_record(jsonb_build_object('reference', 'ORD-7', 'kind', 'hold', 'intent', pg_temp.intent('pi_h8', 'requires_capture', 100)))$$);

-- refunds never pass what was taken
select test.lives('a refund is recorded', $$select app.refund_event('{"refund_id": "re_1", "status": "succeeded", "amount": 2000, "intent_id": "pi_1"}')$$);
select test.lives('the same refund again changes nothing', $$select app.refund_event('{"refund_id": "re_1", "status": "succeeded", "amount": 2000, "intent_id": "pi_1"}')$$);
select test.eq('the payment shows what was refunded', (select refunded_cents from app.payment where intent_id = 'pi_1'), 2000::bigint);
select test.throws('refunds cannot be more than what was taken', $$select app.refund_event('{"refund_id": "re_2", "status": "succeeded", "amount": 3001, "intent_id": "pi_1"}')$$, 'cannot be more');
select test.eq('the refused refund left nothing', (select count(*) from app.payment where kind = 'refund'), 1::bigint);
select test.lives('a running total adds only what is missing', $$select app.refund_event('{"refund_id": "ch_1:5000", "status": "succeeded", "amount": 5000, "charge_id": "ch_1", "total": true}')$$);
select test.eq('now refunded in full', (select refunded_cents from app.payment where intent_id = 'pi_1'), 5000::bigint);
select test.eq('a refund of an unknown payment is ignored', app.refund_event('{"refund_id": "re_x", "status": "succeeded", "amount": 5, "intent_id": "pi_unknown"}'), null::uuid);
select test.lives('a dispute marks the payment', $$select app.dispute_event('{"dispute_id": "dp_1", "status": "needs_response", "amount": 5000, "intent_id": "pi_1"}')$$);
select test.eq('disputed', (select disputed from app.payment where intent_id = 'pi_1'), true);

-- pay links
insert into pv select 'link', app.payreq_create(test.id('staff:PayClerk'), jsonb_build_object('token_sha256', repeat('a', 64), 'reference', 'ORD-5', 'party_id', test.id('party:b'), 'kind', 'charge', 'amount_cents', 7500))::text;
select test.throws('a link needs an amount', $$select app.payreq_create(test.id('staff:PayClerk'), jsonb_build_object('token_sha256', repeat('b', 64), 'reference', 'ORD-5', 'kind', 'charge', 'amount_cents', 0))$$, 'above zero');
select test.throws('only staff make links', $$select app.payreq_create(test.id('staff:Nobody'), jsonb_build_object('token_sha256', repeat('b', 64), 'reference', 'ORD-5', 'kind', 'charge', 'amount_cents', 5))$$, 'do not have access');
select test.throws('no hold link while a hold is in place', $$select app.payreq_create(test.id('staff:PayClerk'), jsonb_build_object('token_sha256', repeat('c', 64), 'reference', 'ORD-7', 'kind', 'hold', 'amount_cents', 100))$$, 'already been taken');
select test.eq('an unknown token finds nothing', app.payreq_facts(repeat('f', 64)), null::jsonb);
select test.eq('the pay page reads the link by its token hash', app.payreq_facts(repeat('a', 64)) ->> 'amount_cents', '7500');
select test.eq('the token itself is not stored', (select count(*) from app.payment_request where token_sha256 !~ '^[0-9a-f]{64}$'), 0::bigint);
select test.ok('opening is recorded', (select opened_at is not null from app.payment_request where token_sha256 = repeat('a', 64)));
select app.payreq_attach((select v::uuid from pv where k = 'link'), 'pi_l1');
select test.eq('another intent does not settle the link', app.payreq_settle((select v::uuid from pv where k = 'link'), pg_temp.intent('pi_other', 'succeeded', 7500)) ->> 'reason', 'other_intent');
select test.eq('another amount does not settle the link', app.payreq_settle((select v::uuid from pv where k = 'link'), pg_temp.intent('pi_l1', 'succeeded', 100)) ->> 'reason', 'amount');
select test.eq('an unconfirmed intent does not settle the link', app.payreq_settle((select v::uuid from pv where k = 'link'), pg_temp.intent('pi_l1', 'requires_payment_method', 7500)) ->> 'reason', 'not_confirmed');
select test.eq('a declined card is recorded and the link stays open', app.payreq_settle((select v::uuid from pv where k = 'link'), pg_temp.intent('pi_l1', 'requires_payment_method', 7500, '{"error": "Your card was declined."}')) ->> 'reason', 'declined');
select test.eq('the decline is on the payment', (select status || ':' || error from app.payment where intent_id = 'pi_l1'), 'failed:Your card was declined.');
select test.eq('a paid intent settles it', app.payreq_settle((select v::uuid from pv where k = 'link'), pg_temp.intent('pi_l1', 'succeeded', 7500)) ->> 'ok', 'true');
select test.eq('settling again is a repeat', app.payreq_settle((select v::uuid from pv where k = 'link'), pg_temp.intent('pi_l1', 'succeeded', 7500)) ->> 'repeat', 'true');
select test.eq('one payment for the link', (select count(*) || ':' || max(status) from app.payment where intent_id = 'pi_l1'), '1:succeeded');
select test.throws('a paid link takes no new intent', $$select app.payreq_attach((select v::uuid from pv where k = 'link'), 'pi_l2')$$, 'not open');
-- an expired link
select app.payreq_create(test.id('staff:PayClerk'), jsonb_build_object('token_sha256', repeat('d', 64), 'reference', 'ORD-6', 'kind', 'setup', 'expires_in', '-1 minute'));
select test.eq('a link past its time reads expired', app.payreq_facts(repeat('d', 64)) ->> 'status', 'expired');
select test.eq('and cannot be settled', app.payreq_settle((select id from app.payment_request where token_sha256 = repeat('d', 64)), pg_temp.intent('seti_1', 'succeeded', 0)) ->> 'reason', 'expired');

-- manual payments within role limits (no row: the role cannot record at all)
select test.throws('a role with no limit cannot record a payment', $$select app.manual_payment_record(test.id('staff:PayClerk'), '{"reference": "ORD-1", "amount_cents": 100, "method": "cash"}')$$, 'cannot record payments');
select test.throws('only an administrator sets limits', $$select app.manual_payment_limit_set(test.id('staff:PayClerk'), 'clerk', 100000)$$, 'administrators');
select app.manual_payment_limit_set(test.id('staff:PayAdmin'), 'clerk', 20000);
select test.lives('within the limit it is recorded', $$select app.manual_payment_record(test.id('staff:PayClerk'), '{"reference": "ORD-1", "amount_cents": 20000, "method": "cash", "note": "paid at the desk"}')$$);
select test.throws('above the limit it is refused, with the limit in words', $$select app.manual_payment_record(test.id('staff:PayClerk'), '{"reference": "ORD-1", "amount_cents": 20001, "method": "cash"}')$$, 'up to $200.00');
select test.lives('an owner has no limit', $$select app.manual_payment_record(test.id('staff:PayOwner'), '{"reference": "ORD-1", "amount_cents": 990000, "method": "etransfer"}')$$);
select test.throws('a card is not a manual method', $$select app.manual_payment_record(test.id('staff:PayOwner'), '{"reference": "ORD-1", "amount_cents": 5, "method": "card"}')$$, 'how the payment was made');
select test.eq('each manual payment is in the audit log', (select count(*) from app.audit_log where action = 'payment.manual'), 2::bigint);

-- processor payments the site does not know
select test.eq('an unknown paid intent is listed as unlinked', app.payment_intent_event('{"id": "pi_dash", "status": "succeeded", "amount": 3300, "description": "Taken in the dashboard"}') ->> 'unlinked', 'true');
select test.eq('an unknown unpaid intent is not', app.payment_intent_event('{"id": "pi_noise", "status": "requires_payment_method", "amount": 3300}') ->> 'known', 'false');
select test.eq('the list has it', jsonb_array_length(app.payment_unlinked_list()), 1);
select test.lives('staff link it to a reference', $$select app.payment_unlinked_resolve(test.id('staff:PayClerk'), 'pi_dash', 'ORD-8')$$);
select test.eq('it is now a payment of that reference', (select reference || ':' || status || ':' || amount_cents from app.payment where intent_id = 'pi_dash'), 'ORD-8:succeeded:3300');
select test.eq('and off the list', jsonb_array_length(app.payment_unlinked_list()), 0);
select test.throws('it cannot be dealt with twice', $$select app.payment_unlinked_resolve(test.id('staff:PayClerk'), 'pi_dash', 'ORD-9')$$, 'already dealt with');
select test.eq('a known intent''s webhook is known', app.payment_intent_event('{"id": "pi_h8", "status": "canceled", "amount": 100}') ->> 'known', 'true');
select test.eq('and updates its payment', (select status from app.payment where intent_id = 'pi_h8'), 'released');
select test.eq('a card kept for one person is not moved to another by a later payment', (select count(*) from app.payment_customer where customer_id = 'cus_1'), 1::bigint);

select test.suite('kit payouts');
-- Connect accounts
select test.eq('an account the site did not make is not kept', app.connect_account_sync('{"account_id": "acct_stray", "payouts_enabled": true}'), null::uuid);
select app.connect_account_sync(jsonb_build_object('account_id', 'acct_1', 'party_id', test.id('party:host'), 'payouts_enabled', false, 'currently_due', '["external_account"]'::jsonb));
select app.connect_account_sync(jsonb_build_object('account_id', 'acct_2', 'party_id', test.id('party:host2'), 'payouts_enabled', true));
select test.throws('one payout account per person', $$select app.connect_account_sync(jsonb_build_object('account_id', 'acct_9', 'party_id', test.id('party:host')))$$, 'another payout account');
-- a paid source payment
select app.payment_record(jsonb_build_object('reference', 'BK-1', 'kind', 'charge', 'intent', pg_temp.intent('pi_bk1', 'succeeded', 10000, '{"amount_received": 10000, "charge_id": "ch_bk1"}')));
insert into pv select 'po', app.payout_queue(jsonb_build_object('party_id', test.id('party:host'), 'reference', 'BK-1', 'amount_cents', 8500, 'source_payment', (select id from app.payment where intent_id = 'pi_bk1'), 'hold', '3 days'))::text;
select test.eq('the same payout again is the same row', app.payout_queue(jsonb_build_object('party_id', test.id('party:host'), 'reference', 'BK-1', 'amount_cents', 8500))::text, (select v from pv where k = 'po'));
select test.throws('another amount for the same reference is refused', $$select app.payout_queue(jsonb_build_object('party_id', test.id('party:host'), 'reference', 'BK-1', 'amount_cents', 9000))$$, 'another amount');
select test.eq('nothing is claimed inside the hold window', jsonb_array_length(app.payout_claim(10)), 0);
update app.payout set eligible_at = now() - interval '1 minute';
select test.eq('nothing is claimed while the account cannot be paid', jsonb_array_length(app.payout_claim(10)), 0);
select app.connect_account_sync('{"account_id": "acct_1", "payouts_enabled": true, "charges_enabled": true, "details_submitted": true}');
insert into pv select 'claim', app.payout_claim(10)::text;
select test.eq('after the window, with the account ready, it is claimed with its key and account',
  (select (v::jsonb -> 0 ->> 'account_id') || ' ' || (v::jsonb -> 0 ->> 'idempotency_key' = 'payout:' || (select v from pv where k = 'po')) || ' ' || (v::jsonb -> 0 ->> 'source_charge_id') from pv where k = 'claim'), 'acct_1 true ch_bk1');
select test.eq('a second tick does not claim it again', jsonb_array_length(app.payout_claim(10)), 0);
select test.eq('a failed try goes back to the queue', app.payout_failed((select v::uuid from pv where k = 'po'), 'balance_insufficient'), 'pending');
select test.eq('not before an hour has passed', jsonb_array_length(app.payout_claim(10)), 0);
update app.payout set eligible_at = now() - interval '1 minute';
select test.eq('then it is claimed again', jsonb_array_length(app.payout_claim(10)), 1);
select test.lives('and marked sent with its transfer', $$select app.payout_sent((select v::uuid from pv where k = 'po'), 'tr_1')$$);
select test.lives('marking it sent again is a repeat', $$select app.payout_sent((select v::uuid from pv where k = 'po'), 'tr_1')$$);
select test.throws('but not with another transfer', $$select app.payout_sent((select v::uuid from pv where k = 'po'), 'tr_2')$$, 'not being sent');
select test.eq('sent once', (select status || ':' || transfer_id || ':' || attempts from app.payout where id = (select v::uuid from pv where k = 'po')), 'sent:tr_1:2');
select test.throws('a sent payout cannot be cancelled', $$select app.payout_cancel(test.id('staff:PayAdmin'), (select v::uuid from pv where k = 'po'), 'x')$$, 'Reverse its transfer');
select test.lives('a reversal is recorded from the webhook', $$select app.payout_transfer_event('{"transfer_id": "tr_1", "amount_reversed": 8500, "reversed": true}')$$);
select test.eq('reversed', (select status || ':' || reversed_cents from app.payout where transfer_id = 'tr_1'), 'reversed:8500');

-- a refunded or disputed source payment is not paid out; staff can hold one
select app.payment_record(jsonb_build_object('reference', 'BK-2', 'kind', 'charge', 'intent', pg_temp.intent('pi_bk2', 'succeeded', 10000, '{"amount_received": 10000}')));
select app.payout_queue(jsonb_build_object('party_id', test.id('party:host2'), 'reference', 'BK-2', 'amount_cents', 8000, 'source_payment', (select id from app.payment where intent_id = 'pi_bk2'), 'eligible_at', now() - interval '1 hour'));
select app.payout_queue(jsonb_build_object('party_id', test.id('party:host2'), 'reference', 'BK-3', 'amount_cents', 100, 'eligible_at', now() - interval '1 hour'));
select app.refund_event('{"refund_id": "re_bk2", "status": "succeeded", "amount": 10000, "intent_id": "pi_bk2"}');
select test.throws('only operations staff hold a payout', $$select app.payout_hold(test.id('staff:PayClerk'), (select id from app.payout where reference = 'BK-3'), true, 'complaint')$$, 'operations staff');
select test.lives('operations hold a payout', $$select app.payout_hold(test.id('staff:PayOps'), (select id from app.payout where reference = 'BK-3'), true, 'complaint')$$);
select test.eq('neither the refunded one nor the held one is claimed', jsonb_array_length(app.payout_claim(10)), 0);
select app.payout_hold(test.id('staff:PayOps'), (select id from app.payout where reference = 'BK-3'), false);
select test.eq('released, it is claimed', app.payout_claim(10) -> 0 ->> 'reference', 'BK-3');
select test.eq('a failed try goes back to the queue again', (select app.payout_failed(id, 'e') from app.payout where reference = 'BK-3'), 'pending');
update app.payout set attempts = 5, status = 'sending' where reference = 'BK-3';
select test.eq('after the fifth try it stops for staff', app.payout_failed((select id from app.payout where reference = 'BK-3'), 'still failing'), 'failed');
select test.lives('an administrator cancels what is no longer owed', $$select app.payout_cancel(test.id('staff:PayAdmin'), (select id from app.payout where reference = 'BK-2'), 'refunded in full')$$);
select app.payout_queue(jsonb_build_object('party_id', test.id('party:host2'), 'reference', 'BK-4', 'amount_cents', 700, 'eligible_at', now() - interval '1 hour'));
select test.eq('one more is claimed', jsonb_array_length(app.payout_claim(10)), 1);
select app.payout_transfer_event(jsonb_build_object('transfer_id', 'tr_4', 'amount_reversed', 0, 'payout_id', (select id from app.payout where reference = 'BK-4')));
select test.eq('a webhook that arrives before the tick wrote the transfer still marks it sent', (select status || ':' || transfer_id from app.payout where reference = 'BK-4'), 'sent:tr_4');
