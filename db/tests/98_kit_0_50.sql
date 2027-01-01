-- 0128: payouts, webhook events, refused cards, a waiting chat, a new academy section and the caller's company, on this
-- site's own tables (REQ-112). The kit tests every case (src/sql/tests/30 to 37); these are the ones that touch this site.
select test.suite('98 kit 0.50');
select test.mk_staff('K5 Adm', 'admin') as adm \gset
select test.mk_staff('K5 Fin', 'finance') as fin \gset
select test.mk_staff('K5 Mkt', 'marketing') as mkt \gset
select test.mk_staff('K5 Sup', 'support') as sup \gset

-- payouts: what fits in the wallet goes, a refund behind one stops it and is told, a failed transfer gets a new request id
select app.api('account_register', '{"email": "k5lister@example.test", "name": "Kay Five", "password_hash": "x"}') ->> 'id' as pl \gset
update app.account set email_verified_at = now() where id = :'pl';
select app.api('bank_save', jsonb_build_object('account_id', :'pl', 'account_holder', 'Kay Five', 'institution_no', '004', 'transit_no', '12345', 'account_no', 'v1.aaa.bbb', 'account_last4', '4567'));
select app.door(:'adm', 'aal2', 'admin_do', 'payout_bank_verify', jsonb_build_object('id', (select id from app.payout_bank where party_id = :'pl')));
insert into app.payment (id, reference, kind, status, amount_cents, captured_cents, refunded_cents) values ('00000000-0000-4000-8000-0000000050b1', 'K5-3', 'charge', 'succeeded', 500, 500, 500);
insert into app.payout (id, party_id, reference, amount_cents, eligible_at, source_payment) values
  ('00000000-0000-4000-8000-0000000050a1', :'pl', 'K5-1', 900000, now() - interval '1 hour', null),
  ('00000000-0000-4000-8000-0000000050a2', :'pl', 'K5-2', 20000, now() - interval '1 hour', null),
  ('00000000-0000-4000-8000-0000000050a3', :'pl', 'K5-3', 500, now() - interval '1 hour', '00000000-0000-4000-8000-0000000050b1');
select app.door(:'adm', 'aal2', 'admin_do', 'payout_switch', '{"on": true}');
select app.door(:'adm', 'aal2', 'admin_do', 'payout_approve', jsonb_build_object('id', id)) from app.payout where party_id = :'pl' order by reference;
set role service_role;
select app.payout_awx_fit('{"available_cents": 25000, "ids": ["00000000-0000-4000-8000-0000000050a1", "00000000-0000-4000-8000-0000000050a3", "00000000-0000-4000-8000-0000000050a2"]}') as fit \gset
reset role;
select test.eq('the wallet pays what fits, and a refunded one reserves nothing', :'fit'::jsonb ->> 'waiting_cents', '900000');
select test.eq('one To do says what is missing', (select string_agg(title, '|') from app.todo where source = 'payout_wallet' and done_at is null), 'Add $8,950.00 CAD to the Airwallex wallet: 1 approved payout waits. Then it goes by itself.');
select app.payout_awx_claim('00000000-0000-4000-8000-0000000050a3');
select app.payout_awx_claim('00000000-0000-4000-8000-0000000050a3');
select test.eq('a refund behind a payout is told once', (select count(*) from app.todo where source = 'payout_failed:00000000-0000-4000-8000-0000000050a3:payment' and done_at is null), 1::bigint);
select test.eq('a first try looks nothing up', app.payout_awx_claim('00000000-0000-4000-8000-0000000050a2') ->> 'recover', 'false');
select app.payout_awx_result('00000000-0000-4000-8000-0000000050a2', '{"transfer_id": "tr_k5_2", "status": "PROCESSING"}');
select app.payout_awx_result('00000000-0000-4000-8000-0000000050a2', '{"status": "FAILED"}');
select app.payout_hold(:'adm', '00000000-0000-4000-8000-0000000050a2', false);
select app.payout_approve(:'adm', '00000000-0000-4000-8000-0000000050a2');
select test.eq('a failed transfer goes again under a new request id', app.payout_awx_claim('00000000-0000-4000-8000-0000000050a2') ->> 'request_id', 'payout_000000000000400080000000000050a2_1');
select app.payout_awx_result('00000000-0000-4000-8000-0000000050a2', '{"error": "fetch failed", "final": false}');
update app.payout set eligible_at = now() - interval '1 minute' where id = '00000000-0000-4000-8000-0000000050a2';
select app.door(:'adm', 'aal2', 'admin_do', 'payout_switch', '{"on": false}');
update app.todo set done_at = now() - interval '2 days' where source like 'payout_failed:00000000-0000-4000-8000-0000000050a2:%';
select app.payouts_manual_todos(500); select app.payouts_manual_todos(500);
select test.eq('one Airwallex may hold is never asked for by hand, and is told once', (select string_agg(split_part(source, ':', 1) || ':' || split_part(source, ':', 3), ',') from app.todo where source like '%:00000000-0000-4000-8000-0000000050a2%' and done_at is null), 'payout_failed:unsure');
select app.door(:'adm', 'aal2', 'admin_do', 'payout_switch', '{"on": true}');
update app.payout set status = 'canceled' where party_id = :'pl' and status <> 'canceled';
select test.eq('canceled: its To dos close', (select count(*) from app.todo where source like 'payout_failed:00000000-0000-4000-8000-0000000050a%' and done_at is null), 0::bigint);
select app.payout_awx_fit('{"ids": []}');
delete from app.payout where party_id = :'pl';
delete from app.payout_bank where party_id = :'pl';
delete from app.payment where reference = 'K5-3';

-- a webhook event is done once it was applied, else it is tried again
set role service_role;
select test.eq('an event that failed is applied again, one that was applied is not', concat_ws(' ', app.payment_event_claim('evt_k5', 'x'), app.payment_event_claim('evt_k5', 'x')), 'apply busy');
select app.payment_event_release('evt_k5');
select test.eq('let go: applied again', app.payment_event_claim('evt_k5', 'x'), 'apply');
select app.payment_event_done('evt_k5');
select test.eq('done: never again', app.payment_event_claim('evt_k5', 'x'), 'done');

-- a card payment that could not open
select app.card_payment_refused('{"key": "AJ-K5", "reference": "AJ-K5", "reason": "400 resource_not_found"}') as cr \gset
select test.eq('a second refusal inside 30 minutes is quiet', app.card_payment_refused('{"key": "AJ-K5", "reference": "AJ-K5", "reason": "again"}') ->> 'alerted', 'false');
reset role;
select test.ok('the first one goes to the Admins by email', (:'cr'::jsonb ->> 'alerted')::boolean and :'cr'::jsonb -> 'to' ? (select email from app.staff where id = :'adm') and not :'cr'::jsonb -> 'to' ? (select email from app.staff where id = :'mkt'));
select test.eq('Admins and Finance are alerted, marketing is not', (select string_agg(s.name, ',' order by s.name) from app.alert a join app.staff s on s.id = a.staff_id where a.code = 'card_payment_refused' and s.id in (:'adm', :'fin', :'mkt')), 'K5 Adm,K5 Fin');
insert into app.payment (reference, kind, status, amount_cents, captured_cents) values ('AJ-K5', 'charge', 'succeeded', 5000, 5000);
select test.eq('paid: the To do closes', (select count(*) from app.todo where source = 'card_refused:AJ-K5' and done_at is null), 0::bigint);

-- a chat that waits for a person
select app.chat_open('{"vid": "00000000-0000-4000-8000-0000000050e1", "page": "/"}') ->> 'token' as tok \gset
select app.chat_handoff(:'tok', 'asked for a person');
select test.eq('a waiting chat takes known facts only', (select concat_ws(' ', r ->> 'ai', r ->> 'facts_only') from app.chat_visitor_message(:'tok', 'What is the deposit?') r), 'false true');
select app.chat_ai_reply(:'tok', '{"body": "Each listing shows its deposit.", "facts_only": true}');
select test.eq('the known answer is kept and the chat still waits', (select c.status || ' ' || count(m.*) from app.chat_conversation c join app.chat_message m on m.conversation_id = c.id and m.meta ? 'waiting' where c.token = :'tok' group by c.status), 'waiting 1');

-- the hub's customer lookup carries the company
update app.account set lister_type = 'business', lister_answers = coalesce(lister_answers, '{}') || '{"business_name": "  Kay Five Rentals "}' where id = :'pl';
select test.eq('the lookup names a business lister''s company', app.api('int_customer', '{"email": "k5lister@example.test"}') ->> 'company', 'Kay Five Rentals');
update app.account set lister_type = 'individual' where id = :'pl';
select test.ok('and nobody else''s', app.api('int_customer', '{"email": "k5lister@example.test"}') -> 'company' = 'null'::jsonb);

-- a new academy section does not close the portal to staff who had finished
begin;
create function pg_temp.seed(p_sections jsonb) returns jsonb language sql as $$
  select app.learn_seed(jsonb_build_object('academy', jsonb_build_object(
    'paths', jsonb_build_array(jsonb_build_object('code', 'k5', 'title', 'K5', 'roles', '["support", "finance"]'::jsonb, 'sections', p_sections)),
    'sections', (select jsonb_agg(jsonb_build_object('slug', x, 'title', x, 'lessons', '[]'::jsonb, 'questions',
      (select jsonb_agg(jsonb_build_object('prompt', 'Question ' || i, 'options', '["Right", "Wrong"]'::jsonb, 'answer', 0)) from generate_series(1, 5) i))) from unnest(array['k5-one', 'k5-new']) x)))) $$;
select pg_temp.seed('["k5-one"]');
update app.learn_setting set gate = true;
select app.learn_attempt(:'sup', 'k5-one', '{"answers": [0, 0, 0, 0, 0]}');
select pg_temp.seed('["k5-one", "k5-new"]');
select app.learn_gate(:'sup') ->> 'blocked' as k5_done, app.learn_gate(:'fin') ->> 'blocked' as k5_not \gset
rollback;
select test.eq('finished before: open after a new section; not finished: held', :'k5_done' || ' ' || :'k5_not', 'false true');

delete from app.payment where reference = 'AJ-K5';
delete from app.alert where code = 'card_payment_refused';
delete from app.payment_event where id = 'evt_k5';
delete from app.chat_conversation where token = :'tok';
update app.staff set active = false where id in (:'adm', :'fin', :'mkt', :'sup');
