-- 0194 what the customer owes (REQ-112): changed offers and rentals, the balance and the credit, extensions billed once,
-- what is still to pay and paying it.
select test.suite('still to pay');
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
select pg_temp.change(:'adm', :'a', '{"price": "250"}');
select app.door(:'adm', 'aal2', 'admin_do', 'refund_decide', jsonb_build_object('id', id, 'approve', true)) from app.refund_ask where request_id = :'a' and status = 'waiting';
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
select number as im from app.instalment where rent_request_id = :'m' and seq = 2 \gset
select test.ok('the refused month is on the list, overdue', pg_temp.owed(:'r', :'m') #>> '{0,reference}' = :'im' and (pg_temp.owed(:'r', :'m') #>> '{0,overdue}')::boolean and jsonb_array_length(pg_temp.owed(:'r', :'m')) = 1);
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
select (pg_temp.q(:'g')).lister_earnings_cents as eg \gset
select pg_temp.pi(pg_temp.begin(:'kn', :'r', 'sp31'), 'sp31', 'succeeded');
select test.ok('paid: the charge is whole and the lister gets it', (select collected_cents from app.claim where id = :'k') = 9000 and (pg_temp.q(:'g')).lister_earnings_cents = :eg + 4000 and jsonb_array_length(pg_temp.owed(:'r', :'g')) = 0);

-- ---------- A. cash at pickup and a company invoice: shown with how to pay
select pg_temp.rental(:'l', :'r', 'Speaker pair', 9, 2) as p1 \gset
select pg_temp.pay(:'p1', :'r', 'sp40', '{"plan": "pickup"}');
select pg_temp.change(:'sup', :'p1', '{"price": "110"}');
select test.ok('cash at pickup shows the changed total, with no separate balance', pg_temp.owed(:'r', :'p1') #>> '{0,kind}' = 'cash' and (pg_temp.owed(:'r', :'p1') #>> '{0,cents}')::integer = (pg_temp.q(:'p1')).total_cents and pg_temp.due(:'p1') = 0);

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

-- ---------- the two sides of the lister's money and today's price
select test.eq('extra days cost today''s price when it is lower than the booked one', (app.extension_quote(q, l, q.end_date + 2) ->> 'subtotal_cents')::integer, 6000)
  from app.rent_request q, lateral (select (jsonb_populate_record(x, '{"price_day_cents": 3000}')).* from app.listing x where x.id = q.listing_id) l where q.id = :'x';
insert into app.payout (party_id, reference, amount_cents, currency, eligible_at) select lister_id, 'AJP-sptest', lister_earnings_cents, lower(currency), now() from app.rent_request where id = :'a' returning id as po \gset
update app.rent_request set status = 'closed', payout_id = :'po' where id = :'a';
select test.throws('a rental already paid out to the lister keeps its price', format($$select pg_temp.change(%L, %L, '{"price": "240"}')$$, :'adm', :'a'), 'already paid out');
