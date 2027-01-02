-- 0289 Changes both sides agree to, a quote in one guided step, a step put right, Rent requests for Marketing (REQ-150).
select test.suite('rental gaps');
update app.setting set value = 'false' where key in ('id_check_on', 'require_lister_approval', 'payout_auto', 'rental_terms_required', 'skip_closed_days');
update app.setting set value = 'true' where key in ('extensions_on', 'extensions_at_once');
update app.setting set value = '90' where key = 'request_max_days';
select app.api('account_register', '{"email": "rglister@example.test", "name": "Lou Lister", "password_hash": "x"}') ->> 'id' as l \gset
select app.api('account_register', '{"email": "rgrenter@example.test", "name": "Rae Renter", "password_hash": "x"}') ->> 'id' as r \gset
select app.api('account_register', '{"email": "rgother@example.test", "name": "Olly Other", "password_hash": "x"}') ->> 'id' as z \gset
update app.account set email_verified_at = now() where id in (:'l', :'r', :'z');
select test.mk_staff('RgSup', 'support') as sup \gset
select test.mk_staff('RgFin', 'finance') as fin \gset
select test.mk_staff('RgMkt', 'marketing') as mkt \gset
select test.mk_staff('RgMk2', 'marketing') as mk2 \gset
select test.mk_staff('RgAdm', 'admin') as adm \gset
create function pg_temp.d(n integer) returns date language sql as $$ select (now() at time zone 'America/Toronto')::date + n $$;
create function pg_temp.h(k text) returns text language sql as $$ select encode(sha256(convert_to(k, 'UTF8')), 'hex') $$;
create function pg_temp.pi(b jsonb, k text, s text) returns jsonb language sql as $$
  select app.payreq_settle((b ->> 'payreq_id')::uuid, jsonb_build_object('id', 'pi_' || k, 'status', s, 'amount', (b ->> 'amount_cents')::bigint, 'amount_received', (b ->> 'amount_cents')::bigint, 'currency', 'cad', 'charge_id', 'ch_' || k,
    'customer_id', 'cus_rg', 'method_id', 'pm_rg', 'card', '{"brand": "visa", "last4": "4242", "exp_month": 12, "exp_year": 2030, "funding": "credit"}'::jsonb)) $$;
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
  insert into app.listing_photo (listing_id, storage_key, content_type, bytes) values (v, 'listing/rg/' || replace(v::text, '-', '') || '.jpg', 'image/jpeg', 1000);
  perform app.api('listing_submit', jsonb_build_object('account_id', l, 'id', v));
  update app.listing set status = 'published', slug = coalesce(slug, 'rg-' || v) where id = v;  -- many items of one lister wait for a look; that is not what is tested here
  return (select slug from app.listing where id = v); end $$;
create function pg_temp.ask(r uuid, s text, a integer, b integer) returns uuid language sql as $$ select (app.api('request_create', jsonb_build_object('slug', s, 'account_id', r, 'start', pg_temp.d(a), 'end', pg_temp.d(b))) ->> 'id')::uuid $$;
/* a rental that is paid, on days a to b */
create function pg_temp.paid(l uuid, r uuid, s text, a integer, b integer, k text) returns uuid language plpgsql as $$
declare q uuid := pg_temp.ask(r, s, a, b); begin
  if (pg_temp.q(q)).status = 'new' then perform app.api('request_answer', jsonb_build_object('account_id', l, 'id', q, 'action', 'accept')); end if;
  perform pg_temp.pay(q, r, k); return q; end $$;
create function pg_temp.codes(j jsonb) returns text language sql as $$ select coalesce(string_agg(x ->> 'code', ' ' order by x ->> 'code'), '') from jsonb_array_elements(j -> 'notices') x $$;
create function pg_temp.wants(a uuid, q uuid, p_from integer, p_to integer, p_price text default null) returns jsonb language sql as $$ select app.api('change_propose', jsonb_strip_nulls(jsonb_build_object('account_id', a, 'id', q, 'start', pg_temp.d(p_from), 'end', pg_temp.d(p_to), 'price', p_price, 'note', 'Call me on 416 555 0199'))) $$;
create function pg_temp.says(a uuid, v jsonb, p_yes boolean) returns jsonb language sql as $$ select app.api('change_answer', jsonb_build_object('account_id', a, 'proposal_id', v ->> 'id', 'accept', p_yes)) $$;
create function pg_temp.pr(v jsonb) returns app.rental_proposal language sql as $$ select x from app.rental_proposal x where id = (v ->> 'id')::uuid $$;
create function pg_temp.staff(s uuid, p_call text, n text, q uuid, p jsonb default '{}') returns jsonb language sql as $$ select app.door(s, 'aal2', p_call, n, jsonb_build_object('id', q) || p) $$;

-- ---------- a change that either side proposes
select pg_temp.item(:'l', 'Rg drum kit') as s1 \gset
select pg_temp.paid(:'l', :'r', :'s1', 5, 8, 'rg1') as q1 \gset
select (pg_temp.q(:'q1')).total_cents as t1 \gset
select app.api('change_price', jsonb_build_object('account_id', :'r', 'id', :'q1', 'start', pg_temp.d(5), 'end', pg_temp.d(6))) as pv \gset
select test.ok('the price of other days is shown before anything is asked, and nothing changes', (:'pv'::jsonb ->> 'new_cents')::integer < (:'pv'::jsonb ->> 'old_cents')::integer and (:'pv'::jsonb ->> 'old_cents')::integer = :t1 and (pg_temp.q(:'q1')).end_date = pg_temp.d(8) and not exists (select from app.rental_change where request_id = :'q1') and not exists (select from app.refund_ask where request_id = :'q1'));
select test.throws('somebody else sees no price', format($$select app.api('change_price', '{"account_id": "%s", "id": "%s"}')$$, :'z', :'q1'), 'not found');
select pg_temp.wants(:'r', :'q1', 5, 6) as c1 \gset
select test.eq('the renter asks for fewer days: only the lister is asked', pg_temp.codes(:'c1'), 'lister_change_asked');
select test.ok('a phone number in the note is hidden, and the lister reads what they would keep, never the total', (:'c1'::jsonb #>> '{notices,0,data,note}') ~ 'hidden' and (:'c1'::jsonb #>> '{notices,0,data,new_cents}')::integer = 9000 and (:'c1'::jsonb #>> '{notices,0,to,0}') = 'rglister@example.test');
select test.eq('it waits a day', round(extract(epoch from (pg_temp.pr(:'c1')).expires_at - now()) / 3600), 24);
select test.eq('the rental stays as it is until there is a yes', (pg_temp.q(:'q1')).end_date, pg_temp.d(8));
select test.throws('one change at a time', format('select pg_temp.wants(%L, %L, 5, 7)', :'l', :'q1'), 'already waits');
select test.throws('the lister who was asked is the only one who says yes: the renter takes it back instead', format('select pg_temp.says(%L, %L, true)', :'z', :'c1'), 'not found');
select app.api('change_view', jsonb_build_object('account_id', :'l', 'id', :'q1')) as lv \gset
select test.ok('the lister sees the buttons and their own amounts only', (:'lv'::jsonb #>> '{list,0,can_answer}')::boolean and not (:'lv'::jsonb #>> '{list,0,can_withdraw}')::boolean and not (:'lv'::jsonb #> '{list,0}') ? 'total_cents' and not (:'lv'::jsonb ->> 'can_ask')::boolean);
select app.api('change_view', jsonb_build_object('account_id', :'r', 'id', :'q1')) as rv \gset
select test.ok('the renter sees the total only', not (:'rv'::jsonb #> '{list,0}') ? 'keep_cents' and (:'rv'::jsonb #>> '{list,0,can_withdraw}')::boolean);
select test.ok('a stranger sees nothing', app.api('change_view', jsonb_build_object('account_id', :'z', 'id', :'q1')) is null or app.api('change_view', jsonb_build_object('account_id', :'z', 'id', :'q1')) = 'null');
select pg_temp.says(:'l', :'c1', true) as y1 \gset
select test.eq('yes: both sides are told', pg_temp.codes(:'y1'), 'lister_price_changed renter_price_changed');
select test.ok('the days and the price are the ones that were asked', (pg_temp.q(:'q1')).end_date = pg_temp.d(6) and (pg_temp.q(:'q1')).total_cents = (:'pv'::jsonb ->> 'new_cents')::integer);
select test.ok('the money back is one refund that waits for a person', (select count(*) = 1 and bool_and(status = 'waiting' and change and amount_cents = :t1 - (:'pv'::jsonb ->> 'new_cents')::integer) from app.refund_ask where request_id = :'q1'));
select test.throws('a second yes does nothing', format('select pg_temp.says(%L, %L, true)', :'l', :'c1'), 'already answered');
select test.throws('more days at the end have their own way', format('select pg_temp.wants(%L, %L, 5, 9)', :'r', :'q1'), 'Keep it longer');
select test.throws('a renter names no price', format($$select pg_temp.wants(%L, %L, 5, 6, '20')$$, :'r', :'q1'), 'another price in the messages');
-- a no
select pg_temp.wants(:'l', :'q1', 7, 8) as c2 \gset
select test.eq('the lister asks for other days: the renter is asked', pg_temp.codes(:'c2'), 'renter_change_asked');
select pg_temp.says(:'r', :'c2', false) as y2 \gset
select test.ok('no: the lister is told and nothing moved', pg_temp.codes(:'y2') = 'lister_change_ended' and (pg_temp.q(:'q1')).start_date = pg_temp.d(5));
-- taken back
select pg_temp.wants(:'l', :'q1', 5, 6, '80') as c3 \gset
select test.eq('taken back: the one who was asked is told', pg_temp.codes(pg_temp.says(:'l', :'c3', true)), 'renter_change_ended');
select test.eq('and the price is the same', (pg_temp.pr(:'c3')).status, 'withdrawn');
-- time runs out, with a reminder only when its hours are set
select pg_temp.wants(:'l', :'q1', 5, 6, '120') as c4 \gset
update app.rental_proposal set created_at = now() - interval '20 hours', expires_at = now() + interval '3 hours' where id = (:'c4'::jsonb ->> 'id')::uuid;
create function pg_temp.noon() returns timestamptz language sql as $$ select (pg_temp.d(0) + time '12:00') at time zone 'America/Toronto' $$;
update app.rental_proposal set created_at = pg_temp.noon() - interval '20 hours', expires_at = pg_temp.noon() + interval '3 hours' where id = (:'c4'::jsonb ->> 'id')::uuid;
update app.setting set value = '0' where key = 'change_remind_hours';
select test.eq('no reminder leaves until an Admin sets its hours', app.proposals_due(pg_temp.noon()), '[]'::jsonb);
update app.setting set value = '6' where key = 'change_remind_hours';
select test.ok('with hours: one reminder, once', (select count(*) = 1 and bool_and((e #>> '{data,again}')::boolean) from jsonb_array_elements(app.proposals_due(pg_temp.noon())) e) and app.proposals_due(pg_temp.noon()) = '[]');
select jsonb_build_object('notices', app.proposals_due(pg_temp.noon() + interval '4 hours')) as x4 \gset
select test.eq('the time ran out: both sides are told', pg_temp.codes(:'x4'), 'lister_change_ended renter_change_ended');
select test.ok('the rental stays as it was', (pg_temp.pr(:'c4')).status = 'expired' and (pg_temp.q(:'q1')).subtotal_cents = 10000);
update app.setting set value = '0' where key = 'change_remind_hours';
select test.throws('a yes after that is refused', format('select pg_temp.says(%L, %L, true)', :'r', :'c4'), 'already answered');
-- days that somebody else has
select pg_temp.paid(:'l', :'z', :'s1', 10, 11, 'rg1b') as q1b \gset
select test.throws('days that are taken are refused at once', format('select pg_temp.wants(%L, %L, 9, 10)', :'l', :'q1'), null);
-- our team asks one side
select pg_temp.staff(:'sup', 'ops_do', 'request_propose', :'q1', jsonb_build_object('to', 'renter', 'price', '150')) as c5 \gset
select test.eq('our team asks the renter', pg_temp.codes(:'c5'), 'renter_change_asked');
select test.ok('the page of the team shows it with both amounts', (select (e ->> 'total_cents') is not null and (e ->> 'keep_cents')::integer = 13500 from jsonb_array_elements(pg_temp.staff(:'sup', 'staff_read', 'request_more', :'q1') -> 'proposals') e limit 1));
select pg_temp.says(:'r', :'c5', false) as y5 \gset
select test.ok('a no to our team is a to do for Support', pg_temp.codes(:'y5') = '' and exists (select from app.todo where subject = 'change_no:' || (:'c5'::jsonb ->> 'id') and done_at is null and role = 'support'));
select pg_temp.staff(:'sup', 'ops_do', 'request_propose', :'q1', jsonb_build_object('to', 'renter', 'price', '250')) as c6 \gset
select pg_temp.says(:'r', :'c6', true) as y6 \gset
select test.ok('yes to more: the rest stands under Still to pay, nothing is charged', (pg_temp.q(:'q1')).subtotal_cents = 25000 and pg_temp.owed(:'r', :'q1') #>> '{0,kind}' = 'change');
select test.throws('our team names who has to say yes', format($$select pg_temp.staff(%L, 'ops_do', 'request_propose', %L, '{"price": "90"}')$$, :'sup', :'q1'), 'who has to say yes');
select test.throws('the limit on a lower price holds for what our team asks', format($$select pg_temp.staff(%L, 'ops_do', 'request_propose', %L, '{"to": "lister", "price": "20"}')$$, :'sup', :'q1'), 'needs an Admin');
-- the rental changed another way
select pg_temp.wants(:'l', :'q1', 5, 6, '140') as c7 \gset
select pg_temp.staff(:'adm', 'ops_do', 'request_change', :'q1', '{"price": "145", "tell": false}');
select test.eq('a change by our team ends the one that waited', (pg_temp.pr(:'c7')).status, 'ended');
select jsonb_build_object('notices', app.proposals_due()) as x7 \gset
select test.ok('the side that asked hears it, once, and the other side nothing', pg_temp.codes(:'x7') = 'lister_change_ended' and :'x7'::jsonb #>> '{notices,0,data,how}' = 'ended' and app.proposals_due() = '[]');
select pg_temp.staff(:'sup', 'ops_do', 'request_propose', :'q1', '{"to": "renter", "price": "150"}') as c8 \gset
select pg_temp.staff(:'adm', 'ops_do', 'request_change', :'q1', '{"price": "146", "tell": false}');
select test.eq('no member is told of an ask of our team', app.proposals_due(), '[]'::jsonb);
select test.ok('what our team asked is a to do for Support', exists (select from app.todo where subject = 'change_no:' || (:'c8'::jsonb ->> 'id') and done_at is null and role = 'support' and title ~ 'changed before'));
select test.throws('our way to save at once still needs the role', format($$select pg_temp.staff(%L, 'ops_do', 'request_change', %L, '{"price": "140", "by": "lister"}')$$, :'mkt', :'q1'), 'role cannot');
select test.throws('and its limit holds whatever is sent', format($$select pg_temp.staff(%L, 'ops_do', 'request_change', %L, '{"price": "20", "by": "lister"}')$$, :'sup', :'q1'), 'needs an Admin');
-- two people who blocked each other
insert into app.member_block (blocker_id, blocked_id) values (:'l', :'r');
select test.throws('no change is asked between two people who blocked each other', format('select pg_temp.wants(%L, %L, 5, 5)', :'r', :'q1'), 'closed');
delete from app.member_block where blocker_id = :'l';
select test.throws('an Admin in a member''s account does not say yes for them', format($$select app.act_as_guard('change_answer', '{"_act_as": "%s", "account_id": "%s"}')$$, :'adm', :'r'), null);

-- ---------- a quote in one guided step
select pg_temp.item(:'l', 'Rg bass amp') as s2 \gset
select pg_temp.ask(:'r', :'s2', 5, 7) as q2 \gset
select pg_temp.staff(:'sup', 'staff_read', 'request_quote', :'q2') as w1 \gset
select test.ok('the preview has the price of the listing, and nothing is sent', (:'w1'::jsonb #>> '{quote,rental_cents}')::integer = 15000 and (pg_temp.q(:'q2')).status = 'new' and not exists (select from app.rent_offer where request_id = :'q2'));
select test.ok('the list says what is missing', (select not (e ->> 'done')::boolean and e ->> 'hint' ~ 'Write who agreed' from jsonb_array_elements(:'w1'::jsonb -> 'lines') e where e ->> 'key' = 'agreed') and (select not (e ->> 'done')::boolean and e ->> 'who' = 'the lister' from jsonb_array_elements(:'w1'::jsonb -> 'lines') e where e ->> 'key' = 'place'));
select app.door(:'sup', 'aal2', 'staff_do', 'draft_save', jsonb_build_object('kind', 'quote', 'title', 'Quote', 'data', jsonb_build_object('request_id', :'q2', 'price', '120', 'agreed', '')));
select pg_temp.staff(:'sup', 'staff_read', 'request_quote', :'q2') as w2 \gset
select test.ok('a half filled draft comes back with its price', :'w2'::jsonb #>> '{form,price}' = '120' and (:'w2'::jsonb #>> '{quote,rental_cents}')::integer = 12000 and :'w2'::jsonb ->> 'saved_at' is not null);
select test.ok('the draft of one person is not shown to another', pg_temp.staff(:'adm', 'staff_read', 'request_quote', :'q2') ->> 'saved_at' is null);
select test.ok('days that are wrong are said, not thrown', pg_temp.staff(:'sup', 'staff_read', 'request_quote', :'q2', jsonb_build_object('start', 'x')) #>> '{quote,problem}' = 'Check the days and the price.');
select test.ok('a price far below the listing is said in the preview', pg_temp.staff(:'sup', 'staff_read', 'request_quote', :'q2', '{"price": "20"}') #>> '{quote,problem}' ~ 'needs an Admin');
select test.throws('it is not sent without the yes of the lister', format($$select pg_temp.staff(%L, 'ops_do', 'request_offer', %L, '{"price": "120"}')$$, :'sup', :'q2'), 'Write who agreed');
select test.throws('nor far below the listing', format($$select pg_temp.staff(%L, 'ops_do', 'request_offer', %L, '{"price": "20", "agreed": "Lou by phone"}')$$, :'sup', :'q2'), 'needs an Admin');
select pg_temp.staff(:'mkt', 'ops_do', 'request_offer', :'q2', '{"price": "120", "agreed": "Lou by phone today", "note": "With a stand."}') as o2 \gset
select test.ok('sales sends it: the renter gets the offer, the lister is told', pg_temp.codes(:'o2') = 'lister_price_changed rent_offer_ready' and (pg_temp.q(:'q2')).status = 'offered' and (pg_temp.q(:'q2')).answered_by = 'staff');
select test.ok('the note is from our team, and the reason stays with us', (select count(*) = 1 from app.rent_request_message where request_id = :'q2' and from_role = 'staff' and not staff_only and body = 'With a stand.') and exists (select from app.rent_request_message where request_id = :'q2' and staff_only and body ~ 'Lou by phone'));
select app.api('request_offer_answer', jsonb_build_object('account_id', :'r', 'id', :'q2', 'accept', true));
select test.ok('the renter says yes as to any offer', (pg_temp.q(:'q2')).status = 'accepted');
select test.throws('a request that is past the offer has no quote', format($$select pg_temp.staff(%L, 'staff_read', 'request_quote', %L)$$, :'sup', :'q2'), 'past the offer');

-- ---------- Marketing is sales
select test.ok('sales opens Rent requests: what is not booked yet', jsonb_path_exists(app.door(:'mk2', 'aal2', 'staff_read', 'requests'), '$[*] ? (@.id == $i)', jsonb_build_object('i', :'q2')) and not jsonb_path_exists(app.door(:'mk2', 'aal2', 'staff_read', 'requests'), '$[*] ? (@.id == $i)', jsonb_build_object('i', :'q1')));
select test.ok('a booked rental of a colleague stays closed', coalesce(pg_temp.staff(:'mk2', 'staff_read', 'request', :'q1'), 'null') = 'null' and coalesce(pg_temp.staff(:'mk2', 'staff_read', 'request_more', :'q1'), 'null') = 'null');
select test.throws('nor its phone number', format($$select app.door(%L, 'aal2', 'staff_read', 'call_target', '{"kind": "request", "id": "%s"}')$$, :'mk2', :'q1'), 'no phone');
insert into app.rent_request_message (request_id, from_role, body) values (:'q2', 'renter', 'Rg private words');
select test.ok('sales does not read what renter and lister write', pg_temp.staff(:'mkt', 'staff_read', 'request', :'q2')::text !~ 'Rg private words' and pg_temp.staff(:'sup', 'staff_read', 'request', :'q2')::text ~ 'Rg private words');
select pg_temp.staff(:'mkt', 'ops_do', 'request_collect', :'q2') as k2 \gset
select test.ok('sales asks the renter to pay: one email with the amount', pg_temp.codes(:'k2') = 'renter_balance_reminder' and (:'k2'::jsonb ->> 'cents')::integer = (pg_temp.q(:'q2')).total_cents);
select test.throws('once a day', format($$select pg_temp.staff(%L, 'ops_do', 'request_collect', %L)$$, :'sup', :'q2'), 'already asked today');
select pg_temp.pay(:'q2', :'r', 'rg2');
select test.ok('the one who sold it keeps it after it is paid', pg_temp.staff(:'mkt', 'staff_read', 'request', :'q2') ->> 'id' = :'q2');
select test.throws('a colleague does not', format($$select pg_temp.staff(%L, 'ops_do', 'request_extend', %L)$$, :'mk2', :'q2'), 'colleague');
select test.throws('nothing to collect once it is paid', format($$select pg_temp.staff(%L, 'ops_do', 'request_collect', %L)$$, :'mkt', :'q2'), 'nothing to ask for');
select pg_temp.staff(:'mkt', 'ops_do', 'request_extend', :'q2', jsonb_build_object('end', pg_temp.d(9))) as e2 \gset
select test.ok('sales adds days for the renter: agreed at once, and the renter pays by the usual email', pg_temp.codes(:'e2') = 'lister_extension_booked renter_extension_payment' and (pg_temp.q(:'q2')).end_date = pg_temp.d(7));
select test.throws('sales marks no step', format($$select pg_temp.staff(%L, 'ops_do', 'request_step', %L, '{"step": "picked_up", "reason": "by phone"}')$$, :'mkt', :'q2'), 'role cannot');
select test.ok('sales books for a renter', (app.door(:'mkt', 'aal2', 'staff_do', 'book_now', jsonb_build_object('slug', :'s2', 'renter_email', 'rgother@example.test', 'start', pg_temp.d(20), 'end', pg_temp.d(21), 'reason', 'Asked by phone')) ->> 'number') is not null);

-- a lead opens the booked rental of a member only when it is proven to be theirs
update app.rent_request set created_at = now() - interval '2 hours' where id = :'q1';
create function pg_temp.sees(s uuid, q uuid) returns boolean language sql as $$ select coalesce(pg_temp.staff(s, 'staff_read', 'request', q) ->> 'id' = q::text, false) $$;
select app.api('lead_create', '{"name": "X", "email": "rgrenter@example.test", "message": "hi", "form": "contact", "dedupe": "rg-typed"}') ->> 'id' as ld \gset
update app.lead set owner_id = :'mk2', created_at = now() - interval '3 days' where id = :'ld';
select test.ok('an address that was typed on a form opens nothing, whatever the age of the lead', not pg_temp.sees(:'mk2', :'q1') and (select account_id = :'r' and signed_in is null from app.lead where id = :'ld'));
select test.throws('nor the actions on it', format($$select pg_temp.staff(%L, 'ops_do', 'request_propose', %L, '{"to": "renter"}')$$, :'mk2', :'q1'), 'colleague');
insert into app.inbox_state (conv, link_to, linked_by, linked_at) values ('lead:' || :'ld', :'r', :'mk2', now());
select test.ok('a link that Marketing made opens nothing', not pg_temp.sees(:'mk2', :'q1'));
update app.inbox_state set linked_by = :'sup' where conv = 'lead:' || :'ld';
select test.ok('a link that Support made opens it', pg_temp.sees(:'mk2', :'q1'));
update app.lead set created_at = now() where id = :'ld';
select test.ok('not when the lead is younger than the rental', not pg_temp.sees(:'mk2', :'q1'));
delete from app.inbox_state where conv = 'lead:' || :'ld';
select app.api('lead_create', jsonb_build_object('name', 'Rae', 'email', 'other@example.test', 'message', 'hi', 'form', 'contact', 'dedupe', 'rg-signed', 'signed_in', :'r')) ->> 'id' as ls \gset
update app.lead set owner_id = :'mk2', created_at = now() - interval '3 days' where id = :'ls';
select test.ok('a form that was sent while signed in opens it', pg_temp.sees(:'mk2', :'q1'));
update app.lead set created_at = now() where id = :'ls';
select test.ok('also only when it came before the rental', not pg_temp.sees(:'mk2', :'q1'));

-- ---------- a step put right
select pg_temp.item(:'l', 'Rg mixer') as s3 \gset
select pg_temp.paid(:'l', :'r', :'s3', 0, 1, 'rg3') as q3 \gset
update app.rent_request set created_at = now() - interval '9 days', start_date = pg_temp.d(-5), end_date = pg_temp.d(-3) where id = :'q3';
select count(*) as p0 from app.push_outbox \gset
create function pg_temp.step(s uuid, q uuid, k text, a timestamptz, w text default 'The lister told us by phone') returns jsonb language sql as $$ select pg_temp.staff(s, 'ops_do', 'request_step', q, jsonb_strip_nulls(jsonb_build_object('step', k, 'at', a, 'reason', w))) $$;
select test.throws('a reason is needed', format($$select pg_temp.step(%L, %L, 'picked_up', null, 'x')$$, :'sup', :'q3'), 'Write why');
select test.throws('a time to come is refused', format($$select pg_temp.step(%L, %L, 'picked_up', now() + interval '1 day')$$, :'sup', :'q3'), 'has passed');
select pg_temp.step(:'sup', :'q3', 'picked_up', now() - interval '5 days') as st1 \gset
select test.ok('picked up five days ago: nobody is told, and no late reminder leaves this minute', not :'st1'::jsonb ? 'notices' and (pg_temp.q(:'q3')).status = 'active' and (pg_temp.q(:'q3')).picked_up_at < now() - interval '4 days' and (pg_temp.q(:'q3')).late_first_at is not null);
select pg_temp.step(:'sup', :'q3', 'undo_picked_up', null);
select test.ok('taken back: booked again, with no phone alert', (pg_temp.q(:'q3')).status = 'confirmed' and (pg_temp.q(:'q3')).picked_up_at is null and (select count(*) from app.push_outbox) = :p0);
select pg_temp.step(:'sup', :'q3', 'returned', now() - interval '3 days');
select test.ok('back three days ago, the pickup skipped', (pg_temp.q(:'q3')).status = 'returned' and (pg_temp.q(:'q3')).returned_at < now() - interval '2 days' and (pg_temp.q(:'q3')).picked_up_at is not null);
select app.api('tick_rentals');
select test.ok('the lister still has the full time to open a claim', (pg_temp.q(:'q3')).status = 'returned' and app.claim_window(pg_temp.q(:'q3'), false));
select test.throws('a return before the pickup is refused', format($$select pg_temp.step(%L, %L, 'returned', now() - interval '8 days')$$, :'sup', :'q3'), 'before the pickup');
select pg_temp.step(:'sup', :'q3', 'undo_returned', null);
select test.ok('still out after all', (pg_temp.q(:'q3')).status = 'active' and (pg_temp.q(:'q3')).returned_at is null);
select test.ok('each one is in the audit log with the reason and what it was before', (select count(*) = 4 and bool_and(detail ->> 'reason' = 'The lister told us by phone' and detail #>> '{before,status}' is not null) from app.audit_log where action = 'rental.step' and subject = :'q3'));
select test.throws('a pickup long before the first day is refused', format($$select pg_temp.step(%L, %L, 'picked_up', now() - interval '7 days')$$, :'sup', :'q3'), 'before the rental starts');
select test.throws('a rental that starts later is not picked up yet', format($$select pg_temp.step(%L, %L, 'picked_up', null)$$, :'sup', :'q1'), 'starts on');
select test.throws('nor back', format($$select pg_temp.step(%L, %L, 'returned', null)$$, :'sup', :'q1'), 'starts on');
-- a return of 40 days ago that is written down today, where charges can arrive late
update app.rent_request set created_at = now() - interval '60 days', start_date = pg_temp.d(-45), end_date = pg_temp.d(-40), picked_up_at = now() - interval '45 days' where id = :'q3';
select pg_temp.wants(:'l', :'q3', -45, -39) as c9 \gset
select pg_temp.step(:'sup', :'q3', 'returned', now() - interval '40 days');
select test.ok('a step put right ends the change that waited and tells nobody', (pg_temp.pr(:'c9')).status = 'ended' and app.proposals_due() = '[]');
update app.category set traits = array_append(traits, 'late_charges') where id = 'music-gear' and not 'late_charges' = any (traits);
insert into app.payment (reference, party_id, kind, status, amount_cents, intent_id) values ('RG-HOLD', :'r', 'hold', 'authorized', 20000, 'int_rg_hold') returning id as hold \gset
update app.rent_request set deposit_payment_id = :'hold', deposit_cents = 20000 where id = :'q3';
create function pg_temp.given(q uuid) returns boolean language sql as $$ select jsonb_path_exists(app.api('tick_money') -> 'releases', '$[*] ? (@.id == $i)', jsonb_build_object('i', q)) $$;
update app.rent_request set status = 'closed' where id = :'q3';
select test.ok('a charge that arrives late can still be opened, and the deposit stays: both count from the day it was written down', app.claim_window(pg_temp.q(:'q3'), true) and not pg_temp.given(:'q3'));
update app.rent_request set returned_noted_at = now() - interval '40 days' where id = :'q3';
select test.ok('after those days both are over', not app.claim_window(pg_temp.q(:'q3'), true) and pg_temp.given(:'q3'));
select test.throws('a finished rental keeps its steps', format($$select pg_temp.step(%L, %L, 'undo_returned', null)$$, :'adm', :'q3'), 'finished');
