-- 0204 what the customer owes (REQ-112): changed offers and rentals, the balance and the credit, extensions billed once,
-- what is still to pay and paying it.
select test.suite('still to pay');
-- here the lister is asked about extra days and the card on file is charged (0279 made that the other way)
update app.setting set value = 'false' where key = 'extensions_at_once';
-- the limit on what staff take off alone has its own test (price_guard)
update app.setting set value = '100' where key = 'price_drop_max_pct';
update app.setting set value = 'false' where key in ('id_check_on', 'require_lister_approval', 'payout_auto', 'rental_terms_required', 'skip_closed_days');
update app.setting set value = '90' where key = 'request_max_days';
update app.setting set value = 'true' where key in ('wallet_on', 'pay_at_pickup_on', 'extensions_on', 'instalments_on');
select app.api('account_register', '{"email": "splister@example.test", "name": "Lou Lister", "password_hash": "x"}') ->> 'id' as l \gset
select app.api('account_register', '{"email": "sprenter@example.test", "name": "Rae Renter", "password_hash": "x"}') ->> 'id' as r \gset
select app.api('account_register', '{"email": "spother@example.test", "name": "Olly Other", "password_hash": "x"}') ->> 'id' as z \gset
update app.account set email_verified_at = now() where id in (:'l', :'r', :'z');
select test.mk_staff('SpFin', 'finance') as fin \gset
select test.mk_staff('SpAdm', 'admin') as adm \gset
select test.mk_staff('SpSup', 'support') as sup \gset
select test.mk_staff('SpAdmTwo', 'admin') as adm2 \gset
create function pg_temp.d(n integer) returns date language sql as $$ select (now() at time zone 'America/Toronto')::date + n $$;
create function pg_temp.ask(l uuid, r uuid, p_title text, p_day integer, p_days integer) returns uuid language plpgsql as $$
declare v uuid; s text; begin
  update app.listing set status = 'archived' where account_id = l;
  v := (app.api('listing_start', jsonb_build_object('account_id', l)) ->> 'id')::uuid;
  perform app.api('listing_save', jsonb_build_object('account_id', l, 'id', v, 'fields', jsonb_build_object('title', p_title, 'category_id', 'music-gear', 'place_id', 'toronto', 'condition', 'good', 'price_day', '50', 'description', 'Clean, complete and ready to use for a gig or a week of practice.')));
  insert into app.listing_photo (listing_id, storage_key, content_type, bytes) values (v, 'listing/sp/' || replace(v::text, '-', '') || '.jpg', 'image/jpeg', 1000);
  s := app.api('listing_submit', jsonb_build_object('account_id', l, 'id', v)) ->> 'slug';
  update app.listing set pay_at_pickup = true, instant_book = false where id = v;
  return (app.api('request_create', jsonb_build_object('slug', s, 'account_id', r, 'start', pg_temp.d(p_day), 'end', pg_temp.d(p_day + p_days - 1))) ->> 'id')::uuid;
end $$;
create function pg_temp.rental(l uuid, r uuid, p_title text, p_day integer, p_days integer) returns uuid language plpgsql as $$
declare q uuid := pg_temp.ask(l, r, p_title, p_day, p_days); begin
  perform app.api('request_answer', jsonb_build_object('account_id', l, 'id', q, 'action', 'accept')); return q; end $$;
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
create function pg_temp.due(p uuid) returns bigint language sql as $$ select app.change_due_cents(q) from app.rent_request q where id = p $$;
create function pg_temp.change(s uuid, q uuid, x jsonb) returns jsonb language sql as $$ select app.door(s, 'aal2', 'ops_do', 'request_change', jsonb_build_object('id', q) || x) $$;
create function pg_temp.owed(r uuid, q uuid) returns jsonb language sql as $$ select app.api('owed', jsonb_build_object('account_id', r, 'id', q)) $$;
create function pg_temp.credit(q uuid) returns bigint language sql as $$ select coalesce(sum(amount_cents), 0)::bigint from app.refund_ask where request_id = q and change and status = 'waiting' $$;
create function pg_temp.adj(q uuid) returns text language sql as $$ select number from app.rental_change where request_id = q order by created_at desc limit 1 $$;
-- what is not settled yet is the balance, or the credit nobody has decided: the books split by it
create function pg_temp.open(p uuid) returns bigint language sql as $$ select app.parts_total(change_open) from app.rent_request where id = p $$;
create function pg_temp.sums(p uuid) returns boolean language sql as $$ select q.total_cents = q.subtotal_cents + q.renter_fee_cents + q.tax_cents + q.handoff_cents + q.tip_cents - q.discount_cents
  and q.lister_earnings_cents = q.subtotal_cents - q.commission_cents + q.handoff_cents + q.tip_cents from app.rent_request q where id = p $$;

-- ---------- B. an open offer
select pg_temp.ask(:'l', :'r', 'Drum kit five piece', 20, 2) as o1 \gset
select test.throws('staff do not change a request the lister has not answered', format($$select pg_temp.change(%L, %L, '{"price": "80"}')$$, :'adm', :'o1'), 'has not answered yet');
select app.api('request_offer', jsonb_build_object('account_id', :'l', 'id', :'o1', 'price', '90', 'note', 'Sticks are included.')) as of1 \gset
select test.eq('the offer names its message', :'of1'::jsonb ->> 'note', 'Sticks are included.');
select app.api('request_offer', jsonb_build_object('account_id', :'l', 'id', :'o1', 'price', '80')) as of2 \gset
select test.ok('the lister sends the next version while the offer is out', (:'of2'::jsonb ->> 'changed')::boolean and (select count(*) from app.rent_offer where request_id = :'o1' and status = 'open') = 1 and (pg_temp.q(:'o1')).subtotal_cents = 8000 and pg_temp.sums(:'o1'));
select test.throws('the older version cannot be accepted', format($$select app.api('request_offer_answer', jsonb_build_object('account_id', %L, 'id', %L, 'accept', true, 'offer_id', %L))$$, :'r', :'o1', :'of1'::jsonb ->> 'offer_id'), 'offer changed');
select app.api('request_offer', jsonb_build_object('account_id', :'l', 'id', :'o1', 'end', pg_temp.d(23)));
select test.eq('other days keep the price a day of the offer', (pg_temp.q(:'o1')).subtotal_cents, 16000);
select pg_temp.change(:'sup', :'o1', '{"price": "120", "note": "As agreed on the phone."}') as c1 \gset
select test.ok('staff change it too: a new version, one email with the message', (pg_temp.q(:'o1')).subtotal_cents = 12000 and :'c1'::jsonb #>> '{notices,0,code}' = 'rent_offer_ready' and :'c1'::jsonb #>> '{notices,0,data,note}' = 'As agreed on the phone.'
  and (:'c1'::jsonb #>> '{notices,0,data,total_cents}')::integer = (pg_temp.q(:'o1')).total_cents and (select subtotal_cents from app.rent_offer where request_id = :'o1' and status = 'open') = 12000);
select test.eq('an offer is not a debt', jsonb_array_length(pg_temp.owed(:'r', :'o1')), 0);
select app.api('request_offer_answer', jsonb_build_object('account_id', :'r', 'id', :'o1', 'accept', true, 'offer_id', (select id from app.rent_offer where request_id = :'o1' and status = 'open')));
select test.throws('the lister cannot move a price the renter said yes to', format($$select app.api('request_offer', jsonb_build_object('account_id', %L, 'id', %L, 'price', '300'))$$, :'l', :'o1'), 'already said yes');

-- accepted, not paid: the open link cannot take the old amount
select app.api('pay_begin', jsonb_build_object('account_id', :'r', 'id', :'o1', 'token_sha256', pg_temp.h('sp1'))) as b1 \gset
select app.payreq_attach((:'b1'::jsonb ->> 'payreq_id')::uuid, 'pi_sp1');
update app.rent_request set signed_at = now() where id = :'o1';
select pg_temp.change(:'sup', :'o1', '{"price": "150"}');
select test.eq('a link with the old amount is closed before it takes money', pg_temp.pi(:'b1'::jsonb, 'sp1', 'requires_capture') ->> 'reason', 'canceled');
select test.ok('nothing was taken and the terms are signed again', not exists (select 1 from app.payment where reference = (pg_temp.q(:'o1')).number) and (pg_temp.q(:'o1')).signed_at is null and pg_temp.due(:'o1') = 0);
select test.ok('the accepted rental is on the list with the new total', pg_temp.owed(:'r', :'o1') #>> '{0,kind}' = 'rental' and (pg_temp.owed(:'r', :'o1') #>> '{0,cents}')::integer = (pg_temp.q(:'o1')).total_cents);
select test.ok('only the renter sees it', jsonb_array_length(pg_temp.owed(:'z', :'o1')) = 0 and jsonb_array_length(pg_temp.owed(:'l', :'o1')) = 0);
select test.throws('a change must change something', format($$select pg_temp.change(%L, %L, '{}')$$, :'sup', :'o1'), 'Change the days');
select test.throws('finance does not change prices', format($$select pg_temp.change(%L, %L, '{"price": "10"}')$$, :'fin', :'o1'), 'role');

-- ---------- E. a quiet change
select pg_temp.change(:'sup', :'o1', '{"price": "140", "tell": "false"}') as c2 \gset
select test.ok('a quiet change emails nobody and says so in the history', jsonb_array_length(:'c2'::jsonb -> 'notices') = 0 and (select body like '%Nobody was emailed.%' and staff_only from app.rent_request_message where request_id = :'o1' order by id desc limit 1));
select app.door(:'sup', 'aal2', 'ops_do', 'request_change_send', jsonb_build_object('id', :'o1')) as s1 \gset
select test.ok('it is emailed later, once', :'s1'::jsonb #>> '{notices,0,code}' = 'renter_price_changed' and (:'s1'::jsonb #>> '{notices,0,data,total_cents}')::integer = (pg_temp.q(:'o1')).total_cents);
select test.throws('and not twice', format($$select app.door(%L, 'aal2', 'ops_do', 'request_change_send', jsonb_build_object('id', %L))$$, :'sup', :'o1'), 'already know');

-- ---------- B. paid: dearer, cheaper, up and down
select pg_temp.rental(:'l', :'r', 'Bass amp with cable', 20, 4) as a \gset
select pg_temp.pay(:'a', :'r', 'sp2');
select pg_temp.q(:'a') as q0 \gset
select (pg_temp.q(:'a')).total_cents as t0, (pg_temp.q(:'a')).lister_earnings_cents as e0, (pg_temp.q(:'a')).number as n0 \gset
select pg_temp.change(:'sup', :'a', '{"price": "240"}') as c3 \gset
select test.ok('a dearer price is a balance: the difference, no more', pg_temp.due(:'a') = (pg_temp.q(:'a')).total_cents - :t0 and pg_temp.due(:'a') > 4000 and (:'c3'::jsonb #>> '{notices,0,data,due_cents}')::bigint = pg_temp.due(:'a'));
select test.ok('the parts still add up and the lister earns their share', pg_temp.sums(:'a') and (pg_temp.q(:'a')).lister_earnings_cents - :e0 = 4000 - ((pg_temp.q(:'a')).commission_bps * 4000 / 10000));
select test.ok('it has its own row and its own reference', pg_temp.owed(:'r', :'a') #>> '{0,kind}' = 'change' and pg_temp.owed(:'r', :'a') #>> '{0,reference}' = pg_temp.adj(:'a') and exists (select 1 from app.todo where subject = 'change_due:' || :'a' and done_at is null));
-- with 0201: Good to go and the deposit wait for the rest
create function pg_temp.pay_line(q uuid, p_side text) returns jsonb language sql as $$ select e from app.rent_request x, jsonb_array_elements(app.rental_ready(x, p_side)) e where x.id = q and e ->> 'key' = 'pay' $$;
select test.ok('it is not good to go while the rest is open, and the renter is sent to it', app.rental_missing(pg_temp.q(:'a')) like '%not paid in full%' and pg_temp.pay_line(:'a', 'renter') ->> 'href' = '#owed' and not pg_temp.pay_line(:'a', 'staff') ? 'href');
select test.ok('the lister reads only that the renter has a step left', (app.api('rental_ready', jsonb_build_object('account_id', :'l', 'id', :'a')) #>> '{lines,0,done}') = 'false' and app.api('rental_ready', jsonb_build_object('account_id', :'l', 'id', :'a'))::text !~* 'owed|not paid|price');
select test.ok('the deposit waits for it too', app.deposit_blockers(:'a') @> '[{"kind": "owed", "label": "The rest after a price change is not paid"}]');
select pg_temp.begin(pg_temp.adj(:'a'), :'r', 'sp3') as b3 \gset
select test.throws('nobody else pays it', format($$select pg_temp.begin(%L, %L, 'spx')$$, pg_temp.adj(:'a'), :'z'), 'not found');
-- the price goes up again while the link is open: the old link closes, the new amount is the whole balance
select pg_temp.change(:'sup', :'a', '{"price": "260"}');
select test.eq('the older link takes nothing', pg_temp.pi(:'b3'::jsonb, 'sp3', 'requires_capture') ->> 'reason', 'canceled');
select pg_temp.begin(pg_temp.adj(:'a'), :'r', 'sp4') as b4 \gset
select pg_temp.begin(pg_temp.adj(:'a'), :'r', 'sp5') as b5 \gset
select test.ok('pressing Pay again replaces the first link', (select status from app.payment_request where id = (:'b4'::jsonb ->> 'payreq_id')::uuid) = 'canceled' and (:'b5'::jsonb ->> 'amount_cents')::bigint = (pg_temp.q(:'a')).total_cents - :t0);
select pg_temp.pi(:'b5'::jsonb, 'sp5', 'succeeded');
select test.ok('paid: nothing is due, the task is done, one receipt waits for the tick', pg_temp.due(:'a') = 0 and not exists (select 1 from app.todo where subject = 'change_due:' || :'a' and done_at is null)
  and (select notices #>> '{0,code}' from app.payment_request where id = (:'b5'::jsonb ->> 'payreq_id')::uuid) = 'renter_balance_paid');
select test.ok('then the pay line is done and the deposit no longer waits', (pg_temp.pay_line(:'a', 'renter') ->> 'done')::boolean and app.rental_missing(pg_temp.q(:'a')) not like '%paid%' and app.deposit_blockers(:'a') = '[]');
-- a deposit hold is never money that was paid or is owed
select pg_temp.due(:'a') || ':' || app.kept_cents(pg_temp.q(:'a')) || ':' || app.rental_hand_cents(pg_temp.q(:'a')) || ':' || pg_temp.owed(:'r', :'a') as h0 \gset
begin;
update app.rent_request set deposit_cents = 20000 where id = :'a';
insert into app.payment (reference, party_id, kind, status, amount_cents, currency, intent_id) values ((pg_temp.q(:'a')).number, :'r', 'hold', 'authorized', 20000, 'cad', 'pi_sphold');
select (pg_temp.q(:'a')).deposit_payment_id is not null and pg_temp.due(:'a') || ':' || app.kept_cents(pg_temp.q(:'a')) || ':' || app.rental_hand_cents(pg_temp.q(:'a')) || ':' || pg_temp.owed(:'r', :'a') = :'h0' as holdok \gset
rollback;
select test.ok('a deposit hold is not owed and not paid', :'holdok');
select test.ok('pressing Pay on a paid balance goes to the rental, not to an error', (pg_temp.begin(pg_temp.adj(:'a'), :'r', 'sp6') ->> 'nothing')::boolean);
select test.ok('the tick sends the receipt once', app.api('tick_money') -> 'notices' @> '[{"code": "renter_balance_paid"}]' and not app.api('tick_money') -> 'notices' @> '[{"code": "renter_balance_paid"}]');
-- cheaper: one refund that waits; it follows the price
select (pg_temp.q(:'a')).total_cents as t1 \gset
select pg_temp.change(:'adm', :'a', '{"price": "200"}') as c4 \gset
select test.ok('a cheaper price is one credit that waits for approval, small or not', pg_temp.credit(:'a') = :t1 - (pg_temp.q(:'a')).total_cents and not exists (select 1 from app.refund_ask where request_id = :'a' and status <> 'waiting') and (:'c4'::jsonb #>> '{notices,0,data,credit_cents}')::bigint = pg_temp.credit(:'a'));
select pg_temp.change(:'adm', :'a', '{"price": "230"}');
select test.ok('a later change up makes the credit smaller', pg_temp.credit(:'a') = :t1 - (pg_temp.q(:'a')).total_cents and (select count(*) from app.todo where subject like 'refund:%' and done_at is null and title like '%' || :'n0') = (select count(*) from app.refund_ask where request_id = :'a' and status = 'waiting'));
select pg_temp.change(:'adm', :'a', '{"price": "260"}');
select test.ok('back to the old price: no credit, no balance', pg_temp.credit(:'a') = 0 and pg_temp.due(:'a') = 0 and (pg_temp.q(:'a')).total_cents = :t1);
select pg_temp.change(:'adm', :'a', '{"price": "255"}');
select id as ra1 from app.refund_ask where request_id = :'a' and status = 'waiting' \gset
select test.throws('the Admin who changed the price does not approve its refund', format($$select app.door(%L, 'aal2', 'admin_do', 'refund_decide', jsonb_build_object('id', %L, 'approve', true))$$, :'adm', :'ra1'), 'another Admin approves');
select pg_temp.change(:'sup', :'a', '{"price": "250"}');
select test.throws('an approval is for the amount that was seen: after another change it is refused', format($$select app.door(%L, 'aal2', 'admin_do', 'refund_decide', jsonb_build_object('id', %L, 'approve', true))$$, :'adm', :'ra1'), 'not waiting');
select test.eq('Support asked for it now, not the Admin', (select asked_by from app.refund_ask where request_id = :'a' and status = 'waiting'), :'sup'::uuid);
select test.throws('the Admin who lowered it first is refused, also when someone else lowered it last', format($$select app.door(%L, 'aal2', 'admin_do', 'refund_decide', jsonb_build_object('id', (select id from app.refund_ask where request_id = %L and status = 'waiting'), 'approve', true))$$, :'adm', :'a'), 'lowered the price, so another Admin');
select test.ok('Refund approvals says so to that Admin, and offers it to another', (select (e ->> 'mine')::boolean from jsonb_array_elements(app.door(:'adm', 'aal2', 'staff_read', 'approvals', '{}') -> 'refunds') e where e ->> 'request_id' = :'a')
  and not (select (e ->> 'mine')::boolean from jsonb_array_elements(app.door(:'adm2', 'aal2', 'staff_read', 'approvals', '{}') -> 'refunds') e where e ->> 'request_id' = :'a'));
select app.door(:'adm2', 'aal2', 'admin_do', 'refund_decide', jsonb_build_object('id', id, 'approve', true)) from app.refund_ask where request_id = :'a' and status = 'waiting';
select test.ok('approved: it goes out once and the balance is even', pg_temp.due(:'a') = 0 and pg_temp.credit(:'a') = 0 and (select sum(amount_cents) from app.refund_ask where request_id = :'a' and status = 'approved') = :t1 - (pg_temp.q(:'a')).total_cents);
select pg_temp.change(:'adm', :'a', '{"price": "260"}');
select test.eq('after the money went back, the old price is a balance again', pg_temp.due(:'a'), :t1 - (:t1 - (select sum(amount_cents) from app.refund_ask where request_id = :'a' and change and status = 'approved')));
-- goodwill money is not the change's credit
select app.door(:'adm', 'aal2', 'staff_do', 'refund_ask', jsonb_build_object('id', :'a', 'amount', '5', 'reason', 'Late start'));
select test.eq('a goodwill refund does not become a debt', pg_temp.due(:'a'), (select sum(amount_cents) from app.refund_ask where request_id = :'a' and change and status = 'approved')::bigint);
-- the lister is not paid out before the balance is
update app.rent_request set status = 'closed', closed_at = now() where id = :'a';
select test.throws('an open balance holds the payout', format($$select app.lister_withdraw(%L)$$, :'l'), 'nothing to withdraw');
select test.ok('the lister sees it as pending', (app.lister_balance(:'l') ->> 'available_cents')::bigint = 0);
select pg_temp.change(:'adm', :'a', '{"price": "250"}');
select test.ok('a closed rental that is not paid out can still get the lower price', pg_temp.due(:'a') = 0 and pg_temp.credit(:'a') = 0 and (app.lister_balance(:'l') ->> 'available_cents')::bigint = (pg_temp.q(:'a')).lister_earnings_cents);
select test.throws('its days stay', format($$select pg_temp.change(%L, %L, jsonb_build_object('end', pg_temp.d(30)))$$, :'adm', :'a'), 'closed');

-- ---------- C. an extension is billed once
select pg_temp.rental(:'l', :'r', 'Synth with stand', 5, 4) as x \gset
select pg_temp.pay(:'x', :'r', 'sp10');
update app.listing set price_day_cents = 9000 where id = (pg_temp.q(:'x')).listing_id;
select app.api('extension_ask', jsonb_build_object('account_id', :'r', 'id', :'x', 'end', pg_temp.d(10))) #>> '{extension,id}' as e1 \gset
select test.eq('two more days cost the booked price a day, not today''s', (select (quote ->> 'subtotal_cents')::integer from app.rental_extension where id = :'e1'), 10000);
select app.api('extension_answer', jsonb_build_object('account_id', :'l', 'extension_id', :'e1', 'accept', true));
select app.payment_record(jsonb_build_object('reference', (select number from app.rental_extension where id = :'e1'), 'party_id', :'r', 'kind', 'charge', 'off_session', true, 'intent', jsonb_build_object('id', 'pi_spe1', 'status', 'succeeded', 'amount', (select total_cents from app.rental_extension where id = :'e1'), 'amount_received', (select total_cents from app.rental_extension where id = :'e1'), 'currency', 'cad', 'charge_id', 'ch_spe1'))) as pe1 \gset
select app.api('extension_result', jsonb_build_object('id', :'e1', 'payment_id', :'pe1'));
select (pg_temp.q(:'x')).total_cents as tx \gset
select test.ok('six days at 50', (pg_temp.q(:'x')).subtotal_cents = 30000 and pg_temp.due(:'x') = 0 and pg_temp.sums(:'x'));
-- shorter by one day of the extension: only that day comes back, once
select pg_temp.change(:'sup', :'x', jsonb_build_object('end', pg_temp.d(9)));
select test.ok('one unused day is given back', (pg_temp.q(:'x')).subtotal_cents = 25000 and pg_temp.credit(:'x') = :tx - (pg_temp.q(:'x')).total_cents);
select test.throws('those days are not sold twice while the money is not back', format($$select app.api('extension_ask', jsonb_build_object('account_id', %L, 'id', %L, 'end', pg_temp.d(10)))$$, :'r', :'x'), 'pay for them twice');
select pg_temp.change(:'sup', :'x', jsonb_build_object('end', pg_temp.d(10)));
select test.ok('the day put back is not billed again: its money never left', pg_temp.credit(:'x') = 0 and pg_temp.due(:'x') = 0 and (pg_temp.q(:'x')).total_cents = :tx);
-- a price change after the extension never bills its days again
select pg_temp.change(:'sup', :'x', '{"price": "310"}');
select test.eq('ten dollars more is ten dollars more, with its fee and tax', pg_temp.due(:'x'), ((pg_temp.q(:'x')).total_cents - :tx)::bigint);
select pg_temp.change(:'sup', :'x', '{"price": "300"}');
select test.eq('and back', pg_temp.due(:'x'), 0::bigint);
-- shorter, money back, longer again: now the days cost money again
select pg_temp.change(:'sup', :'x', jsonb_build_object('end', pg_temp.d(8)));
select app.door(:'adm', 'aal2', 'admin_do', 'refund_decide', jsonb_build_object('id', id, 'approve', true)) from app.refund_ask where request_id = :'x' and status = 'waiting';
select pg_temp.change(:'sup', :'x', jsonb_build_object('end', pg_temp.d(10)));
select test.ok('days whose money went back are billed again, at the booked price', pg_temp.due(:'x') = :tx - (:tx - (select sum(amount_cents) from app.refund_ask where request_id = :'x' and change)) and (pg_temp.q(:'x')).total_cents = :tx);
select pg_temp.pi(pg_temp.begin(pg_temp.adj(:'x'), :'r', 'sp11'), 'sp11', 'succeeded');
select test.eq('paid', pg_temp.due(:'x'), 0::bigint);
-- the card refuses the next extension: it stays payable from the page
select app.api('extension_ask', jsonb_build_object('account_id', :'r', 'id', :'x', 'end', pg_temp.d(11))) #>> '{extension,id}' as e2 \gset
select test.eq('the next extension keeps the booked price', (select (quote ->> 'subtotal_cents')::integer from app.rental_extension where id = :'e2'), 5000);
select test.eq('an extension the lister has not answered is not a debt', jsonb_array_length(pg_temp.owed(:'r', :'x')), 0);
select app.api('extension_answer', jsonb_build_object('account_id', :'l', 'extension_id', :'e2', 'accept', true));
select app.api('extension_result', jsonb_build_object('id', :'e2', 'error', 'The card was declined.'));
select test.eq('a refused extension can be paid on the page', pg_temp.owed(:'r', :'x') #>> '{0,kind}', 'extension');
select pg_temp.begin((select number from app.rental_extension where id = :'e2'), :'r', 'sp12') as b12 \gset
select pg_temp.pi(:'b12'::jsonb, 'sp12', 'succeeded');
select test.ok('paid: the day is added once, both sides hear it', (pg_temp.q(:'x')).end_date = pg_temp.d(11) and (pg_temp.q(:'x')).subtotal_cents = 35000 and pg_temp.sums(:'x') and (select notices #>> '{0,code}' from app.payment_request where id = (:'b12'::jsonb ->> 'payreq_id')::uuid) = 'renter_extension_confirmed');
select app.payment_record(jsonb_build_object('reference', (select number from app.rental_extension where id = :'e2'), 'party_id', :'r', 'kind', 'charge', 'off_session', true, 'intent', '{"id": "pi_spe2", "status": "succeeded", "amount": 5000, "amount_received": 5000, "currency": "cad", "charge_id": "ch_spe2"}'::jsonb)) as pe2 \gset
select app.api('extension_result', jsonb_build_object('id', :'e2', 'payment_id', :'pe2'));
select test.ok('a second payment for it is a task for a person, not a refund', exists (select 1 from app.todo where subject = 'paid_for_nothing:' || :'pe2') and (pg_temp.q(:'x')).subtotal_cents = 35000);
select test.eq('the cancellation sees every payment', (app.cancel_money(pg_temp.q(:'x'), 'lister') ->> 'paid_cents')::bigint, (pg_temp.q(:'x')).total_cents::bigint);

-- ---------- A and D. a monthly payment the card refused
select pg_temp.rental(:'l', :'r', 'Upright piano', 20, 70) as m \gset
select pg_temp.pay(:'m', :'r', 'sp20', '{"plan": "monthly"}');
select test.eq('the next month is not asked for early', jsonb_array_length(pg_temp.owed(:'r', :'m')), 0);
select pg_temp.change(:'sup', :'m', jsonb_build_object('price', (((pg_temp.q(:'m')).subtotal_cents - 5000) / 100)::text)) as cm \gset
select test.ok('a cheaper plan drops from the last payment, nothing is refunded', pg_temp.credit(:'m') = 0 and pg_temp.due(:'m') = 0 and (select sum(amount_cents) from app.instalment where rent_request_id = :'m') between (pg_temp.q(:'m')).total_cents - 3 and (pg_temp.q(:'m')).total_cents
  and (select amount_cents from app.instalment where rent_request_id = :'m' and seq = 2) > (select amount_cents from app.instalment where rent_request_id = :'m' and seq = 3));
update app.instalment set due_on = pg_temp.d(-1), status = 'failed', tries = 3 where rent_request_id = :'m' and seq = 2;
select number as im, id as imid from app.instalment where rent_request_id = :'m' and seq = 2 \gset
select test.eq('refused for good and settled another way: once Finance closed its To do it is not shown', jsonb_array_length(pg_temp.owed(:'r', :'m')), 0);
insert into app.todo (title, priority, source, kind, role, url, subject) values ('Monthly payment 2 was declined 3 times', 1, 'request', 'instalment_failed', 'finance', '/staff', 'instalment:' || :'imid');
select test.ok('the refused month is on the list, overdue', pg_temp.owed(:'r', :'m') #>> '{0,reference}' = :'im' and (pg_temp.owed(:'r', :'m') #>> '{0,overdue}')::boolean and jsonb_array_length(pg_temp.owed(:'r', :'m')) = 1);
update app.instalment set tries = 0 where number = :'im';
update app.todo set done_at = now() where subject = 'instalment:' || :'imid';
update app.instalment set shown = null where number = :'im';
select test.eq('a month that was due before this came is not shown as owed: it may have been settled by hand', jsonb_array_length(pg_temp.owed(:'r', :'m')), 0);
select app.api('instalment_result', jsonb_build_object('id', :'imid', 'error', 'The card was declined.')) as imr \gset
select test.ok('the card is declined today: the email says to pay on the page, and the page shows it at once', :'imr'::jsonb #>> '{notices,0,code}' = 'renter_instalment_failed' and pg_temp.owed(:'r', :'m') #>> '{0,reference}' = :'im');
update app.instalment set tries = 0 where number = :'im';
insert into app.payment_customer (party_id, customer_id, method_id) values (:'r', 'cus_sp', 'pm_sp') on conflict (party_id) do update set method_id = 'pm_sp';
select pg_temp.begin(:'im', :'r', 'sp21') as b21 \gset
select test.ok('the card on file is not charged while the renter pays', not app.api('tick_money') -> 'instalments' @> jsonb_build_array(jsonb_build_object('number', (pg_temp.q(:'m')).number)));
update app.payment_request set intent_id = null where reference = :'im' and status = 'open';
select app.api('etransfer_sent', jsonb_build_object('token_sha256', pg_temp.h('sp21')));
select test.ok('an e-Transfer on its way is said so, and Pay is not offered again', (pg_temp.owed(:'r', :'m') #>> '{0,sent}')::boolean and (app.api('owed_begin', jsonb_build_object('account_id', :'r', 'reference', :'im', 'token_sha256', pg_temp.h('sp22'))) ->> 'nothing')::boolean);
select app.door(:'fin', 'aal2', 'staff_do', 'etransfer_record', jsonb_build_object('reference', :'im', 'amount', app.dollars((select amount_cents from app.instalment where number = :'im')), 'bank_ref', 'SPBANK1'));
select test.ok('recorded: that month is paid and the list is empty', (select status from app.instalment where number = :'im') = 'paid' and jsonb_array_length(pg_temp.owed(:'r', :'m')) = 0);
select test.throws('it is not recorded twice', format($$select app.door(%L, 'aal2', 'staff_do', 'etransfer_record', jsonb_build_object('reference', %L, 'amount', '10', 'bank_ref', 'SPBANK2'))$$, :'fin', :'im'), 'Nothing is open');
select test.eq('a cancellation counts the month paid by hand', (app.cancel_money(pg_temp.q(:'m'), 'lister') ->> 'paid_cents')::bigint, (select sum(amount_cents)::bigint from app.instalment where rent_request_id = :'m' and status = 'paid'));

-- ---------- A. a charge after the rental: the hold paid a part, the renter pays the rest
select pg_temp.rental(:'l', :'r', 'Mixer sixteen channels', 1, 2) as g \gset
select pg_temp.pay(:'g', :'r', 'sp30');
update app.rent_request set status = 'returned', picked_up_at = now() - interval '2 days', returned_at = now() where id = :'g';
insert into app.claim (request_id, kind, amount_cents, description, status, approved_cents, decided_at) values (:'g', (select code from app.charge_type order by code limit 1), 9000, 'One fader broke off while the mixer was out.', 'approved', 9000, now()) returning id as k, number as kn \gset
select test.eq('a charge the team can still collect is not asked for', jsonb_array_length(pg_temp.owed(:'r', :'g')), 0);
select app.api('claim_captured', jsonb_build_object('claim_id', :'k', 'hold_cents', 5000, 'extra_error', 'The card was declined.')) as g1 \gset
select test.ok('the rest is on the list and the renter gets one email about it', (pg_temp.owed(:'r', :'g') #>> '{0,cents}')::integer = 4000 and :'g1'::jsonb -> 'notices' @> '[{"code": "renter_balance_due", "data": {"amount_cents": 4000}}]');
update app.todo set done_at = now() where subject = 'claim-balance:' || :'k';
select test.eq('settled another way: once Finance closed its To do it is not shown', jsonb_array_length(pg_temp.owed(:'r', :'g')), 0);
update app.todo set done_at = null where subject = 'claim-balance:' || :'k';
select (pg_temp.q(:'g')).lister_earnings_cents as eg \gset
select pg_temp.pi(pg_temp.begin(:'kn', :'r', 'sp31'), 'sp31', 'succeeded');
select test.ok('paid: the charge is whole and the lister gets it', (select collected_cents from app.claim where id = :'k') = 9000 and (pg_temp.q(:'g')).lister_earnings_cents = :eg + 4000 and jsonb_array_length(pg_temp.owed(:'r', :'g')) = 0);

-- ---------- A. cash at pickup and a company invoice: shown with how to pay
select pg_temp.rental(:'l', :'r', 'Speaker pair', 9, 2) as p1 \gset
select pg_temp.pay(:'p1', :'r', 'sp40', '{"plan": "pickup"}');
select pg_temp.change(:'sup', :'p1', '{"price": "110"}');
select test.ok('cash at pickup shows the changed total, with no separate balance', pg_temp.owed(:'r', :'p1') #>> '{0,kind}' = 'cash' and (pg_temp.owed(:'r', :'p1') #>> '{0,cents}')::integer = (pg_temp.q(:'p1')).total_cents and pg_temp.due(:'p1') = 0);
update app.rent_request set start_date = start_date - 10, status = 'active' where id = :'p1';
select test.eq('after the pickup the cash is not shown as owed, also while the lister has not confirmed it', jsonb_array_length(pg_temp.owed(:'r', :'p1')), 0);

-- ---------- confirmed without a payment: what was paid is not known here
select pg_temp.rental(:'l', :'r', 'Monitor pair', 20, 4) as np \gset
select app.door(:'sup', 'aal2', 'ops_do', 'request_confirm', jsonb_build_object('id', :'np'));
select pg_temp.change(:'sup', :'np', '{"price": "240"}') as npc \gset
select test.ok('a dearer price is no debt and no pay button', pg_temp.due(:'np') = 0 and jsonb_array_length(pg_temp.owed(:'r', :'np')) = 0 and (:'npc'::jsonb #>> '{notices,0,data,due_cents}')::integer = 0 and (:'npc'::jsonb #>> '{notices,0,data,by_hand}')::boolean);
select pg_temp.change(:'sup', :'np', '{"price": "100"}');
select test.ok('a cheaper one gives back nothing that never came in', not exists (select 1 from app.todo t join app.rental_change c on t.subject = 'change_credit:' || c.id where c.request_id = :'np') and pg_temp.credit(:'np') = 0);

-- ---------- a dearer price nobody paid does not make a cancellation dearer
select pg_temp.rental(:'l', :'r', 'Stage light', 0, 4) as cu \gset
select pg_temp.pay(:'cu', :'r', 'sp50');
select app.cancel_money(pg_temp.q(:'cu'), 'renter') as cu0 \gset
select pg_temp.change(:'sup', :'cu', '{"price": "400"}');
select test.eq('the late refund and the lister''s part stay those of the paid price', app.cancel_money(pg_temp.q(:'cu'), 'renter'), :'cu0'::jsonb);
update app.rent_request set handoff = 'delivery', handoff_address = '1 Test St', handoff_postal = 'M5V 1A1' where id = :'cu';
select pg_temp.change(:'sup', :'cu', '{"price": "200", "delivery": "112"}');
select test.eq('an unpaid delivery is not given back', app.cancel_money(pg_temp.q(:'cu'), 'renter'), :'cu0'::jsonb);

-- ---------- money goes back once: paid with credit, and in a cart
select app.wallet_add(:'r'::uuid, 6000, 'gift', 'Credit for the test', null, null, null, true);
select pg_temp.rental(:'l', :'r', 'Turntable', 20, 2) as wa \gset
select pg_temp.pay(:'wa', :'r', 'sp51', '{"use_wallet": "true"}');
select (pg_temp.q(:'wa')).total_cents as twa, (pg_temp.q(:'wa')).wallet_cents as wwa \gset
select pg_temp.change(:'sup', :'wa', '{"price": "20"}');
select test.ok('the part paid with credit goes back as credit, in a Finance To do', exists (select 1 from app.todo t join app.rental_change c on t.subject = 'change_credit:' || c.id where c.request_id = :'wa' and t.done_at is null and t.title like '%back as credit on Wallets: the price%'));
select app.door(:'adm', 'aal2', 'admin_do', 'refund_decide', jsonb_build_object('id', id, 'approve', true)) from app.refund_ask where request_id = :'wa' and status = 'waiting';
select test.eq('after a change and a cancellation exactly what was paid has gone back', (select (app.cancel_money(pg_temp.q(:'wa'), 'lister') ->> 'refund_cents')::bigint + (select sum(amount_cents) from app.refund_ask where request_id = :'wa') + (select sum(hand_cents) from app.rental_change where request_id = :'wa')), :twa::bigint);
update app.setting set value = 'true' where key = 'cart_on';
select pg_temp.rental(:'l', :'r', 'Mic stand', 20, 2) as k1 \gset
select pg_temp.rental(:'l', :'r', 'Microphone set', 20, 2) as k2 \gset
select app.api('cart_begin', jsonb_build_object('account_id', :'r', 'token_sha256', pg_temp.h('spc'), 'ids', jsonb_build_array(:'k1', :'k2'))) as kb \gset
select app.door(:'fin', 'aal2', 'staff_do', 'etransfer_record', jsonb_build_object('reference', :'kb'::jsonb ->> 'reference', 'amount', app.dollars((:'kb'::jsonb ->> 'amount_cents')::bigint), 'bank_ref', 'SPCART1'));
select (pg_temp.q(:'k1')).total_cents as tk1 \gset
select pg_temp.change(:'sup', :'k1', '{"price": "200"}');
select test.eq('a dearer rental of a cart never gives back the money of the other one', (app.cancel_money(pg_temp.q(:'k1'), 'lister') ->> 'refund_cents')::bigint, :tk1::bigint);

-- ---------- a goodwill refund does not use up a later price cut, and no more goes back than was paid
select pg_temp.rental(:'l', :'r', 'Amp head', 20, 4) as gw \gset
select pg_temp.pay(:'gw', :'r', 'sp52');
select (pg_temp.q(:'gw')).total_cents as tgw \gset
select app.door(:'adm', 'aal2', 'staff_do', 'refund_ask', jsonb_build_object('id', :'gw', 'amount', '20', 'reason', 'Late start'));
select app.door(:'adm', 'aal2', 'admin_do', 'refund_decide', jsonb_build_object('id', id, 'approve', true)) from app.refund_ask where request_id = :'gw' and status = 'waiting' and asked_by <> :'adm';
select pg_temp.change(:'sup', :'gw', '{"price": "100"}');
select test.eq('the whole price cut comes back after a goodwill refund', pg_temp.credit(:'gw'), (:tgw - (pg_temp.q(:'gw')).total_cents)::bigint);
select pg_temp.change(:'sup', :'gw', '{"price": "2"}');
select test.ok('and never more than was paid', (select sum(amount_cents) from app.refund_ask where request_id = :'gw' and status <> 'declined') = :tgw and not exists (select 1 from app.rental_change where request_id = :'gw' and hand_cents > 0));
-- the person who lowered the price stays the one who asked, whoever changes the rental after them
select pg_temp.rental(:'l', :'r', 'Amp cabinet', 20, 4) as wh \gset
select pg_temp.pay(:'wh', :'r', 'sp53');
select pg_temp.change(:'adm', :'wh', '{"price": "100"}');
select pg_temp.change(:'sup', :'wh', '{"price": "101"}');
select test.eq('the refund is asked by the person who lowered the price', (select asked_by from app.refund_ask where request_id = :'wh' and status = 'waiting'), :'adm'::uuid);
select app.door((select test.mk_staff('SpAd2', 'admin')), 'aal2', 'admin_do', 'refund_decide', jsonb_build_object('id', id, 'approve', false)) from app.refund_ask where request_id = :'wh' and status = 'waiting';
select test.ok('declined: the renter sees it on the rental', app.api('request_view', jsonb_build_object('account_id', :'r', 'id', :'wh')) -> 'refunds' @> '[{"status": "declined"}]' and pg_temp.open(:'wh') = pg_temp.due(:'wh') and pg_temp.due(:'wh') < 0);

-- ---------- extra days agreed while cards are off: payable at once, never charged to the card by itself
select pg_temp.rental(:'l', :'r', 'Cable set', 20, 2) as nc \gset
select pg_temp.pay(:'nc', :'r', 'sp54');
select app.api('extension_ask', jsonb_build_object('account_id', :'r', 'id', :'nc', 'end', pg_temp.d(23), 'cards', false)) #>> '{extension,id}' as nce \gset
select app.api('extension_answer', jsonb_build_object('account_id', :'l', 'extension_id', :'nce', 'accept', true));
select test.ok('shown at once, and the card on file is left alone', pg_temp.owed(:'r', :'nc') #>> '{0,kind}' = 'extension' and not app.api('extensions_due') -> 'charges' @> jsonb_build_array(jsonb_build_object('id', :'nce')));
select number as ncn from app.rental_extension where id = :'nce' \gset
select test.throws('the lister cannot take back what they agreed to', format($$select app.api('extension_answer', jsonb_build_object('account_id', %L, 'extension_id', %L))$$, :'l', :'nce'), 'already answered');
select app.api('owed_begin', jsonb_build_object('account_id', :'r', 'reference', :'ncn', 'token_sha256', pg_temp.h('sp55')));
select app.api('etransfer_sent', jsonb_build_object('token_sha256', pg_temp.h('sp55')));
select test.throws('not while the e-Transfer for them is on its way', format($$select app.api('extension_answer', jsonb_build_object('account_id', %L, 'extension_id', %L))$$, :'r', :'nce'), 'on its way');
update app.payment_request set sent_at = null where reference = :'ncn';
select app.api('extension_answer', jsonb_build_object('account_id', :'r', 'extension_id', :'nce')) as ncw \gset
select test.ok('the renter takes back extra days they have not paid: nothing is owed and the link is closed', :'ncw'::jsonb #>> '{extension,status}' = 'cancelled' and jsonb_array_length(pg_temp.owed(:'r', :'nc')) = 0 and (select status from app.payment_request where reference = :'ncn') = 'canceled');
select app.api('extension_ask', jsonb_build_object('account_id', :'r', 'id', :'nc', 'end', pg_temp.d(22), 'cards', false)) as nc2 \gset
select test.ok('and asks for other days', :'nc2'::jsonb #>> '{extension,status}' = 'asked' and (:'nc2'::jsonb #>> '{extension,can_withdraw}')::boolean);
select app.api('extension_answer', jsonb_build_object('account_id', :'l', 'extension_id', :'nc2'::jsonb #>> '{extension,id}', 'accept', true));
update app.rental_extension set no_card = false where id = (:'nc2'::jsonb #>> '{extension,id}')::uuid;
select test.throws('extra days that a card is being charged for are not taken back', format($$select app.api('extension_answer', jsonb_build_object('account_id', %L, 'extension_id', %L))$$, :'r', :'nc2'::jsonb #>> '{extension,id}'), 'already answered');
update app.rental_extension set status = 'cancelled' where id = (:'nc2'::jsonb #>> '{extension,id}')::uuid;
update app.rental_extension set status = 'failed', no_card = null where id = :'nce';
select test.eq('extra days refused before this came are not shown as owed', jsonb_array_length(pg_temp.owed(:'r', :'nc')), 0);

-- ---------- the item is back: agreed extra days nobody paid are over (REQ-136)
select pg_temp.rental(:'l', :'r', 'Stage light', 20, 2) as eb \gset
select pg_temp.pay(:'eb', :'r', 'sp56');
select app.api('extension_ask', jsonb_build_object('account_id', :'r', 'id', :'eb', 'end', pg_temp.d(23))) #>> '{extension,id}' as ebe \gset
select app.api('extension_answer', jsonb_build_object('account_id', :'l', 'extension_id', :'ebe', 'accept', true));
select number as ebn from app.rental_extension where id = :'ebe' \gset
insert into app.payment_customer (party_id, customer_id, method_id) values (:'r', 'cus_eb', 'pm_eb') on conflict (party_id) do update set method_id = excluded.method_id;
select test.ok('while the rental runs the card is charged for them', app.api('extensions_due') -> 'charges' @> jsonb_build_array(jsonb_build_object('id', :'ebe')));
select app.api('extension_result', jsonb_build_object('id', :'ebe', 'error', 'The card was declined.'));
select app.api('owed_begin', jsonb_build_object('account_id', :'r', 'reference', :'ebn', 'token_sha256', pg_temp.h('sp57')));
begin;
update app.rent_request set status = 'disputed' where id = :'eb';
update app.rental_extension set status = 'accepted', tried_at = null where id = :'ebe';
select app.api('extensions_due') -> 'charges' @> jsonb_build_array(jsonb_build_object('id', :'ebe')) as eb_disputed \gset
rollback;
select test.eq('no charge while a dispute is open', :'eb_disputed', 'f');
begin;
update app.payment_request set sent_at = now() where reference = :'ebn';
update app.rent_request set status = 'returned' where id = :'eb';
select status as eb_sent from app.payment_request where reference = :'ebn' \gset
rollback;
select test.eq('a reported e-Transfer for them stays for a person to match', :'eb_sent', 'open');
begin;
select app.payment_record(jsonb_build_object('reference', :'ebn', 'party_id', :'r', 'kind', 'charge', 'off_session', true, 'intent', '{"id": "pi_eb", "status": "succeeded", "amount": 5000, "amount_received": 5000, "currency": "cad", "charge_id": "ch_eb"}'::jsonb)) as pay_eb \gset
update app.rent_request set status = 'returned', returned_at = pg_temp.d(24) where id = :'eb';
select exists (select 1 from app.todo where subject = 'paid_for_nothing:' || :'pay_eb' and done_at is null) as eb_lost, exists (select 1 from app.todo where subject = 'extra-days:' || :'ebe' and role = 'finance') as eb_late \gset
rollback;
select test.eq('a charge the run never finished is given back by a person', :'eb_lost', 't');
select test.eq('kept past its last day without paying for the extra days: Finance decides on a late charge', :'eb_late', 't');
update app.rent_request set status = 'returned', returned_at = now() where id = :'eb';
select test.ok('returned: taken back, the pay link is closed, nothing is owed or charged', (select status from app.rental_extension where id = :'ebe') = 'cancelled' and (select status from app.payment_request where reference = :'ebn') = 'canceled'
  and jsonb_array_length(pg_temp.owed(:'r', :'eb')) = 0 and not app.api('extensions_due') -> 'charges' @> jsonb_build_array(jsonb_build_object('id', :'ebe')) and not exists (select 1 from app.todo where subject = 'extra-days:' || :'ebe'));

-- ---------- D. ask again
select pg_temp.ask(:'l', :'r', 'Keyboard with case', 12, 2) as w \gset
select app.api('request_offer', jsonb_build_object('account_id', :'l', 'id', :'w', 'price', '70'));
select test.throws('an offer that is open is answered, not asked again', format($$select app.api('request_again', jsonb_build_object('account_id', %L, 'id', %L))$$, :'r', :'w'), 'still open');
update app.rent_offer set expires_at = now() - interval '1 minute' where request_id = :'w';
select app.api('request_again', jsonb_build_object('account_id', :'r', 'id', :'w')) as w2 \gset
select test.ok('one tap sends the same request again', :'w2'::jsonb ->> 'id' <> :'w' and (:'w2'::jsonb ->> 'start_date')::date = pg_temp.d(12) and (pg_temp.q(:'w')).status = 'expired');
select test.ok('staff acting as the member do not pay', (select prosrc like '%''owed_begin'', ''request_again''%' from pg_proc where oid = 'app.act_as_guard(text,jsonb)'::regprocedure));

-- ---------- the books: a balance and its refund are split between the lister, the fee, the commission and the tax
select app.ledger_payment(y) from app.payment y where y.reference = pg_temp.adj(:'x') and y.kind = 'charge' and y.status = 'succeeded';
select test.ok('a paid balance is not left in the unknown account', not exists (select 1 from app.journal j join app.journal_line n on n.journal_id = j.id join app.payment y on j.source_key = 'pay:' || y.id where y.reference like 'AJD-%' and n.account_code = '2400'));
-- a price down that was refunded, then a delivery that is paid: each is split by its own change
select pg_temp.rental(:'l', :'r', 'Road case', 20, 4) as lb \gset
update app.rent_request set handoff = 'delivery', handoff_address = '1 Test St', handoff_postal = 'M5V 1A1' where id = :'lb';
select pg_temp.pay(:'lb', :'r', 'sp60');
select pg_temp.change(:'sup', :'lb', '{"price": "100"}');
select test.eq('the refund carries the parts of the price cut', (select app.parts_total(parts) from app.refund_ask where request_id = :'lb' and status = 'waiting'), -pg_temp.credit(:'lb'));
select app.door(:'adm', 'aal2', 'admin_do', 'refund_decide', jsonb_build_object('id', id, 'approve', true)) from app.refund_ask where request_id = :'lb' and status = 'waiting';
select pg_temp.change(:'sup', :'lb', '{"delivery": "112"}');
select test.eq('what is open is what is owed', pg_temp.open(:'lb'), pg_temp.due(:'lb'));
select pg_temp.pi(pg_temp.begin(pg_temp.adj(:'lb'), :'r', 'sp61'), 'sp61', 'succeeded');
select app.ledger_payment(y) from app.payment y where y.reference = pg_temp.adj(:'lb') and y.status = 'succeeded';
select test.ok('the delivery is the lister''s: no fee, no commission, no tax moves', (select sum(n.credit_cents - n.debit_cents) from app.journal j join app.journal_line n on n.journal_id = j.id join app.payment y on j.source_key = 'pay:' || y.id where y.reference = pg_temp.adj(:'lb') and n.account_code = '2000') = 11200
  and not exists (select 1 from app.journal j join app.journal_line n on n.journal_id = j.id join app.payment y on j.source_key = 'pay:' || y.id where y.reference = pg_temp.adj(:'lb') and n.account_code in ('4000', '4010', '2100')) and pg_temp.open(:'lb') = 0);
select test.eq('what is open equals the balance on every rental with no refund waiting', (select count(*) from app.rent_request q where q.change_open is not null and q.status <> 'cancelled' and app.parts_total(q.change_open) <> app.change_due_cents(q) + coalesce((select sum(amount_cents) from app.refund_ask a where a.request_id = q.id and a.change and a.status = 'waiting'), 0)), 0::bigint);

-- cancelled after mixed changes: the books end at what the lister keeps, whatever order the refunds go out in
create function pg_temp.post(q uuid) returns void language plpgsql as $$ declare e jsonb; begin
  perform app.ledger_payment(y) from app.payment y where y.kind = 'charge' and y.status = 'succeeded' and y.id in (select payment_id from app.rental_charges(pg_temp.q(q)));
  for e in select jsonb_array_elements(app.api('refunds_due')) loop
    perform app.refund_event(jsonb_build_object('refund_id', 're_' || (e ->> 'id'), 'intent_id', e ->> 'intent_id', 'amount', (e ->> 'amount_cents')::bigint, 'status', 'succeeded'));
    perform app.api('refund_result', jsonb_build_object('id', e ->> 'id', 'ok', true, 'refund_id', 're_' || (e ->> 'id')));
  end loop;
  perform app.ledger_refund(y) from app.payment y where y.kind = 'refund' and y.refund_id in (select refund_id from app.refund_ask where request_id = q); end $$;
create function pg_temp.book(q uuid, p text) returns bigint language sql as $$ select coalesce(sum(n.credit_cents - n.debit_cents), 0)::bigint from app.journal j join app.journal_line n on n.journal_id = j.id
  where n.account_code like p and j.ref in (select number from app.rent_request where id = q union all select number from app.rental_change where request_id = q) $$;
create function pg_temp.mixed(p_l uuid, p_r uuid, s uuid, a uuid, k text, p_day integer) returns uuid language plpgsql as $$ declare v uuid; begin
  v := pg_temp.rental(p_l, p_r, 'Mixed changes', p_day, 4);
  update app.rent_request set handoff = 'delivery', handoff_address = '1 Test St', handoff_postal = 'M5V 1A1' where id = v;
  perform pg_temp.pay(v, p_r, k); perform pg_temp.change(s, v, '{"price": "90"}');
  perform app.door(a, 'aal2', 'admin_do', 'refund_decide', jsonb_build_object('id', id, 'approve', true)) from app.refund_ask where request_id = v and status = 'waiting';
  perform pg_temp.post(v); perform pg_temp.change(s, v, '{"delivery": "80"}');
  perform pg_temp.pi(pg_temp.begin(pg_temp.adj(v), p_r, k || 'b'), k || 'b', 'succeeded');
  perform pg_temp.change(s, v, '{"delivery": "20", "price": "60"}'); return v; end $$;
select pg_temp.mixed(:'l', :'r', :'sup', :'adm', 'sp62', 20) as mx \gset
select app.rental_cancel(:'mx', 'lister', :'l', 'The item broke.');
select test.ok('Refund approvals says the rental was cancelled after this refund was asked', (select e ->> 'reason' like '%went down after it was paid. The rental was cancelled after this was asked, and the cancellation refund does not include this money.' from jsonb_array_elements(app.door(:'adm', 'aal2', 'staff_read', 'approvals', '{}') -> 'refunds') e where e ->> 'request_id' = :'mx' limit 1)
  and not exists (select 1 from jsonb_array_elements(app.door(:'adm', 'aal2', 'staff_read', 'approvals', '{}') -> 'refunds') e where e ->> 'request_id' <> :'mx' and e ->> 'reason' like '%was cancelled after%' and (select status from app.rent_request where id = (e ->> 'request_id')::uuid) <> 'cancelled'));
select app.door(:'adm', 'aal2', 'admin_do', 'refund_decide', jsonb_build_object('id', id, 'approve', true)) from app.refund_ask where request_id = :'mx' and status = 'waiting';
select pg_temp.post(:'mx');
select test.ok('all of it went back: nothing is left for the lister, the fees or the tax', pg_temp.book(:'mx', '2000') = 0 and pg_temp.book(:'mx', '2100') = 0 and pg_temp.book(:'mx', '4%') = 0, concat_ws(' ', pg_temp.book(:'mx', '2000'), pg_temp.book(:'mx', '2100'), pg_temp.book(:'mx', '4%')));
select pg_temp.mixed(:'l', :'r', :'sup', :'adm', 'sp63', 1) as my \gset
select app.rental_cancel(:'my', 'renter', :'r', null);
select app.door(:'adm', 'aal2', 'admin_do', 'refund_decide', jsonb_build_object('id', id, 'approve', true)) from app.refund_ask where request_id = :'my' and status = 'waiting';
select pg_temp.post(:'my');
select test.ok('cancelled late: the books say what the lister earns', (pg_temp.q(:'my')).lister_earnings_cents > 0 and abs(pg_temp.book(:'my', '2000') - (pg_temp.q(:'my')).lister_earnings_cents) <= 1, pg_temp.book(:'my', '2000') || ' and ' || (pg_temp.q(:'my')).lister_earnings_cents);
-- a refund of a price cut that goes back as credit is split like the cut
select pg_temp.rental(:'l', :'r', 'Credit case', 20, 4) as wc \gset
update app.rent_request set handoff = 'delivery', handoff_address = '1 Test St', handoff_postal = 'M5V 1A1' where id = :'wc';
select pg_temp.pay(:'wc', :'r', 'sp64');
select pg_temp.change(:'sup', :'wc', '{"delivery": "60"}');
select pg_temp.pi(pg_temp.begin(pg_temp.adj(:'wc'), :'r', 'sp65'), 'sp65', 'succeeded');
select pg_temp.change(:'sup', :'wc', '{"delivery": "0"}');
select app.wallet_add(:'r', amount_cents, 'refund', 'Refund as credit', :'wc', id) from app.refund_ask where request_id = :'wc' and status = 'waiting';
select app.ledger_wallet(w) from app.wallet_entry w where w.rent_request_id = :'wc';
select test.eq('credit for a delivery taken off comes from the lister alone', (select sum(n.debit_cents - n.credit_cents) from app.journal j join app.journal_line n on n.journal_id = j.id join app.wallet_entry w on j.source_key = 'wallet:' || w.id where w.rent_request_id = :'wc' and n.account_code = '2000')::bigint, 6000::bigint);

-- ---------- a payment and a price change at the same moment: both lock the rental first (two sessions: docs/changes/0204_still_to_pay.md)
select pg_temp.rental(:'l', :'r', 'Patch bay', 20, 2) as lk \gset
select pg_temp.pay(:'lk', :'r', 'sp70');
select pg_temp.change(:'sup', :'lk', '{"price": "150"}');
select pg_temp.begin(pg_temp.adj(:'lk'), :'r', 'sp71') as lkb \gset
begin;
select app.payreq_settle((:'lkb'::jsonb ->> 'payreq_id')::uuid, '{"id": "pi_other", "status": "succeeded"}');
select xmax::text = pg_current_xact_id()::xid::text as held from app.rent_request where id = :'lk' \gset
commit;
select test.ok('settling a link locks its rental, also when the link itself changes nothing', :'held');
select test.ok('every step that takes a link, a charge or extra days locks the rental first', not exists (select 1 from (values ('payreq_settle', 'from app.payment_request where id = p_id for update'), ('payment_intent_event', 'app.payment_record('), ('d_etransfer_record', 'order by created_at desc limit 1 for update'), ('d_claim_capture', 'select * into c from app.claim'),
    ('api_claim_captured', 'select * into c from app.claim'), ('api_extension_result', 'select * into x from'), ('d_refund_decide', 'select * into a from app.refund_ask'), ('api_owed_begin', 'update app.payment_request')) v (f, t) join pg_proc p on p.proname = v.f and p.pronamespace = 'app'::regnamespace
  where position(v.t in p.prosrc) = 0 or least(nullif(position('app.payreq_lock(' in p.prosrc), 0), nullif(position('from app.rent_request where id = ' in p.prosrc), 0)) is null or least(nullif(position('app.payreq_lock(' in p.prosrc), 0), nullif(position('from app.rent_request where id = ' in p.prosrc), 0)) > position(v.t in p.prosrc)));
-- captured in the moment the rental was cancelled: a person gives it back
select pg_temp.begin(pg_temp.adj(:'lk'), :'r', 'sp72') as lkc \gset
select app.rental_cancel(:'lk', 'lister', :'l', 'The item broke.');
select pg_temp.pi(:'lkc'::jsonb, 'sp72', 'succeeded');
select test.ok('a balance paid on a cancelled rental is a task, not lost', exists (select 1 from app.todo t join app.payment y on t.subject = 'paid_for_nothing:' || y.id where y.intent_id = 'pi_sp72' and t.done_at is null));

-- ---------- the two sides of the lister's money and today's price
select test.eq('extra days cost today''s price when it is lower than the booked one', (app.extension_quote(q, l, q.end_date + 2) ->> 'subtotal_cents')::integer, 6000)
  from app.rent_request q, lateral (select (jsonb_populate_record(x, '{"price_day_cents": 3000}')).* from app.listing x where x.id = q.listing_id) l where q.id = :'x';
insert into app.payout (party_id, reference, amount_cents, currency, eligible_at) select lister_id, 'AJP-sptest', lister_earnings_cents, lower(currency), now() from app.rent_request where id = :'a' returning id as po \gset
update app.rent_request set status = 'closed', payout_id = :'po' where id = :'a';
select test.throws('a rental already paid out to the lister keeps its price', format($$select pg_temp.change(%L, %L, '{"price": "240"}')$$, :'adm', :'a'), 'already paid out');
update app.setting set value = '30' where key = 'price_drop_max_pct';
update app.setting set value = 'true' where key = 'extensions_at_once';
