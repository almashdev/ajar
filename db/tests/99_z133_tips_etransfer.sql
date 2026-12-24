-- 0133: a replaced tip is never lost or credited twice; an e-Transfer is recorded once and books like a card payment.
select test.suite('tips_etransfer');
update app.setting set value = 'false' where key in ('id_check_on', 'require_lister_approval', 'payout_auto');
select test.mk_staff('EtFin', 'finance') as fin \gset
select test.mk_staff('EtSup', 'support') as sup \gset
select app.api('account_register', '{"email": "etl@example.test", "name": "Et Lister", "password_hash": "x"}') ->> 'id' as l \gset
select app.api('account_register', '{"email": "etr@example.test", "name": "Et Renter", "password_hash": "x"}') ->> 'id' as r \gset
update app.account set email_verified_at = now() where id in (:'l', :'r');
create or replace function pg_temp.d(n integer) returns text language sql as $$ select ((now() at time zone 'America/Toronto')::date + n)::text $$;
create or replace function pg_temp.tok(t text) returns text language sql as $$ select encode(sha256(t::bytea), 'hex') $$;
select (app.api('listing_start', jsonb_build_object('account_id', :'l')) ->> 'id') as lid \gset
select app.api('listing_save', jsonb_build_object('account_id', :'l', 'id', :'lid', 'fields', jsonb_build_object('title', 'Tile saw for e-Transfer', 'category_id', 'tools', 'place_id', 'toronto', 'condition', 'good',
  'price_day', '40', 'description', 'A wet tile saw with a stand and a new blade. Cuts to 24 inches.')));
update app.listing set status = 'published', published_at = now(), units = 9, slug = 'tile-saw-et-' || left(replace(id::text, '-', ''), 8) where id = :'lid';
select slug from app.listing where id = :'lid' \gset
create function pg_temp.book(p_slug text, p_r text, p_l text, n integer) returns uuid language plpgsql as $$
declare v uuid; begin
  v := (app.api('request_create', jsonb_build_object('slug', p_slug, 'account_id', p_r, 'start', pg_temp.d(n), 'end', pg_temp.d(n + 1))) ->> 'id')::uuid;
  perform app.api('request_answer', jsonb_build_object('account_id', p_l, 'id', v, 'action', 'accept'));
  return v; end $$;
create function pg_temp.settle(p_id text, p_pi text, p_cents integer) returns jsonb language sql as $$
  select app.payreq_settle(p_id::uuid, jsonb_build_object('id', p_pi, 'status', 'succeeded', 'amount', p_cents, 'amount_received', p_cents, 'currency', 'cad', 'charge_id', 'ch_' || p_pi)) $$;

-- the e-Transfer: said, listed, recorded once, booked
select pg_temp.book(:'slug', :'r', :'l', 3) as q \gset
select number as num, total_cents as tot from app.rent_request where id = :'q' \gset
select app.api('pay_begin', jsonb_build_object('account_id', :'r', 'id', :'q', 'token_sha256', pg_temp.tok('et-1')));
select app.api('etransfer_sent', jsonb_build_object('token_sha256', pg_temp.tok('et-1')));
select app.api('etransfer_sent', jsonb_build_object('token_sha256', pg_temp.tok('et-1')));
select test.eq('saying it twice makes one to-do for Finance', (select count(*) from app.todo where subject = 'etransfer:' || :'num' and role = 'finance'), 1::bigint);
select test.ok('Finance sees it waiting', app.door(:'fin', 'aal2', 'staff_read', 'etransfers') -> 'rows' @> jsonb_build_array(jsonb_build_object('reference', :'num', 'amount_cents', :'tot'::integer)));
select test.throws('Support cannot see the list', format($$select app.door(%L, 'aal2', 'staff_read', 'etransfers')$$, :'sup'), 'role');
select test.throws('Support cannot record money', format($$select app.door(%L, 'aal2', 'staff_do', 'etransfer_record', '{"reference": "%s", "amount": "1", "bank_ref": "CA12345"}')$$, :'sup', :'num'), 'role');
select test.throws('another amount is refused', format($$select app.door(%L, 'aal2', 'staff_do', 'etransfer_record', '{"reference": "%s", "amount": "1", "bank_ref": "CA12345"}')$$, :'fin', :'num'), 'exactly');
select test.throws('the bank number is needed', format($$select app.door(%L, 'aal2', 'staff_do', 'etransfer_record', '{"reference": "%s", "amount": "1", "bank_ref": ""}')$$, :'fin', :'num'), 'bank');
select app.door(:'fin', 'aal2', 'staff_do', 'etransfer_record', jsonb_build_object('reference', lower(:'num'), 'amount', round(:'tot'::numeric / 100, 2)::text, 'bank_ref', 'ca 12345'));
select test.ok('the rental is booked and paid by hand', (select status = 'confirmed' and paid_at is not null and payment_id is not null and payment_mode = 'manual' from app.rent_request where id = :'q'));
select test.ok('the to-do is done', not exists (select 1 from app.todo where subject = 'etransfer:' || :'num' and done_at is null));
select test.throws('it cannot be recorded twice', format($$select app.door(%L, 'aal2', 'staff_do', 'etransfer_record', '{"reference": "%s", "amount": "%s", "bank_ref": "CA999999"}')$$, :'fin', :'num', round(:'tot'::numeric / 100, 2)), 'already paid');
select test.ok('the lister will be paid', (app.lister_balance(:'l') ->> 'pending_cents')::integer = (select lister_earnings_cents from app.rent_request where id = :'q'));
select app.api('ledger_sweep');
select test.ok('the books show it in the bank, not at the card processor', (select sum(l.debit_cents - l.credit_cents) filter (where l.account_code = '1010') = :'tot'::bigint and coalesce(sum(l.debit_cents) filter (where l.account_code = '1000'), 0) = 0
  from app.journal j join app.journal_line l on l.journal_id = j.id where j.source_key = 'pay:' || (select payment_id from app.rent_request where id = :'q')));
-- one bank transfer pays one thing
select pg_temp.book(:'slug', :'r', :'l', 10) as q2 \gset
select number as num2, total_cents as tot2 from app.rent_request where id = :'q2' \gset
select test.throws('the same transfer cannot pay a second rental', format($$select app.door(%L, 'aal2', 'staff_do', 'etransfer_record', '{"reference": "%s", "amount": "%s", "bank_ref": "CA12345"}')$$, :'fin', :'num2', round(:'tot2'::numeric / 100, 2)), 'already recorded');
select app.door(:'fin', 'aal2', 'staff_do', 'etransfer_record', jsonb_build_object('reference', :'num2', 'amount', round(:'tot2'::numeric / 100, 2)::text, 'bank_ref', 'CA67890'));
select test.ok('an accepted rental with no pay link can be recorded too', (select status = 'confirmed' and payment_id is not null from app.rent_request where id = :'q2'));
-- cancelled: the refund is a to-do for Finance, never a card refund
select app.api('rental_cancel', jsonb_build_object('account_id', :'r', 'id', :'q2'));
select test.ok('a cancelled e-Transfer rental is given back by hand', exists (select 1 from app.todo where subject = 'refund_hand:' || :'q2') and not exists (select 1 from app.refund_ask where request_id = :'q2'));
select test.throws('a rental that is not waiting is refused', format($$select app.door(%L, 'aal2', 'staff_do', 'etransfer_record', '{"reference": "AJ-99999999", "amount": "10", "bank_ref": "CA5555"}')$$, :'fin'), 'not waiting');
-- a card link refuses "I sent it"
select pg_temp.book(:'slug', :'r', :'l', 20) as q3 \gset
select app.api('pay_begin', jsonb_build_object('account_id', :'r', 'id', :'q3', 'token_sha256', pg_temp.tok('et-3'))) ->> 'payreq_id' as pr3 \gset
select app.payreq_attach(:'pr3', 'pi_et_3');
select test.throws('a card link takes a card', format($$select app.api('etransfer_sent', '{"token_sha256": "%s"}')$$, pg_temp.tok('et-3')), 'takes a card');

-- the replaced tip
update app.rent_request set status = 'closed', picked_up_at = now() - interval '2 days', returned_at = now() - interval '1 day', closed_at = now() where id = :'q';
select app.api('tip_set', jsonb_build_object('account_id', :'r', 'id', :'q', 'amount', '10', 'token_sha256', pg_temp.tok('tip-a'))) as a \gset
select app.payreq_attach((:'a'::jsonb ->> 'payreq_id')::uuid, 'pi_tip_a');
select app.api('tip_set', jsonb_build_object('account_id', :'r', 'id', :'q', 'amount', '20', 'token_sha256', pg_temp.tok('tip-b'))) as b \gset
select app.payreq_attach((:'b'::jsonb ->> 'payreq_id')::uuid, 'pi_tip_b');
select test.eq('replacing a tip closes its old link', (select status from app.payment_request where id = (:'a'::jsonb ->> 'payreq_id')::uuid), 'canceled');
select test.eq('paying the old link is not booked', pg_temp.settle(:'a'::jsonb ->> 'payreq_id', 'pi_tip_a', 1000) ->> 'ok', 'false');
select test.ok('money that came in all the same is a to-do for Finance', exists (select 1 from app.todo where subject = 'closed-link:' || (:'a'::jsonb ->> 'payreq_id') and role = 'finance'));
select pg_temp.settle(:'b'::jsonb ->> 'payreq_id', 'pi_tip_b', 2000);
select pg_temp.settle(:'b'::jsonb ->> 'payreq_id', 'pi_tip_b', 2000);
select test.eq('the new tip is credited once', (select sum(cents) from app.tip where request_id = :'q' and status = 'paid'), 2000::bigint);
-- a link replaced before this change is still open: paying it credits that tip, once
update app.payment_request set status = 'open' where id = (:'a'::jsonb ->> 'payreq_id')::uuid;
select pg_temp.settle(:'a'::jsonb ->> 'payreq_id', 'pi_tip_a', 1000);
select pg_temp.settle(:'a'::jsonb ->> 'payreq_id', 'pi_tip_a', 1000);
select test.eq('a paid tip is credited even when it had been replaced', (select status from app.tip where number = :'a'::jsonb ->> 'reference'), 'paid');
select test.eq('and both tips are in the balance, once each', (app.lister_balance(:'l') ->> 'tips_cents')::integer, 3000);
select app.lister_withdraw(:'l');
select test.eq('and paid out once each', (select sum(o.amount_cents) from app.payout o where o.reference like 'AJT-%' and o.party_id = :'l'), 3000::numeric);
select test.throws('one payment cannot be two tips', format($$update app.tip set payment_id = (select payment_id from app.tip where number = %L) where number = %L$$, :'a'::jsonb ->> 'reference', :'b'::jsonb ->> 'reference'), 'tip_one_payment');
