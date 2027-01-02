-- 0279 During a rental (REQ-150): extra days, a later return, a calendar nobody can read, a deposit that is not held, a new device, a problem.
select test.suite('gaps jan 1');
update app.setting set value = 'false' where key in ('id_check_on', 'require_lister_approval', 'payout_auto', 'rental_terms_required', 'skip_closed_days');
update app.setting set value = 'true' where key in ('extensions_on', 'extensions_at_once', 'instant_book_on', 'ical_on');
update app.setting set value = '90' where key = 'request_max_days';
select app.api('account_register', '{"email": "gjlister@example.test", "name": "Lou Lister", "password_hash": "x"}') ->> 'id' as l \gset
select app.api('account_register', '{"email": "gjrenter@example.test", "name": "Rae Renter", "password_hash": "x"}') ->> 'id' as r \gset
select app.api('account_register', '{"email": "gjother@example.test", "name": "Olly Other", "password_hash": "x"}') ->> 'id' as z \gset
update app.account set email_verified_at = now() where id in (:'l', :'r', :'z');
select test.mk_staff('GjSup', 'support') as sup \gset
select test.mk_staff('GjFin', 'finance') as fin \gset
create function pg_temp.d(n integer) returns date language sql as $$ select (now() at time zone 'America/Toronto')::date + n $$;
create function pg_temp.h(k text) returns text language sql as $$ select encode(sha256(convert_to(k, 'UTF8')), 'hex') $$;
create function pg_temp.pi(b jsonb, k text, s text) returns jsonb language sql as $$
  select app.payreq_settle((b ->> 'payreq_id')::uuid, jsonb_build_object('id', 'pi_' || k, 'status', s, 'amount', (b ->> 'amount_cents')::bigint, 'amount_received', (b ->> 'amount_cents')::bigint, 'currency', 'cad', 'charge_id', 'ch_' || k,
    'customer_id', 'cus_sp', 'method_id', 'pm_sp', 'card', '{"brand": "visa", "last4": "4242", "exp_month": 12, "exp_year": 2030, "funding": "credit"}'::jsonb)) $$;
create function pg_temp.pay(q uuid, r uuid, k text, x jsonb default '{}') returns jsonb language plpgsql as $$
declare b jsonb; begin b := app.api('pay_begin', jsonb_build_object('account_id', r, 'id', q, 'token_sha256', pg_temp.h(k), 'use_wallet', 'false') || x);
  perform app.payreq_attach((b ->> 'payreq_id')::uuid, 'pi_' || k); return pg_temp.pi(b, k, 'succeeded'); end $$;
create function pg_temp.begin(p_ref text, r uuid, k text) returns jsonb language plpgsql as $$
declare b jsonb; begin b := app.api('owed_begin', jsonb_build_object('account_id', r, 'reference', p_ref, 'token_sha256', pg_temp.h(k)));
  if b ? 'payreq_id' then perform app.payreq_attach((b ->> 'payreq_id')::uuid, 'pi_' || k); end if; return b; end $$;
create function pg_temp.q(p uuid) returns app.rent_request language sql as $$ select q from app.rent_request q where id = p $$;
create function pg_temp.owed(r uuid, q uuid) returns jsonb language sql as $$ select app.api('owed', jsonb_build_object('account_id', r, 'id', q)) $$;
create function pg_temp.item(l uuid, p_title text) returns text language plpgsql as $$
declare v uuid := (app.api('listing_start', jsonb_build_object('account_id', l)) ->> 'id')::uuid; begin
  perform app.api('listing_save', jsonb_build_object('account_id', l, 'id', v, 'fields', jsonb_build_object('title', p_title, 'category_id', 'music-gear', 'place_id', 'toronto', 'condition', 'good', 'price_day', '50', 'description', 'Clean, complete and ready to use for a gig or a week of practice.')));
  insert into app.listing_photo (listing_id, storage_key, content_type, bytes) values (v, 'listing/gj/' || replace(v::text, '-', '') || '.jpg', 'image/jpeg', 1000);
  perform app.api('listing_submit', jsonb_build_object('account_id', l, 'id', v));
  update app.listing set status = 'published', slug = coalesce(slug, 'gj-' || v) where id = v;  -- many items of one lister wait for a look; that is not what is tested here
  return (select slug from app.listing where id = v); end $$;
create function pg_temp.ask(r uuid, s text, a integer, b integer) returns uuid language sql as $$ select (app.api('request_create', jsonb_build_object('slug', s, 'account_id', r, 'start', pg_temp.d(a), 'end', pg_temp.d(b))) ->> 'id')::uuid $$;
/* a rental that is paid, on days a to b */
create function pg_temp.paid(l uuid, r uuid, s text, a integer, b integer, k text) returns uuid language plpgsql as $$
declare q uuid := pg_temp.ask(r, s, a, b); begin
  if (pg_temp.q(q)).status = 'new' then perform app.api('request_answer', jsonb_build_object('account_id', l, 'id', q, 'action', 'accept')); end if;
  perform pg_temp.pay(q, r, k); return q; end $$;
create function pg_temp.longer(r uuid, q uuid, n integer) returns jsonb language sql as $$ select app.api('extension_ask', jsonb_build_object('account_id', r, 'id', q, 'end', pg_temp.d(n), 'cards', false)) $$;
create function pg_temp.codes(j jsonb) returns text language sql as $$ select coalesce(string_agg(x ->> 'code', ' ' order by x ->> 'code'), '') from jsonb_array_elements(j -> 'notices') x $$;
create function pg_temp.free(p_slug text, a integer, b integer) returns integer language sql as $$ select app.units_free(l, pg_temp.d(a), pg_temp.d(b), null, null, null) from app.listing l where slug = p_slug $$;

-- ---------- extra days approve themselves
select pg_temp.item(:'l', 'Gj drum kit') as s1 \gset
select pg_temp.paid(:'l', :'r', :'s1', 2, 4, 'gj1') as q1 \gset
select pg_temp.longer(:'r', :'q1', 6) as e1 \gset
select test.eq('free days are agreed at once: two days at the 50 dollars a day that was booked', (:'e1'::jsonb #>> '{extension,status}') || ' ' || (select x.quote ->> 'subtotal_cents' from app.rental_extension x where request_id = :'q1'), 'accepted 10000');
select test.eq('the renter gets the amount to pay, the lister is told', pg_temp.codes(:'e1'), 'lister_extension_booked renter_extension_payment');
select test.ok('the email has the amount of the quote and the time to pay by', (:'e1'::jsonb #>> '{notices,0,data,total_cents}')::integer = (select (quote ->> 'total_cents')::integer from app.rental_extension where request_id = :'q1') and (:'e1'::jsonb #>> '{notices,0,data,pay_by}')::timestamptz between now() + interval '23 hours' and now() + interval '25 hours');
select test.ok('the days stand under Still to pay, and no card is charged by itself', pg_temp.owed(:'r', :'q1') #>> '{0,kind}' = 'extension' and not exists (select from jsonb_array_elements(app.api('extensions_due') -> 'charges') c join app.rental_extension x on x.id = (c ->> 'id')::uuid where x.request_id = :'q1'));
select test.eq('the rental ends as booked until it is paid', (pg_temp.q(:'q1')).end_date, pg_temp.d(4));
select test.eq('nobody else gets those days meanwhile', pg_temp.free(:'s1', 5, 6), 0);
select test.throws('a second person who asks for them hears no', format('select pg_temp.ask(%L, %L, 5, 6)', :'z', :'s1'), null);
select number as x1 from app.rental_extension where request_id = :'q1' \gset
select pg_temp.begin(:'x1', :'r', 'gj1x') as b1 \gset
select pg_temp.pi(:'b1', 'gj1x', 'succeeded');
select test.ok('paid: the rental ends two days later and costs 100 dollars more', (pg_temp.q(:'q1')).end_date = pg_temp.d(6) and (pg_temp.q(:'q1')).subtotal_cents = 25000);

-- somebody else has the days
select pg_temp.item(:'l', 'Gj bass amp') as s2 \gset
select pg_temp.paid(:'l', :'r', :'s2', 2, 4, 'gj2') as q2 \gset
select pg_temp.paid(:'l', :'z', :'s2', 7, 8, 'gj2z') as q2z \gset
select test.throws('days that somebody else booked are refused', format('select pg_temp.longer(%L, %L, 7)', :'r', :'q2'), 'The item is booked by someone else in those days. Choose an earlier day.');
select test.eq('up to the day before, it is a yes', pg_temp.longer(:'r', :'q2', 6) #>> '{extension,status}', 'accepted');
update app.rental_extension set pay_by = now() - interval '1 minute' where request_id = :'q2';
select app.api('extensions_due') as due \gset
select test.ok('not paid in time: the renter is told once, with the right reason', (select count(*) = 1 and bool_and((x -> 'data' ->> 'unpaid')::boolean) from jsonb_array_elements(:'due'::jsonb -> 'notices') x where x ->> 'code' = 'renter_extension_declined' and x -> 'data' ->> 'id' = :'q2') and app.api('extensions_due')::text not like '%' || :'q2' || '%');
select test.eq('and the days are free again', pg_temp.free(:'s2', 5, 6), 1);
select pg_temp.longer(:'r', :'q2', 6);
update app.rental_extension set status = 'lapsed', pay_by = now() where request_id = :'q2' and status = 'accepted';
select test.eq('after two that were not paid the lister is asked', pg_temp.longer(:'r', :'q2', 6) #>> '{extension,status}', 'asked');

-- paid after the time ran out, when the days had gone to somebody else: the days are not sold twice
select pg_temp.item(:'l', 'Gj cello') as s7 \gset
select pg_temp.paid(:'l', :'r', :'s7', 2, 4, 'gj7') as q7 \gset
select pg_temp.longer(:'r', :'q7', 6);
select number as x7 from app.rental_extension where request_id = :'q7' \gset
select pg_temp.begin(:'x7', :'r', 'gj7x') as b7 \gset
update app.rental_extension set status = 'lapsed', pay_by = now() where request_id = :'q7';
select pg_temp.paid(:'l', :'z', :'s7', 5, 6, 'gj7z') as q7z \gset
select pg_temp.pi(:'b7', 'gj7x', 'succeeded');
select test.ok('the rental keeps its days, and a person gives the money back', (pg_temp.q(:'q7')).end_date = pg_temp.d(4) and (pg_temp.q(:'q7')).subtotal_cents = 15000 and exists (select from app.todo where done_at is null and (title || coalesce(detail, '') || subject) like '%' || :'x7' || '%'));

-- the lister wants to be asked, or said no before
select pg_temp.item(:'l', 'Gj keyboard') as s3 \gset
select id as l3 from app.listing where slug = :'s3' \gset
select pg_temp.paid(:'l', :'r', :'s3', 2, 4, 'gj3') as q3 \gset
select app.api('listing_rental_set', jsonb_build_object('account_id', :'l', 'id', :'l3', 'fields', jsonb_build_object('extend_ask', true)));
select pg_temp.longer(:'r', :'q3', 5) as e3 \gset
select test.eq('a lister who wants to be asked is asked', (:'e3'::jsonb #>> '{extension,status}') || ' ' || pg_temp.codes(:'e3'), 'asked lister_extension_asked');
select app.api('extension_answer', jsonb_build_object('account_id', :'l', 'extension_id', :'e3'::jsonb #>> '{extension,id}', 'accept', false));
select app.api('listing_rental_set', jsonb_build_object('account_id', :'l', 'id', :'l3', 'fields', jsonb_build_object('extend_ask', false)));
select test.eq('after a no on this rental nothing approves itself', pg_temp.longer(:'r', :'q3', 5) #>> '{extension,status}', 'asked');

-- ---------- a calendar nobody can read
select pg_temp.item(:'l', 'Gj mixer') as s4 \gset
select id as l4 from app.listing where slug = :'s4' \gset
update app.listing set instant_book = true where id = :'l4';
insert into app.ical_import (listing_id, name, url) values (:'l4', 'Other site', 'https://calendar.example.test/a.ics') returning id as i4 \gset
-- both have a finished rental, so both may book at once
update app.rent_request set status = 'closed', closed_at = now() where id in (:'q2z', :'q3');
create function pg_temp.fail(i uuid, n integer) returns jsonb language plpgsql as $$ declare v jsonb := '[]'; begin for k in 1..n loop v := v || (app.api('ical_result', jsonb_build_object('id', i, 'error', 'Not found')) -> 'notices'); end loop; return v; end $$;
select pg_temp.fail(:'i4', 2);
select test.ok('two failures in a row change nothing', (app.api('listing_get', jsonb_build_object('slug', :'s4')) ->> 'instant_book')::boolean);
select pg_temp.fail(:'i4', 3) as f2 \gset
select test.ok('after the third, instant book is off for now and the lister is told once, with that', not (app.api('listing_get', jsonb_build_object('slug', :'s4')) ->> 'instant_book')::boolean and jsonb_array_length(:'f2') = 1 and (:'f2'::jsonb #>> '{0,data,instant}')::boolean);
select pg_temp.ask(:'r', :'s4', 2, 4) as q4 \gset
select test.eq('a booking becomes a request that the lister answers', (pg_temp.q(:'q4')).status, 'new');
select app.api('ical_result', jsonb_build_object('id', :'i4', 'events', '[]'::jsonb));
select pg_temp.ask(:'r', :'s4', 6, 7) as q4b \gset
select test.ok('it reads again: instant book is back, and the same renter books at once', (app.api('listing_get', jsonb_build_object('slug', :'s4')) ->> 'instant_book')::boolean and (pg_temp.q(:'q4b')).status = 'accepted');

-- ---------- when it is due back, and a later return
select pg_temp.item(:'l', 'Gj guitar') as s5 \gset
select id as l5 from app.listing where slug = :'s5' \gset
select pg_temp.paid(:'l', :'r', :'s5', 2, 3, 'gj5') as q5 \gset
select test.eq('with no return time it is the end of the last day', app.back_by(pg_temp.q(:'q5')), 'the end of ' || to_char(pg_temp.d(3), 'FMMon FMDD, YYYY'));
select app.api('listing_rental_set', jsonb_build_object('account_id', :'l', 'id', :'l5', 'fields', '{"return_by": "1080"}'::jsonb));
select test.ok('a rental booked before the listing had a time keeps its own', app.back_by(pg_temp.q(:'q5')) like 'the end of%');
select pg_temp.paid(:'l', :'r', :'s5', 5, 6, 'gj5b') as q5b \gset
select test.eq('a new one is due at that time', app.back_by(pg_temp.q(:'q5b')), to_char(pg_temp.d(6), 'FMMon FMDD') || ', 6:00 p.m.');
select test.ok('the emails and the page read the same words', app.api('rental_facts', jsonb_build_object('id', :'q5b')) ->> 'back_by' = app.back_by(pg_temp.q(:'q5b')) and app.api('request_view', jsonb_build_object('account_id', :'r', 'id', :'q5b')) #>> '{back,back_by}' = app.back_by(pg_temp.q(:'q5b')));
update app.rent_request set status = 'active', start_date = pg_temp.d(-3), end_date = pg_temp.d(-1), picked_up_at = now() - interval '3 days' where id = :'q5b';
select test.ok('it is late now', app.is_still_out(pg_temp.q(:'q5b')));
create function pg_temp.later(a uuid, q uuid, p_at timestamptz) returns jsonb language sql as $$ select app.api('rental_later', jsonb_build_object('account_id', a, 'id', q, 'at', p_at)) $$;
select test.throws('the renter does not give it to themselves', format('select pg_temp.later(%L, %L, now() + interval ''3 hours'')', :'r', :'q5b'), 'That rental was not found.');
select test.throws('a time that has gone by is refused', format('select pg_temp.later(%L, %L, now() - interval ''1 minute'')', :'l', :'q5b'), 'that is still to come');
select test.throws('more than two days is for extra days', format('select pg_temp.later(%L, %L, now() + interval ''50 hours'')', :'l', :'q5b'), 'A later return can be up to 48 hours later.');
select pg_temp.later(:'l', :'q5b', now() + interval '3 hours') as lt \gset
select test.eq('the lister gives three hours more, and the renter is told', pg_temp.codes(:'lt'), 'renter_return_agreed');
select test.ok('it is not late any more, and no reminder goes out', not app.is_still_out(pg_temp.q(:'q5b')) and app.api('tick_trust')::text not like '%' || :'q5b' || '%');
select test.throws('a charge for late days is refused before that time', format($$select app.api('claim_open', jsonb_build_object('account_id', %L, 'id', %L, 'kind', 'late', 'amount', '50', 'description', 'It came back later than the day agreed.'))$$, :'l', :'q5b'), 'so nothing is late before that time');
update app.rent_request set return_agreed_at = now() - interval '3 hours' where id = :'q5b';
select test.ok('after that time the reminder comes', app.api('tick_trust')::text like '%' || :'q5b' || '%');
select test.throws('our team says who agreed', format($$select app.door(%L, 'aal2', 'ops_do', 'request_later', jsonb_build_object('id', %L, 'at', now() + interval '5 hours', 'reason', ''))$$, :'sup', :'q5b'), 'Write who agreed to the later return, and how.');
select test.throws('Finance does not do it', format($$select app.door(%L, 'aal2', 'ops_do', 'request_later', jsonb_build_object('id', %L, 'at', now() + interval '5 hours', 'reason', 'By phone'))$$, :'fin', :'q5b'), null);
select app.door(:'sup', 'aal2', 'ops_do', 'request_later', jsonb_build_object('id', :'q5b', 'at', now() + interval '5 hours', 'reason', 'The lister said yes by phone')) as ls \gset
select test.eq('our team writes it down: both sides are told', pg_temp.codes(:'ls'), 'lister_return_agreed renter_return_agreed');
select pg_temp.item(:'l', 'Gj violin') as s6 \gset
select pg_temp.paid(:'l', :'r', :'s6', 2, 3, 'gj6') as q6 \gset
select pg_temp.paid(:'l', :'z', :'s6', 4, 5, 'gj6z') as q6z \gset
select test.throws('not into the days of the next renter', format('select pg_temp.later(%L, %L, %L)', :'l', :'q6', (pg_temp.d(4) + time '12:00') at time zone 'America/Toronto'), 'The item is booked by someone else before that time. Choose an earlier time.');

-- ---------- a deposit is named only when one is held
select test.eq('no hold: nothing is held', (app.api('rental_facts', jsonb_build_object('id', :'q6')) ->> 'held_cents')::integer, 0);
insert into app.payment (reference, party_id, kind, status, amount_cents, captured_cents, intent_id) values ((pg_temp.q(:'q6')).number, :'r', 'hold', 'authorized', 20000, 0, 'pi_gjhold') returning id as hold \gset
update app.rent_request set deposit_payment_id = :'hold' where id = :'q6';
select test.eq('a hold counts with its own amount', (app.api('rental_facts', jsonb_build_object('id', :'q6')) ->> 'held_cents')::integer, 20000);
update app.rent_request set deposit_released_at = now() where id = :'q6';
select test.eq('and no longer once it was let go', (app.api('rental_facts', jsonb_build_object('id', :'q6')) ->> 'held_cents')::integer, 0);

-- ---------- a problem during a rental
create function pg_temp.problem(a uuid, q uuid, k text, t text) returns jsonb language sql as $$ select app.api('rental_incident', jsonb_build_object('account_id', a, 'id', q, 'kind', k, 'text', t)) $$;
select test.throws('not before the first day', format('select pg_temp.problem(%L, %L, %L, %L)', :'r', :'q6', 'broken', 'It does not start'), 'from the first day until the item is back');
select test.throws('not by somebody else', format('select pg_temp.problem(%L, %L, %L, %L)', :'z', :'q5b', 'broken', 'It does not start'), 'That rental was not found.');
select test.throws('with a few words', format('select pg_temp.problem(%L, %L, %L, %L)', :'r', :'q5b', 'broken', ''), 'Write in a few words what happened.');
select pg_temp.problem(:'r', :'q5b', 'danger', '') as p1 \gset
select test.ok('someone is hurt: no words needed, our team and the lister are told, one to do with the address of the rental', pg_temp.codes(:'p1') = 'lister_rental_incident staff_rental_incident' and (select count(*) = 1 and bool_and(url = '/staff/requests/' || :'q5b' and priority = 1) from app.todo where subject = 'incident:' || :'q5b' and done_at is null));
select test.ok('the team gets an alert that opens the rental', exists (select from app.alert where staff_id = :'sup' and url = '/staff/requests/' || :'q5b' and title ilike '%' || (pg_temp.q(:'q5b')).number || '%'));
select count(*) as al from app.alert where url like '%' || :'q5b' \gset
select pg_temp.problem(:'r', :'q5b', 'broken', 'It does not start any more') as p2 \gset
select test.ok('reported again: the same to do, no second email or alert', pg_temp.codes(:'p2') = '' and (select count(*) = 1 and bool_and(detail like '%does not start%hurt%') from app.todo where subject = 'incident:' || :'q5b' and done_at is null) and (select count(*) from app.alert where url like '%' || :'q5b') = :al);

-- ---------- a new device
create function pg_temp.seen(a uuid, k text, t boolean) returns text language sql as $$ select coalesce(app.api('session_create', jsonb_build_object('account_id', a, 'token_hash', pg_temp.h(k || random()), 'days', 30, 'device_hash', pg_temp.h(k), 'device', 'Chrome on ' || k, 'tell', t)) #>> '{notice,data,device}', '') $$;
select test.eq('the first device is written down without an email', pg_temp.seen(:'z', 'a Mac', true), '');
select test.eq('the same device again: nothing', pg_temp.seen(:'z', 'a Mac', true), '');
select test.eq('a new one: the person is told which', pg_temp.seen(:'z', 'Windows', true), 'Chrome on Windows');
select test.eq('and only once', pg_temp.seen(:'z', 'Windows', true), '');
select test.eq('a link from their own inbox: nothing', pg_temp.seen(:'z', 'Linux', false), '');
select test.ok('no role reads the devices', not has_table_privilege('service_role', 'app.account_device', 'select') and not has_table_privilege('anon', 'app.account_device', 'select'));

-- ---------- the second look: what a separate reader found
create function pg_temp.out(l uuid, r uuid, p_title text, k text, a integer, b integer) returns uuid language plpgsql as $$
declare q uuid; s text; begin
  s := pg_temp.item(l, p_title); q := pg_temp.paid(l, r, s, 2, 3, k);
  update app.rent_request set status = 'active', start_date = pg_temp.d(a), end_date = pg_temp.d(b), picked_up_at = now() - interval '4 days' where id = q; return q; end $$;
create function pg_temp.sent(k text) returns jsonb language sql as $$ select app.api('etransfer_sent', jsonb_build_object('token_sha256', pg_temp.h(k))) $$;
create function pg_temp.link(p_ref text, r uuid, k text) returns jsonb language sql as $$ select app.api('owed_begin', jsonb_build_object('account_id', r, 'reference', p_ref, 'token_sha256', pg_temp.h(k))) $$;
create function pg_temp.said(j jsonb, q uuid, p_code text) returns boolean language sql as $$ select exists (select from jsonb_array_elements(j -> 'notices') x where x ->> 'code' = p_code and x -> 'data' ->> 'id' = q::text) $$;

-- (1) "I sent it" counts once, and does not stop the late reminders
select pg_temp.out(:'l', :'r', 'Gj organ', 'gj8', -3, -1) as q8 \gset
select pg_temp.longer(:'r', :'q8', 1);
select number as x8 from app.rental_extension where request_id = :'q8' \gset
select pg_temp.link(:'x8', :'r', 'gj8a');
select pg_temp.sent('gj8a');
select test.ok('days that were just agreed: no reminder in the hours to pay', not pg_temp.said(app.api('tick_trust'), :'q8', 'renter_late_return_first'));
update app.payment_request set sent_at = now() - interval '2 days', expires_at = now() + interval '1 day' where token_sha256 = pg_temp.h('gj8a');
select pg_temp.sent('gj8a');
select test.ok('pressed again on the second day: the three days still count from the first time', (select expires_at from app.payment_request where token_sha256 = pg_temp.h('gj8a')) <= now() + interval '1 day 1 minute');
update app.rental_extension set pay_by = now() - interval '1 minute' where request_id = :'q8';
select app.api('extensions_due');
select test.eq('the days are kept while the transfer is on its way', (select status from app.rental_extension where request_id = :'q8'), 'accepted');
-- a day further back: an end at midnight is still inside the grace hours until 2:00 am Toronto, and this failed every night
update app.rent_request set start_date = start_date - 1, end_date = end_date - 1 where id = :'q8';
select app.api('tick_trust') as t8 \gset
select test.ok('the time to pay is over: the reminder comes, also with a transfer that was reported, and not the final notice with it', pg_temp.said(:'t8', :'q8', 'renter_late_return_first') and not pg_temp.said(app.api('tick_trust'), :'q8', 'renter_late_return_final'));
update app.rent_request set start_date = start_date + 1, end_date = end_date + 1 where id = :'q8';
-- a new link, and the same button once more after the three days
update app.payment_request set sent_at = now() - interval '4 days', expires_at = now() - interval '1 day' where token_sha256 = pg_temp.h('gj8a');
select pg_temp.link(:'x8', :'r', 'gj8b');
select pg_temp.sent('gj8b');
select app.api('extensions_due') as d8 \gset
select test.ok('a new link does not start the three days again: the days are free, and the email asks about the transfer', (select status from app.rental_extension where request_id = :'q8') = 'lapsed' and exists (select from jsonb_array_elements(:'d8'::jsonb -> 'notices') x where x -> 'data' ->> 'id' = :'q8' and (x -> 'data' ->> 'sent')::boolean));

-- (9) the final notice comes its own hours after the first
update app.rent_request set late_first_at = null, end_date = pg_temp.d(-3), start_date = pg_temp.d(-5) where id = :'q8';
select test.ok('three days late after agreed days went unpaid: first the reminder', pg_temp.said(app.api('tick_trust'), :'q8', 'renter_late_return_first'));
select test.ok('a minute later no final notice', not pg_temp.said(app.api('tick_trust'), :'q8', 'renter_late_return_final'));
update app.rent_request set late_first_at = now() - interval '23 hours' where id = :'q8';
select test.ok('a day later it comes', pg_temp.said(app.api('tick_trust'), :'q8', 'renter_late_return_final'));

-- (2) only days that can still be paid
select pg_temp.out(:'l', :'r', 'Gj harp', 'gj9', -4, -3) as q9 \gset
select test.throws('a last day before today is refused', format('select pg_temp.longer(%L, %L, -1)', :'r', :'q9'), 'That day has passed. Choose today or a later day.');
select pg_temp.longer(:'r', :'q9', 0);
select test.eq('until today: pay by the end of today, never later', (select pay_by from app.rental_extension where request_id = :'q9'), least((select created_at + interval '24 hours' from app.rental_extension where request_id = :'q9'), (pg_temp.d(1))::timestamp at time zone 'America/Toronto'));
update app.rental_extension set status = 'asked', answered_at = null, pay_by = null, new_end = pg_temp.d(-1), no_card = true where request_id = :'q9' returning id as e9 \gset
select test.throws('the lister cannot agree to days that are over', format($$select app.api('extension_answer', jsonb_build_object('account_id', %L, 'extension_id', %L, 'accept', true))$$, :'l', :'e9'), 'The last day they asked for has passed. Ask them to choose a later day.');
update app.rental_extension set new_end = pg_temp.d(0) where id = :'e9';
select app.api('extension_answer', jsonb_build_object('account_id', :'l', 'extension_id', :'e9', 'accept', true));
select test.ok('a yes of the lister has the same limit', (select status = 'accepted' and pay_by <= (pg_temp.d(1))::timestamp at time zone 'America/Toronto' from app.rental_extension where id = :'e9'));

-- (6) the item is back before the time ran out: nobody is told to bring it back
select pg_temp.link((select number from app.rental_extension where id = :'e9'), :'r', 'gj9a');
select pg_temp.sent('gj9a');
update app.rent_request set status = 'returned', returned_at = now() where id = :'q9';
select test.eq('a transfer was reported, so a person matches it first', (select status from app.rental_extension where id = :'e9'), 'accepted');
update app.rental_extension set pay_by = now() - interval '1 minute' where id = :'e9';
update app.payment_request set sent_at = now() - interval '4 days' where token_sha256 = pg_temp.h('gj9a');
select app.api('extensions_due') as d9 \gset
select test.ok('the rental is over: no message, the days are off, and Finance decides on a late charge', :'d9' not like '%' || :'q9' || '%' and (select status from app.rental_extension where id = :'e9') = 'cancelled' and (select count(*) = 1 and bool_and(kind = 'extra_days_unpaid' and role = 'finance') from app.todo where subject = 'extra-days:' || :'e9' and done_at is null));

-- a second lister: a free plan holds ten listings
select app.api('account_register', '{"email": "gjlister2@example.test", "name": "Lea Lister", "password_hash": "x"}') ->> 'id' as l \gset
update app.account set email_verified_at = now() where id = :'l';

-- (4) the listing is locked in a statement of its own, before the free days are counted
select test.ok('the lock comes first', position('perform 1 from app.listing where id = q.listing_id for update;' in f) between 1 and position('app.units_free(' in f) and f !~ 'units_free\(\(select l from app.listing l where l.id = q.listing_id for update') from pg_get_functiondef('app.owed_paid()'::regprocedure) f;

-- (7) money after the time ran out never overrules a no
select pg_temp.item(:'l', 'Gj flute') as s10 \gset
select pg_temp.paid(:'l', :'r', :'s10', 2, 4, 'gj10') as q10 \gset
select pg_temp.longer(:'r', :'q10', 6);
select number as x10 from app.rental_extension where request_id = :'q10' \gset
select pg_temp.begin(:'x10', :'r', 'gj10x') as b10 \gset
update app.rental_extension set pay_by = now() - interval '1 minute' where request_id = :'q10';
select app.api('extensions_due');
select pg_temp.pi(:'b10', 'gj10x', 'succeeded');
select test.ok('paid a moment too late, with the days still free: they are not added, and a person gives the money back', (pg_temp.q(:'q10')).end_date = pg_temp.d(4) and (select status from app.rental_extension where number = :'x10') = 'lapsed' and exists (select from app.todo where done_at is null and (title || coalesce(detail, '') || subject) like '%' || :'x10' || '%'));

-- (5) a later return that reaches past the extra days stays
select pg_temp.item(:'l', 'Gj tuba') as s11 \gset
select pg_temp.paid(:'l', :'r', :'s11', 2, 3, 'gj11') as q11 \gset
select (pg_temp.d(5) + time '12:00') at time zone 'America/Toronto' as at11 \gset
select pg_temp.later(:'l', :'q11', :'at11');
select pg_temp.longer(:'r', :'q11', 4);
select number as x11 from app.rental_extension where request_id = :'q11' \gset
select pg_temp.pi(pg_temp.begin(:'x11', :'r', 'gj11x'), 'gj11x', 'succeeded');
select test.ok('a paid day does not take away the later time that was agreed', (pg_temp.q(:'q11')).end_date = pg_temp.d(4) and (pg_temp.q(:'q11')).return_agreed_at = :'at11'::timestamptz);
update app.rent_request set end_date = pg_temp.d(6) where id = :'q11';
select test.ok('a later end than that time replaces it', (pg_temp.q(:'q11')).return_agreed_at is null);

-- (10) a closed day in between
select pg_temp.item(:'l', 'Gj piano') as s12 \gset
select pg_temp.paid(:'l', :'r', :'s12', 2, 4, 'gj12') as q12 \gset
insert into app.closed_day (listing_id, kind, start_date) select id, 'date', pg_temp.d(5) from app.listing where slug = :'s12';
select test.eq('a day in between is closed: the lister is asked', pg_temp.longer(:'r', :'q12', 7) #>> '{extension,status}', 'asked');

-- (3) it turns to someone who is hurt
select pg_temp.out(:'l', :'r', 'Gj banjo', 'gj13', -1, 2) as q13 \gset
select pg_temp.problem(:'r', :'q13', 'other', 'The bag has a small tear') as a13 \gset
select pg_temp.problem(:'r', :'q13', 'broken', 'A string broke') as b13 \gset
select count(*) as n13 from app.alert where staff_id = :'sup' and url = '/staff/requests/' || :'q13' \gset
select pg_temp.problem(:'r', :'q13', 'danger', '') as c13 \gset
select test.ok('an earlier small report is open: someone is hurt still alerts and emails', pg_temp.codes(:'b13') = '' and pg_temp.codes(:'c13') = 'lister_rental_incident staff_rental_incident' and (select count(*) from app.alert where staff_id = :'sup' and url = '/staff/requests/' || :'q13') = :n13 + 1);
select pg_temp.problem(:'r', :'q13', 'broken', 'And the strap') as e13 \gset
select test.ok('a small one after it: no second email, and the to do still says that someone is hurt', pg_temp.codes(:'e13') = '' and (select title from app.todo where subject = 'incident:' || :'q13' and done_at is null) like '%someone is hurt%');

-- (11) two people who blocked each other
select pg_temp.out(:'l', :'z', 'Gj accordion', 'gj14', -1, 2) as q14 \gset
select test.ok('not blocked: the page says the lister reads it', not (app.api('request_view', jsonb_build_object('account_id', :'z', 'id', :'q14')) #>> '{back,team_only}')::boolean);
insert into app.member_block (blocker_id, blocked_id) values (:'z', :'l');
select pg_temp.problem(:'z', :'q14', 'broken', 'It does not play') as p14 \gset
select test.ok('blocked: only our team gets it, and the page, the email and the to do say so', pg_temp.codes(:'p14') = 'staff_rental_incident' and (:'p14'::jsonb #>> '{notices,0,data,team_only}')::boolean
  and (app.api('request_view', jsonb_build_object('account_id', :'z', 'id', :'q14')) #>> '{back,team_only}')::boolean and (select detail from app.todo where subject = 'incident:' || :'q14' and done_at is null) like '%only our team sees this report%'
  and not exists (select from app.rent_request_message where request_id = :'q14' and body like 'Problem reported%'));

-- ---------- the money look: 50 dollars a day, so each extra day adds 5000 to the rental
select app.api('account_register', '{"email": "gjlister3@example.test", "name": "Lin Lister", "password_hash": "x"}') ->> 'id' as l \gset
update app.account set email_verified_at = now() where id = :'l';
create function pg_temp.x(q uuid) returns app.rental_extension language sql as $$ select e from app.rental_extension e where request_id = q order by created_at desc limit 1 $$;
create function pg_temp.fin(s uuid, p_name text, p jsonb) returns jsonb language sql as $$ select app.door(s, 'aal2', 'staff_do', p_name, p) $$;
create function pg_temp.over(q uuid) returns void language sql as $$ update app.rental_extension set pay_by = now() - interval '1 minute' where request_id = q $$;
create function pg_temp.record(s uuid, q uuid, p_bank text) returns jsonb language sql as $$ select pg_temp.fin(s, 'etransfer_record', jsonb_build_object('reference', (pg_temp.x(q)).number, 'amount', app.dollars((pg_temp.x(q)).total_cents), 'bank_ref', p_bank, 'anyway', 'on')) $$;

-- (1) the money waits for a person when the time to pay runs out
select pg_temp.out(:'l', :'r', 'Gj oboe', 'gj20', -1, 0) as q20 \gset
select pg_temp.longer(:'r', :'q20', 2);
select app.bank_receipt_take(jsonb_build_object('ref', 'gj20@bank.example.test', 'amount_cents', (pg_temp.x(:'q20')).total_cents, 'sender_name', 'RAE RENTER', 'memo', '', 'bank_reference', 'GJBANK20', 'sent_at', now(), 'verified', true, 'deposited', true));
select pg_temp.over(:'q20'); select app.api('extensions_due');
select test.ok('an email from the bank that may be for these days waits for a person: the days are kept and still owed', (pg_temp.x(:'q20')).status = 'accepted' and app.owed_cents((pg_temp.x(:'q20')).number) = (pg_temp.x(:'q20')).total_cents);
select pg_temp.fin(:'fin', 'bank_receipt_settle', jsonb_build_object('id', (select id from app.bank_receipt where bank_reference = 'GJBANK20'), 'do', 'record', 'item', (pg_temp.x(:'q20')).number));
select test.eq('recorded: two days more, 10000 + 2 x 5000', (pg_temp.q(:'q20')).end_date || ' ' || (pg_temp.q(:'q20')).subtotal_cents, pg_temp.d(2) || ' 20000');
select pg_temp.out(:'l', :'r', 'Gj lute', 'gj20b', -3, 0) as q20b \gset
select pg_temp.longer(:'r', :'q20b', 2); select pg_temp.over(:'q20b'); select app.api('extensions_due');
select test.eq('with no such email the days are free again', (pg_temp.x(:'q20b')).status, 'lapsed');

-- (2) a transfer that did not work can be sent again
select pg_temp.out(:'l', :'r', 'Gj viola', 'gj21', -1, 0) as q21 \gset
select pg_temp.longer(:'r', :'q21', 1);
select pg_temp.link((pg_temp.x(:'q21')).number, :'r', 'gj21a'); select pg_temp.sent('gj21a');
update app.payment_request set sent_at = now() - interval '4 days', expires_at = now() - interval '1 day' where token_sha256 = pg_temp.h('gj21a');
select pg_temp.link((pg_temp.x(:'q21')).number, :'r', 'gj21b'); select pg_temp.sent('gj21b');
select pg_temp.over(:'q21');
select pg_temp.fin(:'fin', 'etransfer_declined', jsonb_build_object('reference', (pg_temp.x(:'q21')).number, 'reason', 'The bank sent it back.')) as n21 \gset
select test.ok('a no gives the hours to pay again, within the last extra day, and the email names the time', (pg_temp.x(:'q21')).pay_by between now() + interval '23 hours' and (pg_temp.d(2))::timestamp at time zone 'America/Toronto' and (:'n21'::jsonb #>> '{notices,0,data,pay_by}')::timestamptz = (pg_temp.x(:'q21')).pay_by);
select app.api('extensions_due');
select pg_temp.sent('gj21b'); select pg_temp.over(:'q21'); select app.api('extensions_due');
select test.ok('sent again: three new days, also with an older link', (pg_temp.x(:'q21')).status = 'accepted' and (select expires_at > now() + interval '2 days 23 hours' from app.payment_request where token_sha256 = pg_temp.h('gj21b')));

-- (3) reported in time, confirmed after the last day
update app.rent_request set start_date = pg_temp.d(-3), end_date = pg_temp.d(-2) where id = :'q21';
update app.rental_extension set old_end = pg_temp.d(-2), new_end = pg_temp.d(-1) where request_id = :'q21';
select test.throws('days that are over are not sent again', format($$select pg_temp.fin(%L, 'etransfer_declined', jsonb_build_object('reference', %L, 'reason', 'The bank sent it back.'))$$, :'fin', (pg_temp.x(:'q21')).number), 'These extra days are over, so the customer cannot send it again.');
select pg_temp.record(:'fin', :'q21', 'GJBANK21');
select test.eq('after its last day, still out: one day more, 10000 + 5000', (pg_temp.q(:'q21')).end_date || ' ' || (pg_temp.q(:'q21')).subtotal_cents, pg_temp.d(-1) || ' 15000');
-- after the return, with the lister paid out
select pg_temp.out(:'l', :'r', 'Gj sitar', 'gj22', -3, -2) as q22 \gset
select pg_temp.longer(:'r', :'q22', 0);
select pg_temp.link((pg_temp.x(:'q22')).number, :'r', 'gj22a'); select pg_temp.sent('gj22a');
select (pg_temp.q(:'q22')).lister_earnings_cents as g22 \gset
update app.rent_request set status = 'returned', returned_at = now() where id = :'q22';
insert into app.payout (party_id, reference, amount_cents, eligible_at) values (:'l', (pg_temp.q(:'q22')).number, :g22, now()) returning id as po \gset
update app.rent_request set status = 'closed', closed_at = now(), payout_id = :'po' where id = :'q22';
select pg_temp.over(:'q22'); select app.api('extensions_due');
select test.ok('closed: the days stay open, the list Waiting for an e-Transfer has them, and nobody reads "never paid"', (select o.cents from app.owed_open() o where o.ref = (pg_temp.x(:'q22')).number) = (pg_temp.x(:'q22')).total_cents and not app.todo_open('extra-days:' || (pg_temp.x(:'q22')).id));
select pg_temp.record(:'fin', :'q22', 'GJBANK22');
select test.eq('recorded after the return: two days more, 10000 + 2 x 5000, and the lister earns 9000 more', (pg_temp.q(:'q22')).end_date || ' ' || (pg_temp.q(:'q22')).subtotal_cents || ' ' || (pg_temp.q(:'q22')).lister_earnings_cents - :g22, pg_temp.d(0) || ' 20000 9000');
select test.eq('Finance pays the lister that part', (select title from app.todo where subject = 'extra-days-payout:' || (pg_temp.x(:'q22')).id and done_at is null), 'Extra days on rental ' || (pg_temp.q(:'q22')).number || ' were paid after the lister was paid out: pay the lister $90.00');
select test.eq('the renter gets a receipt, not "keep it until"', (select pg_temp.codes(jsonb_build_object('notices', f.notices)) from app.payment_request f where f.reference = (pg_temp.x(:'q22')).number and f.status = 'paid'), 'lister_extension_booked renter_balance_paid');
-- cancelled
select pg_temp.out(:'l', :'r', 'Gj zither', 'gj23', -3, 0) as q23 \gset
select pg_temp.longer(:'r', :'q23', 1);
select pg_temp.link((pg_temp.x(:'q23')).number, :'r', 'gj23a'); select pg_temp.sent('gj23a');
update app.rent_request set status = 'cancelled' where id = :'q23';
select test.ok('cancelled: Finance gives the money back, and no to do asks to record it', (select title like 'Rental % was cancelled while an e-Transfer of $' || app.dollars((pg_temp.x(:'q23')).total_cents) || ' for its extra days (AJE-%) was on its way. Give it back when it arrives' and role = 'finance' from app.todo where subject = 'extra-days-back:' || (pg_temp.x(:'q23')).id and done_at is null)
  and not app.todo_open('etransfer:' || (pg_temp.x(:'q23')).number) and (pg_temp.x(:'q23')).status = 'cancelled');
select test.throws('it is not recorded on it', format('select pg_temp.record(%L, %L, %L)', :'fin', :'q23', 'GJBANK23'), 'or give the money back.');

-- (4) no late charge for days whose money is on its way
select pg_temp.out(:'l', :'r', 'Gj lyre', 'gj24', -3, -1) as q24 \gset
select format($$select app.api('claim_open', jsonb_build_object('account_id', %L, 'id', %L, 'kind', 'late', 'amount', '50', 'description', 'It came back later than the day agreed.'))$$, :'l', :'q24') as late24 \gset
create function pg_temp.opens(s text) returns boolean language plpgsql as $$ begin execute s; return true; end $$;
create function pg_temp.late(l uuid, q uuid) returns text language sql as $$ select app.api('claim_view', jsonb_build_object('account_id', l, 'id', q)) ->> 'late_days' $$;
select pg_temp.longer(:'r', :'q24', 1);
select pg_temp.link((pg_temp.x(:'q24')).number, :'r', 'gj24a'); select pg_temp.sent('gj24a');
update app.rent_request set status = 'returned', returned_at = now() where id = :'q24';
select test.throws('back before the extra days end: refused', :'late24', 'Extra days until ' || to_char(pg_temp.d(1), 'FMMonth FMDD') || ' were agreed and wait for their payment, so nothing is late before they end.');
select test.eq('no late day', pg_temp.late(:'l', :'q24'), '0');
update app.payment_request set sent_at = now() - interval '4 days', expires_at = now() - interval '1 day' where token_sha256 = pg_temp.h('gj24a');
select pg_temp.over(:'q24'); select app.api('extensions_due');
select test.ok('the money never came: one late day, Finance is asked, and the charge can be opened', pg_temp.late(:'l', :'q24') = '1' and app.todo_open('extra-days:' || (pg_temp.x(:'q24')).id) and pg_temp.opens(:'late24'));

-- (5) back inside a later time that was agreed
select pg_temp.out(:'l', :'r', 'Gj bongo', 'gj25', -3, -1) as q25 \gset
select pg_temp.later(:'l', :'q25', now() + interval '3 hours');
select pg_temp.longer(:'r', :'q25', 1);
update app.rent_request set status = 'returned', returned_at = now() where id = :'q25';
select test.ok('three hours before that time: nobody is asked to add a late charge', (pg_temp.x(:'q25')).status = 'cancelled' and not app.todo_open('extra-days:' || (pg_temp.x(:'q25')).id));
update app.rent_request set return_agreed_at = now() - interval '1 hour' where id = :'q25';
select app.extra_days_kept(pg_temp.q(:'q25'), pg_temp.x(:'q25'));
select test.ok('an hour after it: Finance is asked', app.todo_open('extra-days:' || (pg_temp.x(:'q25')).id));

-- ---------- a failed job stays until it runs well, and one that is gone is forgotten
select app.heal_tick_report('[{"name": "gj_weekly", "ok": false, "error": "timeout"}, {"name": "gj_gone", "ok": false, "error": "timeout"}]', now() - interval '5 hours');
select test.ok('five hours later it is still a problem', exists (select from app.heal_signals(now()) g where g.key = 'gj_weekly'));
select app.api('heal_tick_report', '{"jobs": [{"name": "gj_other", "ok": true}]}');
select test.ok('a report without the plan forgets nothing', exists (select from app.heal_tick_run where job = 'gj_gone'));
select app.api('heal_tick_report', '{"jobs": [{"plan": ["gj_weekly", "gj_other"]}, {"name": "gj_other", "ok": true}]}');
select test.ok('with the plan the job that is gone is forgotten, the other stays', not exists (select from app.heal_tick_run where job = 'gj_gone') and exists (select from app.heal_tick_run where job = 'gj_weekly' and not ok));
delete from app.heal_tick_run where job like 'gj\_%';

-- ---------- what is still owed: 200 changed rentals in one quick read, with the amount of the one rule
begin;
insert into app.rent_request (number, listing_id, renter_id, lister_id, start_date, end_date, status, price_day_cents, subtotal_cents)
  select 'AJ-GJS-' || n, (select id from app.listing where slug = :'s1'), :'r', (select account_id from app.listing where slug = :'s1'), pg_temp.d(100 + n), pg_temp.d(100 + n), 'confirmed', 5000, 5000 from generate_series(1, 200) n;
insert into app.rental_change (request_id, before, after, delta_cents, fee_cents, commission_cents, tax_cents, earnings_cents, settles)
  select q.id, '{}', '{}', 1000 + 10 * k, 0, 0, 0, 0, true from app.rent_request q, generate_series(1, 2) k where q.number like 'AJ-GJS-%';
-- every fourth one is paid
insert into app.payment (reference, party_id, kind, status, amount_cents, captured_cents, intent_id)
  select c.number, :'r', 'charge', 'succeeded', 2030, 2030, 'pi_gjs' || c.number from app.rental_change c join app.rent_request q on q.id = c.request_id where q.number like 'AJ-GJS-%' and substr(q.number, 8)::integer % 4 = 0 and c.delta_cents = 1010;
select clock_timestamp() as t0 \gset
select count(*) as n_open, sum(o.cents) as sum_open from app.owed_open() o join app.rental_change c on c.number = o.ref join app.rent_request q on q.id = c.request_id where q.number like 'AJ-GJS-%' \gset
select extract(epoch from clock_timestamp() - :'t0'::timestamptz) < 2 as quick \gset
select (select count(*) from app.owed_open() o where o.ref ~ '^AJ[MEXD]-' and not exists (select from app.payment_back b where b.reference = o.ref and b.settled_at is null) and o.cents <> app.owed_cents(o.ref))
     + (select count(*) from (select distinct on (x.request_id) x.number from app.rental_change x join app.rent_request q on q.id = x.request_id where x.settles and q.status in ('confirmed', 'active', 'returned', 'closed') and upper(q.currency) = 'CAD' order by x.request_id, x.created_at desc) d
          where app.owed_cents(d.number) > 0 and not exists (select from app.owed_open() o where o.ref = d.number)) as n_wrong, (select count(*) from app.owed_open() o where o.party_id is distinct from app.owed_party(o.ref)) as n_party \gset
rollback;
select test.ok('the 150 that are open are there with both changes, the 50 that were paid are not', :n_open = 150 and :sum_open = 150 * 2030, :'n_open' || ' ' || :'sum_open');
select test.ok('read in less than two seconds', :'quick'::boolean);
select test.ok('each amount is the one of app.owed_cents, none is missing, and the person is the same', :n_wrong = 0 and :n_party = 0, :'n_wrong' || ' ' || :'n_party');
