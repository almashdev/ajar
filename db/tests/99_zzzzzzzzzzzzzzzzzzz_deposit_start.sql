-- 0201 The deposit hold (tries, another card, renewals, a changed amount), what a hold waits for, good to go, the watch near
-- a start, the exact fix of an ID, and the nearest free days (REQ-112).
select test.suite('deposit and start');
update app.setting set value = 'false' where key in ('require_lister_approval', 'payout_auto', 'id_check_on', 'require_verified_email');
update app.setting set value = '0' where key = 'deposit_hold_hour';
update app.setting set value = 'true' where key = 'rental_terms_required';
select app.api('account_register', '{"email": "dslister@example.test", "name": "Lena Lister", "password_hash": "x"}') ->> 'id' as lister \gset
select app.api('account_register', '{"email": "dsrenter@example.test", "name": "Remy Renter", "password_hash": "x"}') ->> 'id' as renter \gset
select app.api('account_register', '{"email": "dsother@example.test", "name": "Oda Other", "password_hash": "x"}') ->> 'id' as stranger \gset
update app.account set email_verified_at = now() where id in (:'lister', :'renter', :'stranger');
update app.account set phone = '+15550100771' where id = :'renter';
update app.category set deposit_cents = 5000, commission_bps = 1000 where id = 'music-gear';
select test.mk_staff('Dfin', 'finance') as fin \gset
select test.mk_staff('Dadm', 'admin') as adm \gset
select test.mk_staff('Dsup', 'support') as sup \gset
select test.mk_staff('Dtru', 'trust_safety') as tru \gset
create function pg_temp.d(n integer) returns date language sql as $$ select app.toronto_today() + n $$;
create function pg_temp.listing(p_lister uuid, p_title text, p_price text) returns uuid language plpgsql as $$
declare v uuid; begin
  v := (app.api('listing_start', jsonb_build_object('account_id', p_lister)) ->> 'id')::uuid;
  perform app.api('listing_save', jsonb_build_object('account_id', p_lister, 'id', v, 'fields', jsonb_build_object('title', p_title, 'category_id', 'music-gear', 'place_id', 'toronto', 'condition', 'good', 'price_day', p_price, 'description', 'Clean, complete and ready to use for a gig or a week of practice.')));
  insert into app.listing_photo (listing_id, storage_key, content_type, bytes) values (v, 'listing/ds/' || replace(v::text, '-', '') || '.jpg', 'image/jpeg', 1000);
  perform app.api('listing_submit', jsonb_build_object('account_id', p_lister, 'id', v));
  return v;
end $$;
create function pg_temp.rental(p_lister uuid, p_renter uuid, p_title text, p_from integer, p_to integer) returns uuid language plpgsql as $$
declare v uuid := pg_temp.listing(p_lister, p_title, '100'); q uuid; begin
  q := (app.api('request_create', jsonb_build_object('slug', (select slug from app.listing where id = v), 'account_id', p_renter, 'start', pg_temp.d(p_from), 'end', pg_temp.d(p_to))) ->> 'id')::uuid;
  perform app.api('request_answer', jsonb_build_object('account_id', p_lister, 'id', q, 'action', 'accept'));
  return q;
end $$;
create function pg_temp.pay(p_request uuid, p_renter uuid, p_intent text) returns jsonb language plpgsql as $$
declare b jsonb; begin
  b := app.api('pay_begin', jsonb_build_object('account_id', p_renter, 'id', p_request, 'use_wallet', 'false', 'token_sha256', encode(sha256(convert_to(p_intent, 'UTF8')), 'hex')));
  perform app.payreq_attach((b ->> 'payreq_id')::uuid, p_intent);
  return app.payreq_settle((b ->> 'payreq_id')::uuid, jsonb_build_object('id', p_intent, 'status', 'succeeded', 'amount', (b ->> 'amount_cents')::bigint, 'amount_received', (b ->> 'amount_cents')::bigint, 'currency', 'cad', 'charge_id', 'ch_' || p_intent,
    'customer_id', 'cus_' || replace(p_renter::text, '-', ''), 'method_id', 'pm_ds_1', 'card', '{"brand": "visa", "last4": "4242", "exp_month": 12, "exp_year": 2030, "funding": "credit"}'::jsonb));
end $$;
create function pg_temp.hold(p_request uuid, p_intent text, p_cents integer) returns uuid language sql as $$
  select app.payment_record(jsonb_build_object('reference', q.number, 'party_id', q.renter_id, 'kind', 'hold', 'off_session', true, 'intent', jsonb_build_object('id', p_intent, 'status', 'requires_capture', 'amount', p_cents, 'currency', 'cad'))) from app.rent_request q where q.id = p_request $$;
create function pg_temp.due(p_request uuid) returns jsonb language sql as $$ select e from jsonb_array_elements(app.api('tick_money') -> 'holds') e where e ->> 'id' = p_request::text $$;
create function pg_temp.ready(p_request uuid, p_key text) returns jsonb language sql as $$ select e from app.rent_request q, jsonb_array_elements(app.rental_ready(q)) e where q.id = p_request and e ->> 'key' = p_key $$;

-- ---------------------------------------------------------------- the tries
select pg_temp.rental(:'lister', :'renter', 'Concert harp', 0, 2) as r1 \gset
select test.eq('a rental that is not paid is not good to go', app.rental_missing(q), 'the rental terms are not signed, the rental is not paid') from app.rent_request q where id = :'r1';
select pg_temp.pay(:'r1', :'renter', 'pi_ds_1');
select test.eq('the hold is due on the day', (pg_temp.due(:'r1') ->> 'amount_cents')::integer, 5000);
select test.eq('the page says it is being placed', app.hold_state(:'r1') ->> 'state', 'soon');
select app.api('deposit_result', jsonb_build_object('id', :'r1', 'outage', true, 'error', 'no answer')) as o1 \gset
select test.ok('a processor that does not answer is not a refusal: no email, no To do, asked again', not (:'o1'::jsonb ? 'notice') and pg_temp.due(:'r1') is not null and not exists (select from app.todo where subject = 'deposit:' || :'r1') and (select deposit_tries = 0 and deposit_error is null from app.rent_request where id = :'r1'));
select pg_temp.due(:'r1') ->> 'try' as try0 \gset
select app.api('deposit_result', jsonb_build_object('id', :'r1', 'outage', true, 'fresh', true));
select test.ok('a hold that was made and let go waits a quarter of an hour', pg_temp.due(:'r1') is null);
update app.rent_request set deposit_tried_at = now() - interval '16 minutes' where id = :'r1';
select test.ok('and then gets a new key', pg_temp.due(:'r1') ->> 'try' is distinct from :'try0');
select app.api('deposit_result', jsonb_build_object('id', :'r1', 'error', 'Declined')) as d1 \gset
select test.ok('the first refusal is emailed and gives Trust and Safety a To do', :'d1'::jsonb #>> '{notice,code}' = 'renter_deposit_declined' and exists (select from app.todo where subject = 'deposit:' || :'r1' and role = 'trust_safety' and done_at is null));
select test.ok('it is not asked again at once', pg_temp.due(:'r1') is null);
update app.rent_request set deposit_tried_at = now() - interval '181 minutes' where id = :'r1';
select test.ok('it is after three hours', pg_temp.due(:'r1') is not null);
select app.api('deposit_result', jsonb_build_object('id', :'r1', 'error', 'Declined')) as d2 \gset
select test.ok('the second refusal sends no second email', not (:'d2'::jsonb ? 'notice'));
update app.rent_request set deposit_tried_at = now() - interval '181 minutes' where id = :'r1';
select app.api('deposit_result', jsonb_build_object('id', :'r1', 'error', 'Declined'));
update app.rent_request set deposit_tried_at = now() - interval '181 minutes' where id = :'r1';
select test.ok('three times in all for a rental by the day', pg_temp.due(:'r1') is null and (select deposit_tries from app.rent_request where id = :'r1') = 3);
update app.setting set value = '"many"' where key = 'deposit_hold_tries';
select test.ok('a wrong setting does not stop the deposits', app.api('tick_money') ? 'holds' and app.setting_num('deposit_hold_tries', 5, 1, 20) = 5);
update app.setting set value = '5' where key = 'deposit_hold_tries';
begin;
  update app.rent_request set start_at = now() + interval '30 minutes', end_at = now() + interval '5 hours', hours = 4.5, deposit_tried_at = now() - interval '31 minutes' where id = :'r1';
  select test.ok('near an hourly start: every half hour', pg_temp.due(:'r1') is not null);
  update app.rent_request set deposit_tried_at = now() - interval '29 minutes' where id = :'r1';
  select test.ok('not sooner', pg_temp.due(:'r1') is null);
  update app.rent_request set deposit_tried_at = now() - interval '31 minutes', deposit_tries = 5 where id = :'r1';
  select test.ok('and never more than the setting', pg_temp.due(:'r1') is null);
commit;
update app.rent_request set start_at = null, end_at = null, hours = null, deposit_tries = 3 where id = :'r1';

begin;
  update app.rent_request set start_date = pg_temp.d(-1), deposit_tries = 0, deposit_error = null, deposit_tried_at = null where id = :'r1' and pg_temp.d(-1) >= '2026-12-24';
  select test.ok('one that was paid a day late still gets its hold', pg_temp.due(:'r1') is not null);
rollback;

-- ---------------------------------------------------------------- the renter's own button
select test.throws('only the renter places the hold', format($$select app.api('hold_begin', '{"account_id": "%s", "id": "%s", "how": "same"}')$$, :'lister', :'r1'), 'not found');
select test.eq('the same card: one hold to ask, although the tries are used up', app.api('hold_begin', jsonb_build_object('account_id', :'renter', 'id', :'r1', 'how', 'same')) ->> 'number', (select number from app.rent_request where id = :'r1'));
select app.api('deposit_result', jsonb_build_object('id', :'r1', 'error', 'Declined', 'by_renter', true)) as d3 \gset
select test.ok('a refusal on the page sends no email', not (:'d3'::jsonb ? 'notice'));
select app.api('hold_begin', jsonb_build_object('account_id', :'renter', 'id', :'r1', 'how', 'other', 'token_sha256', repeat('5a', 32))) as hb \gset
select test.ok('another card: a link that only saves a card', (select kind = 'setup' and plan = 'deposit' and amount_cents = 0 and status = 'open' from app.payment_request where token_sha256 = repeat('5a', 32)));
select test.eq('the page knows what the link is for', app.api('pay_view', jsonb_build_object('token_sha256', repeat('5a', 32))) ->> 'plan', 'deposit');
select app.payreq_attach((:'hb'::jsonb ->> 'payreq_id')::uuid, 'seti_ds_1');
select app.payreq_settle((:'hb'::jsonb ->> 'payreq_id')::uuid, jsonb_build_object('id', 'seti_ds_1', 'status', 'succeeded', 'customer_id', 'cus_' || replace(:'renter', '-', ''), 'method_id', 'pm_ds_2', 'card', '{"brand": "visa", "last4": "1881", "exp_month": 11, "exp_year": 2031, "funding": "debit"}'::jsonb));
select test.ok('the rental is still booked as it was', (select status = 'confirmed' and payment_plan = 'full' and deposit_tries = 0 and deposit_card_at is not null from app.rent_request where id = :'r1'));
select app.api('hold_card_saved', jsonb_build_object('token_sha256', repeat('5a', 32))) as hs \gset
select test.ok('the hold is asked on the new card, doubled for a debit card', :'hs'::jsonb ->> 'method_id' = 'pm_ds_2' and (:'hs'::jsonb ->> 'amount_cents')::integer = 10000);
select test.eq('and the job asks it with the same key', pg_temp.due(:'r1') ->> 'try', :'hs'::jsonb ->> 'try');
select pg_temp.hold(:'r1', 'pi_ds_h1', 10000) as h1 \gset
select app.api('deposit_result', jsonb_build_object('id', :'r1', 'payment_id', :'h1'));
select test.ok('the hold is on the rental and the To do is closed', (select deposit_payment_id = :'h1' and deposit_error is null and deposit_doubled and deposit_cents = 10000 from app.rent_request where id = :'r1') and not exists (select from app.todo where subject = 'deposit:' || :'r1' and done_at is null));
select app.api('deposit_result', jsonb_build_object('id', :'r1', 'error', 'Declined')) as d4 \gset
select test.ok('a late refusal is not written over a hold that is there', (:'d4'::jsonb ->> 'ok')::boolean and (select deposit_error is null from app.rent_request where id = :'r1') and not exists (select from app.todo where subject = 'deposit:' || :'r1' and done_at is null));
select test.eq('nothing to do for the renter any more', app.api('hold_begin', jsonb_build_object('account_id', :'renter', 'id', :'r1', 'how', 'other', 'token_sha256', repeat('5b', 32))) ->> 'nothing', 'true');

-- ---------------------------------------------------------------- renewed, and changed
create function pg_temp.renew(p_request uuid) returns jsonb language sql as $$ select e from jsonb_array_elements(app.api('holds_renew', '{}')) e where e ->> 'id' = p_request::text $$;
select test.ok('a fresh hold is left alone', pg_temp.renew(:'r1') is null);
update app.payment set capture_before = now() + interval '20 hours' where id = :'h1';
select test.ok('a day before it ends it is taken again, same amount', (pg_temp.renew(:'r1') ->> 'amount_cents')::integer = 10000 and not (pg_temp.renew(:'r1') ->> 'changed')::boolean);
select app.api('hold_renewed', jsonb_build_object('id', :'r1', 'ok', false, 'outage', true, 'amount_cents', 10000));
select test.ok('no answer: asked again', pg_temp.renew(:'r1') is not null);
select app.api('hold_renewed', jsonb_build_object('id', :'r1', 'ok', false, 'error', 'Declined', 'amount_cents', 10000));
select test.ok('refused: Finance hears it and the old hold stays', pg_temp.renew(:'r1') is null and exists (select from app.todo where subject = 'rehold:' || :'r1' and role = 'finance' and done_at is null) and (select status from app.payment where id = :'h1') = 'authorized');
select app.hold_renewed('pi_ds_h1', jsonb_build_object('reference', (select number from app.rent_request where id = :'r1'), 'party_id', :'renter', 'kind', 'hold', 'off_session', true, 'intent', '{"id": "pi_ds_h2", "status": "requires_capture", "amount": 10000, "currency": "cad"}'::jsonb)) as h2 \gset
select test.ok('a renewed hold is on the rental in the same step, and the To do closes', (select deposit_payment_id = :'h2' and deposit_doubled from app.rent_request where id = :'r1') and not exists (select from app.todo where subject = 'rehold:' || :'r1' and done_at is null) and (select status from app.payment where id = :'h1') = 'released');
select test.throws('a deposit is never raised above what the renter agreed to', format($$select app.door(%L, 'aal2', 'staff_do', 'deposit_change', '{"id": "%s", "amount": "60", "reason": "Costly item"}')$$, :'fin', :'r1'), 'agreed to a deposit of 50.00');
select test.throws('Support does not change a deposit', format($$select app.door(%L, 'aal2', 'staff_do', 'deposit_change', '{"id": "%s", "amount": "20", "reason": "Costly item"}')$$, :'sup', :'r1'), 'role cannot');
select app.door(:'fin', 'aal2', 'staff_do', 'deposit_change', jsonb_build_object('id', :'r1', 'amount', '20', 'reason', 'A regular renter'));
select test.ok('a lower deposit replaces the hold, doubled again for the debit card', (pg_temp.renew(:'r1') ->> 'changed')::boolean and (pg_temp.renew(:'r1') ->> 'amount_cents')::integer = 4000);
select app.api('hold_renewed', jsonb_build_object('id', :'r1', 'ok', false, 'changed', true, 'error', 'Declined', 'amount_cents', 4000));
select test.ok('refused: the old hold and its amount stay', (select deposit_cents = 10000 and deposit_doubled and deposit_payment_id = :'h2' from app.rent_request where id = :'r1') and exists (select from app.todo where subject = 'rehold:' || :'r1' and title like 'The changed deposit%' and done_at is null));
select app.door(:'fin', 'aal2', 'staff_do', 'deposit_change', jsonb_build_object('id', :'r1', 'amount', '20', 'reason', 'A regular renter'));
select test.ok('the same lower deposit again is asked at once, with a new key', (pg_temp.renew(:'r1') ->> 'key') like '%:4000' and (pg_temp.renew(:'r1') ->> 'key') not like '%:0:4000');
select app.api('hold_renewed', jsonb_build_object('id', :'r1', 'ok', false, 'changed', true, 'error', 'Declined', 'amount_cents', 6000));
select test.eq('a refusal of an older change does not undo the newer one', (select deposit_cents from app.rent_request where id = :'r1'), 2000);
select app.api('hold_renewed', jsonb_build_object('id', :'r1', 'ok', false, 'changed', true, 'error', 'Declined', 'amount_cents', 4000));
update app.payment set capture_before = now() + interval '20 hours' where id = :'h2';
update app.todo set done_at = now() where subject = 'rehold:' || :'r1' and done_at is null;
do $$ declare v uuid := (select id from app.rent_request where deposit_payment_id = (select id from app.payment where intent_id = 'pi_ds_h2')); begin
  for i in 1 .. 5 loop
    update app.rent_request set deposit_renew_tried_at = now() - interval '7 hours' where id = v;
    if pg_temp.renew(v) is null then raise exception 'try % was not asked', i; end if;
    perform app.api('hold_renewed', jsonb_build_object('id', v, 'ok', false, 'error', 'Declined', 'amount_cents', 10000));
    if i = 1 then update app.todo set done_at = now() where subject = 'rehold:' || v and done_at is null; end if;
  end loop;
  update app.rent_request set deposit_renew_tried_at = now() - interval '7 hours' where id = v;
end $$;
select test.ok('a card that keeps refusing is asked five times, and Finance hears it once', pg_temp.renew(:'r1') is null and not exists (select from app.todo where subject = 'rehold:' || :'r1' and done_at is null));
begin;
  update app.payment set capture_before = now() - interval '1 minute' where id = :'h2';
  select app.api('holds_renew', '{}');
  select test.ok('a hold the bank let go while the item is out is over, and the job asks for a new one', app.api('hold_drops', '{}') @> '["pi_ds_h2"]' and (select status from app.payment where id = :'h2') = 'canceled' and app.hold_state(:'r1') ->> 'state' <> 'done' and (pg_temp.due(:'r1') ->> 'amount_cents')::integer = 10000);
rollback;
begin;
  update app.rent_request set status = 'closed', deposit_renew_tries = 0 where id = :'r1';
  update app.payment set capture_before = now() - interval '3 days' where id = :'h2';
  select test.ok('one that ended days ago on a closed rental is not taken again', pg_temp.renew(:'r1') is null);
rollback;
update app.payment set capture_before = now() + interval '20 days' where id = :'h2';
update app.rent_request set deposit_renew_tries = 0, deposit_renew_tried_at = null where id = :'r1';
select test.ok('a hold that could not be let go is kept in a list until it is', app.api('hold_drops', '{"ref": "pi_ds_old"}') @> '["pi_ds_old"]' and not app.api('hold_drops', '{"ref": "pi_ds_old", "done": true}') @> '["pi_ds_old"]');

-- ---------------------------------------------------------------- what a deposit waits for
select app.rental_message(:'r1', :'renter', 'The case is a bit scratched, was it so before?');
select app.api('request_mark', jsonb_build_object('account_id', :'lister', 'id', :'r1', 'what', 'picked_up'));
update app.rent_request_message set at = app.rental_starts((select q from app.rent_request q where q.id = :'r1')) - interval '3 hours' where request_id = :'r1';
update app.rent_request set picked_up_at = app.rental_starts(rent_request) + interval '5 hours' where id = :'r1';
select test.eq('words from before the pickup do not count', app.deposit_blockers(:'r1'), '[]'::jsonb);
select app.rental_message(:'r1', :'renter', 'Sorry, one string holder is broken.');
update app.rent_request_message set at = app.rental_starts((select q from app.rent_request q where q.id = :'r1')) + interval '1 hour' where request_id = :'r1' and body like 'Sorry%';
select test.eq('a pickup recorded late does not hide a message from the planned start on', jsonb_array_length(app.deposit_blockers(:'r1')), 1);
insert into app.phone_thread (phone) values ('+15550100771') on conflict (phone) do nothing;
insert into app.phone_message (id, thread_id, direction, at, body) select 'ds-text-1', id, 'in', now(), 'There is no damage at all by the way' from app.phone_thread where phone = '+15550100771';
select test.eq('"no damage" is not about damage', jsonb_array_length(app.deposit_blockers(:'r1')), 1);
update app.rent_request set status = 'closed', returned_at = now() - interval '40 days', closed_at = now() - interval '38 days' where id = :'r1';
select test.ok('the hold is not given back by itself', not exists (select from jsonb_array_elements(app.api('tick_money') -> 'releases') e where e ->> 'id' = :'r1'));
select test.ok('it is on the Deposits page with the reason, and not counted as ready', (select not (e ->> 'ready')::boolean and jsonb_array_length(e -> 'waits') > 0 from jsonb_array_elements(app.door(:'fin', 'aal2', 'staff_read', 'deposits', '{}')) e where e ->> 'id' = :'r1'));
select test.throws('nor by Finance', format($$select app.door(%L, 'aal2', 'staff_do', 'deposit_release', '{"id": "%s"}')$$, :'fin', :'r1'), 'This deposit waits: the renter wrote about damage');
select test.throws('an Admin needs words for it', format($$select app.door(%L, 'aal2', 'staff_do', 'deposit_release', '{"id": "%s", "reason": "ok"}')$$, :'adm', :'r1'), '10 letters');
select test.eq('an Admin with a written reason may', app.door(:'adm', 'aal2', 'staff_do', 'deposit_release', jsonb_build_object('id', :'r1', 'reason', 'The lister agreed it was old')) ->> 'intent_id', 'pi_ds_h2');
select test.ok('that is written down', exists (select from app.activity where object_id = :'r1' and summary like 'An Admin released%The lister agreed it was old'));
select app.deposit_blockers(:'r1') -> 0 ->> 'source' as src \gset
select test.throws('clearing needs a reason', format($$select app.door(%L, 'aal2', 'staff_do', 'deposit_clear', '{"id": "%s", "source": "%s", "reason": ""}')$$, :'tru', :'r1', :'src'), 'Write why');
select test.throws('Support does not clear it', format($$select app.door(%L, 'aal2', 'staff_do', 'deposit_clear', '{"id": "%s", "source": "%s", "reason": "It was old"}')$$, :'sup', :'r1', :'src'), 'role cannot');
select (app.tick_watch((pg_temp.d(0) + time '12:00') at time zone 'America/Toronto') ->> 'deposit')::integer as w0 \gset
select test.ok('Finance is asked to read it', exists (select from app.todo where source = 'watch:deposit:' || :'r1' and role = 'finance' and done_at is null));
select app.door(:'tru', 'aal2', 'staff_do', 'deposit_clear', jsonb_build_object('id', :'r1', 'source', :'src', 'reason', 'It was old, see the pickup check'));
select test.ok('once it is read, the hold goes back by itself', exists (select from jsonb_array_elements(app.api('tick_money') -> 'releases') e where e ->> 'id' = :'r1'));
select app.tick_watch((pg_temp.d(0) + time '12:15') at time zone 'America/Toronto');
select test.ok('and the To do closes', not exists (select from app.todo where source = 'watch:deposit:' || :'r1' and done_at is null));
insert into app.claim (request_id, kind, amount_cents, description) select :'r1', 'damage', 1000, 'A string holder is broken';
select test.throws('an open claim stops everybody, an Admin too', format($$select app.door(%L, 'aal2', 'staff_do', 'deposit_release', '{"id": "%s", "reason": "The lister agreed it was old"}')$$, :'adm', :'r1'), 'still open');
select test.ok('and the job', not exists (select from jsonb_array_elements(app.api('tick_money') -> 'releases') e where e ->> 'id' = :'r1'));
delete from app.claim where request_id = :'r1';
insert into app.instalment (rent_request_id, seq, due_on, amount_cents, status) values (:'r1', 2, pg_temp.d(-3), 9000, 'failed');
select test.eq('money that is owed stops it', app.deposit_blockers(:'r1') #>> '{0,label}', 'A monthly payment is not paid');
delete from app.instalment where rent_request_id = :'r1';
select test.throws('a typing mistake in the damage words is refused', $$update app.setting set value = '"stain|("' where key = 'deposit_words'$$, 'cannot be read');
select test.throws('and words that match everything', $$update app.setting set value = '"stain|"' where key = 'deposit_words'$$, 'cannot be read');

-- ---------------------------------------------------------------- good to go
select test.eq('a paid rental tomorrow: the deposit comes by itself, so nothing is missing', app.rental_missing(q), 'the rental terms are not signed') from (select (pg_temp.pay(x, :'renter', 'pi_ds_2') ->> 'ok') as ok, x from (select pg_temp.rental(:'lister', :'renter', 'Pedal harp', 1, 3) as x) y) z join app.rent_request q on q.id = z.x;
select id as r2 from app.rent_request where renter_id = :'renter' order by created_at desc, number desc limit 1 \gset
select test.ok('the deposit line waits', (pg_temp.ready(:'r2', 'deposit') ->> 'wait')::boolean and pg_temp.ready(:'r2', 'deposit') ->> 'hint' like 'It is placed by itself%');
select app.api('rental_ready', jsonb_build_object('account_id', :'lister', 'id', :'r2')) as lr \gset
select test.ok('the lister reads who it waits for, and nothing about the ID, the card or the money', :'lr'::jsonb ->> 'role' = 'lister' and :'lr'::jsonb #>> '{lines,0,who}' = 'the renter' and :'lr' !~* 'sign|card|refused|\mID\M|"hold"|4242|1881');
select test.eq('the renter reads each step', jsonb_array_length(app.api('rental_ready', jsonb_build_object('account_id', :'renter', 'id', :'r2')) -> 'lines'), 3);
select test.ok('a stranger reads nothing', app.api('rental_ready', jsonb_build_object('account_id', :'stranger', 'id', :'r2')) is null);
select test.ok('staff read it on the request', (app.door(:'sup', 'aal2', 'staff_read', 'request_more', jsonb_build_object('id', :'r2')) -> 'ready' -> 0) ? 'done');
-- confirmed by hand, no card anywhere
select pg_temp.rental(:'lister', :'stranger', 'Lap harp', 1, 3) as r3 \gset
update app.rent_request set status = 'confirmed', payment_mode = 'manual' where id = :'r3';
select test.eq('a rental confirmed by hand is not asked for a card or a signature', app.rental_missing(q), '') from app.rent_request q where id = :'r3';

-- ---------------------------------------------------------------- the watch
create function pg_temp.at(p_day integer, p_time time) returns timestamptz language sql as $$ select (app.toronto_today() + p_day + p_time) at time zone 'America/Toronto' $$;
create function pg_temp.codes(p jsonb, p_id uuid) returns text language sql as $$ select coalesce(string_agg(e ->> 'code' || ':' || split_part(e -> 'to' ->> 0, '@', 1), ',' order by e ->> 'code'), '') from jsonb_array_elements(p -> 'notices') e where e #>> '{data,id}' = p_id::text $$;
create function pg_temp.alerts(p_code text, p_url text) returns integer language sql as $$ select count(distinct created_at)::integer from app.alert where code = p_code and url = p_url $$;
select app.tick_watch(pg_temp.at(0, '12:00')) as w1 \gset
select test.ok('a rental tomorrow that is not signed: a To do and an alert for Support', exists (select from app.todo where source = 'watch:start:' || :'r2' and role = 'support' and done_at is null and url = '/staff/requests/' || :'r2') and pg_temp.alerts('rental_not_ready', '/staff/requests/' || :'r2') = 1);
select test.ok('one that is ready is not in it', not exists (select from app.todo where source = 'watch:start:' || :'r3'));
select test.eq('the lister is not told a day early', pg_temp.codes(:'w1'::jsonb, :'r2'), '');
select app.tick_watch(pg_temp.at(0, '12:30'));
select test.eq('it is said once this early', (select alerts from app.watch_open where kind = 'start' and key = :'r2'), 1);
select app.tick_watch(pg_temp.at(1, '08:00')) as w2 \gset
select test.eq('an hour before, the lister hears it once', pg_temp.codes(:'w2'::jsonb, :'r2'), 'lister_start_waiting:dslister');
select test.eq('and the alert comes back', (select alerts from app.watch_open where kind = 'start' and key = :'r2'), 2);
select app.tick_watch(pg_temp.at(1, '08:05'));
select app.tick_watch(pg_temp.at(1, '08:11')) as w3 \gset
select test.ok('every ten minutes, the lister not again', (select alerts from app.watch_open where kind = 'start' and key = :'r2') = 3 and pg_temp.codes(:'w3'::jsonb, :'r2') = '');
update app.rent_request set signed_at = now() where id = :'r2';
select app.tick_watch(pg_temp.at(1, '08:20'));
select test.ok('it closes by itself when it is signed', not exists (select from app.watch_open where kind = 'start' and key = :'r2') and not exists (select from app.todo where source = 'watch:start:' || :'r2' and done_at is null));
-- accepted and not paid
select pg_temp.rental(:'lister', :'stranger', 'Wire harp', 1, 3) as r4 \gset
select app.tick_watch(now()) as w4 \gset
select test.ok('the renter who got a yes a moment ago is left in peace', not exists (select from app.watch_open where kind = 'start' and key = :'r4'));
update app.rent_request set answered_at = now() - interval '3 days' where id = :'r4';
select app.tick_watch(pg_temp.at(0, '13:00')) as w5 \gset
select test.eq('a day before, the renter is asked to sign and pay', pg_temp.codes(:'w5'::jsonb, :'r4'), 'renter_balance_overdue:dsother');
select app.api('request_cancel', jsonb_build_object('account_id', :'stranger', 'id', :'r4'));
update app.rent_request set status = 'cancelled' where id = :'r4';
-- somebody waits
insert into app.rent_request_message (request_id, from_role, body, at) values (:'r2', 'renter', 'I''m here, nobody answers the door', pg_temp.at(1, '09:00'));
select app.tick_watch(pg_temp.at(1, '09:01')) as w6 \gset
select test.ok('"I''m here": an alert to staff and a notice to the lister', exists (select from app.todo where source = 'watch:here:' || :'r2' || ':pickup:renter' and done_at is null and title like 'The renter of%waits at the pickup') and pg_temp.codes(:'w6'::jsonb, :'r2') = 'rental_waiting_for_you:dslister');
select test.ok('the notice carries no words and no contact of the renter', :'w6' !~ '5550100771|nobody answers');
select app.tick_watch(pg_temp.at(1, '09:12')) as w7 \gset
select test.ok('it comes back after ten minutes', (select alerts from app.watch_open where kind = 'here' and key like :'r2' || '%') = 2 and pg_temp.codes(:'w7'::jsonb, :'r2') = '');
insert into app.rent_request_message (request_id, from_role, body, at) values (:'r2', 'lister', 'I''m here too, blue door', pg_temp.at(1, '09:15'));
select app.tick_watch(pg_temp.at(1, '09:16'));
select test.ok('an answer ends it, and "I''m here too" opens no second one', not exists (select from app.watch_open where kind = 'here' and key like :'r2' || '%'));
insert into app.phone_call (id, thread_id, direction, started_at, missed) select 'ds-call-' || n, t.id, 'in', pg_temp.at(1, '10:00') + n * interval '5 minutes', true from app.phone_thread t, generate_series(1, 2) n where t.phone = '+15550100771';
select app.tick_watch(pg_temp.at(1, '10:11'));
select test.ok('two missed calls count too', exists (select from app.watch_open where kind = 'here' and key = :'r2' || ':pickup:renter'));
-- one renter with two pickups on one day: words that name no rental, and calls, count for one of them
begin;
  select pg_temp.rental(:'lister', :'renter', 'Floor harp', 1, 3) as r7 \gset
  update app.rent_request set status = 'confirmed', signed_at = now(), paid_at = now() where id = :'r7';
  select app.tick_watch(pg_temp.at(1, '10:12'));
  select test.eq('two missed calls open one line, not one for each rental', (select count(*)::integer from app.watch_open where kind = 'here'), 1);
  insert into app.phone_message (id, thread_id, direction, at, body) select 'ds-text-2', id, 'in', pg_temp.at(1, '10:13'), 'I''m here, ' || (select number from app.rent_request where id = :'r7') from app.phone_thread where phone = '+15550100771';
  select app.tick_watch(pg_temp.at(1, '10:14'));
  select test.ok('a text that names one opens that one', exists (select from app.watch_open where kind = 'here' and key = :'r7' || ':pickup:renter'));
rollback;
-- a pickup nobody recorded
select app.tick_watch(pg_temp.at(1, '16:00')) as w8 \gset
select test.eq('six hours after the start the lister is asked', pg_temp.codes(:'w8'::jsonb, :'r2'), 'lister_check_missing:dslister');
select test.eq('not twice on one day', pg_temp.codes(app.tick_watch(pg_temp.at(1, '18:00')), :'r2'), '');
select test.eq('again the next day', pg_temp.codes(app.tick_watch(pg_temp.at(2, '13:00')), :'r2'), 'lister_check_missing:dslister');
select test.ok('our team is not asked yet', not exists (select from app.watch_open where kind = 'records' and key like :'r2' || '%'));
select app.tick_watch(pg_temp.at(3, '10:00')) as w9 \gset
select test.ok('on the third day Trust and Safety takes over, and the lister hears no more', exists (select from app.todo where source = 'watch:records:' || :'r2' || ':pickup' and role = 'trust_safety' and done_at is null) and pg_temp.codes(:'w9'::jsonb, :'r2') = '');
begin;
  update app.rent_request set status = 'closed', returned_at = pg_temp.at(12, '09:30'), closed_at = pg_temp.at(12, '09:40'), picked_up_at = pg_temp.at(1, '09:00') where id = :'r2';
  select app.tick_watch(pg_temp.at(12, '10:05'));
  select test.ok('a check that is still missing stays with our team when the rental goes on', exists (select from app.todo where source = 'watch:records:' || :'r2' || ':pickup' and done_at is null and detail like '%in order at the pickup%'));
  select app.tick_watch(pg_temp.at(20, '10:05'));
  select test.ok('for a week', not exists (select from app.watch_open where kind = 'records' and key like :'r2' || '%'));
rollback;
update app.rent_request set status = 'cancelled' where id in (:'r2', :'r3');
select app.tick_watch(pg_temp.at(3, '10:01'));
select test.ok('it closes when it is sorted out', not exists (select from app.watch_open where kind = 'records' and key like :'r2' || '%'));
-- old records
select pg_temp.rental(:'lister', :'renter', 'Old harp', 0, 0) as r5 \gset
update app.rent_request set status = 'active', start_date = '2026-11-01', end_date = '2026-11-03', picked_up_at = '2026-11-01 15:00Z' where id = :'r5';
select test.eq('nothing from before the rule is asked for', pg_temp.codes(app.tick_watch(pg_temp.at(0, '14:00')), :'r5'), '');
update app.rent_request set status = 'cancelled' where id = :'r5';

-- ---------------------------------------------------------------- the ID
update app.setting set value = 'true' where key = 'id_check_on';
select pg_temp.rental(:'lister', :'renter', 'Alto sax', 2, 9) as r6 \gset
select replace(:'renter', '-', '') as rid \gset
select app.api('id_add', jsonb_build_object('account_id', :'renter', 'side', 'front', 'key', 'id/' || :'rid' || '/f1.jpg', 'content_type', 'image/jpeg'));
select app.api('id_add', jsonb_build_object('account_id', :'renter', 'side', 'selfie', 'key', 'id/' || :'rid' || '/s1.jpg', 'content_type', 'image/jpeg'));
select test.throws('an ID that ends before the rental does is told so, with both days', format($$select app.api('id_submit', '{"account_id": "%s", "doc_kind": "passport", "expires_on": "%s"}')$$, :'renter', pg_temp.d(5)), 'before your rental ends on');
begin;
  select pg_temp.rental(:'lister', :'renter', 'Bass sax', 30, 33);
  select app.api('id_submit', jsonb_build_object('account_id', :'renter', 'doc_kind', 'passport', 'expires_on', pg_temp.d(20)));
  select test.ok('an ID that is good for the next rental is taken, although a later one needs a newer', exists (select from app.id_check where account_id = :'renter' and status = 'pending'));
rollback;
select app.api('id_submit', jsonb_build_object('account_id', :'renter', 'doc_kind', 'passport', 'expires_on', pg_temp.d(500)));
select id as i1 from app.id_check where account_id = :'renter' and status = 'pending' \gset
select test.throws('staff pick what is wrong', format($$select app.door(%L, 'aal2', 'staff_do', 'id_decide', '{"id": "%s", "action": "reject", "code": "wrong_one"}')$$, :'tru', :'i1'), 'Pick what is wrong');
select app.door(:'tru', 'aal2', 'staff_do', 'id_decide', jsonb_build_object('id', :'i1', 'action', 'reject', 'code', 'blurry')) as rej \gset
select test.ok('the renter reads the exact fix, with the rental it is for', :'rej'::jsonb #>> '{notices,0,data,reason}' like 'The photo of your ID is blurry%' and :'rej'::jsonb #>> '{notices,0,data,rental_id}' = :'r6');
select test.eq('the page knows what is kept', app.id_state(:'renter') #>> '{current,keeps}', 'selfie');
select test.eq('and good to go names it', pg_temp.ready(:'r6', 'id') ->> 'open', 'the ID was turned down');
select test.ok('it is reminded a day later, not before', app.tick_watch(pg_temp.at(0, '12:00') + interval '0 hours') -> 'notices' @> '[]' and (select reminders from app.id_check where id = :'i1') = 0);
update app.id_check set reviewed_at = greatest('2026-12-24 13:00Z', pg_temp.at(-1, '10:00')) where id = :'i1';
select app.tick_watch(greatest(pg_temp.at(0, '12:00'), '2026-12-25 17:00Z')) as w10 \gset
select test.ok('the reminder carries the same fix', exists (select from jsonb_array_elements(:'w10'::jsonb -> 'notices') e where e ->> 'code' = 'id_check_rejected' and (e #>> '{data,again}')::boolean and e #>> '{data,reason}' like 'The photo of your ID is blurry%'));
select app.tick_watch(greatest(pg_temp.at(0, '15:00'), '2026-12-25 20:00Z'));
select test.eq('the next one is a day after the last one sent', (select reminders from app.id_check where id = :'i1'), 1);
select app.api('id_add', jsonb_build_object('account_id', :'renter', 'side', 'front', 'key', 'id/' || :'rid' || '/f2.jpg', 'content_type', 'image/jpeg'));
select test.ok('one new photo is enough: the selfie is kept', (select selfie_key = 'id/' || :'rid' || '/s1.jpg' and front_key = 'id/' || :'rid' || '/f2.jpg' and doc_kind = 'passport' from app.id_check where account_id = :'renter' and status = 'draft'));
select app.api('id_submit', jsonb_build_object('account_id', :'renter', 'doc_kind', 'passport', 'expires_on', pg_temp.d(500)));
select id as i2 from app.id_check where account_id = :'renter' and status = 'pending' \gset
select test.ok('sent again: Trust and Safety gets its To do', exists (select from app.todo where subject = 'id:' || :'i2' and done_at is null));
select app.door(:'tru', 'aal2', 'staff_do', 'id_decide', jsonb_build_object('id', :'i2', 'action', 'approve'));
select test.ok('approved to the end', (pg_temp.ready(:'r6', 'id') ->> 'done')::boolean);
update app.id_check set valid_until = pg_temp.d(5) where id = :'i2';
select test.ok('an approved ID that runs out during the rental is noticed', pg_temp.ready(:'r6', 'id') ->> 'open' = 'the ID runs out before the rental ends' and app.id_state(:'renter') #>> '{short,id}' = :'r6');
select test.throws('and asked for before paying', format($$select app.api('pay_begin', '{"account_id": "%s", "id": "%s", "token_sha256": "%s"}')$$, :'renter', :'r6', repeat('5c', 32)), 'runs out before this rental ends');

-- ---------------------------------------------------------------- the nearest free days
select l.slug, l.id as lid from app.listing l join app.rent_request q on q.listing_id = l.id where q.id = :'r6' \gset
select pg_temp.listing(:'lister', 'Tenor sax', '110') as other_item \gset
select app.api('quote', jsonb_build_object('slug', :'slug', 'start', pg_temp.d(3), 'end', pg_temp.d(4))) as qt \gset
select test.ok('taken days come with the nearest free ones, same length, none in the past', jsonb_array_length(:'qt'::jsonb -> 'near') = 3 and not exists (select from jsonb_array_elements(:'qt'::jsonb -> 'near') e
  where (e ->> 'start')::date < pg_temp.d(0) or (e ->> 'end')::date - (e ->> 'start')::date <> 1 or app.units_free((select l from app.listing l where l.id = :'lid'), (e ->> 'start')::date, (e ->> 'end')::date) < 1));
select test.ok('and with similar items that are free', jsonb_array_length(:'qt'::jsonb -> 'like') between 1 and 3 and not :'qt'::jsonb -> 'like' @> jsonb_build_array(jsonb_build_object('slug', :'slug')));
select test.ok('free days come without them', not app.api('quote', jsonb_build_object('slug', :'slug', 'start', pg_temp.d(20), 'end', pg_temp.d(21))) ? 'near');
update app.setting set value = 'false' where key = 'id_check_on';
