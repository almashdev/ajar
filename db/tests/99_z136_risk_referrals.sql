-- 0136: REQ-017 a flagged account is not paid; refer a friend; promo codes planned ahead.
select test.suite('risk_referrals');
update app.setting set value = 'false' where key in ('id_check_on', 'require_lister_approval', 'payout_auto');
select test.mk_staff('RrFin', 'finance') as fin \gset
select test.mk_staff('RrTs', 'trust_safety') as ts \gset
select test.mk_staff('RrAdm', 'admin') as adm \gset
select test.mk_staff('RrMkt', 'marketing') as mkt \gset
create function pg_temp.acct(p_mail text, p_name text) returns uuid language plpgsql as $$ declare v uuid; begin v := (app.api('account_register', jsonb_build_object('email', p_mail, 'name', p_name, 'password_hash', 'x')) ->> 'id')::uuid; update app.account set email_verified_at = now() where id = v; return v; end $$;
create function pg_temp.queue(p uuid, p_ref text) returns uuid language sql as $$ select app.payout_queue(jsonb_build_object('party_id', p, 'reference', p_ref, 'amount_cents', 5000, 'eligible_at', now() - interval '1 minute')) $$;
create function pg_temp.st(p uuid) returns text language sql as $$ select status from app.payout where id = p $$;
select pg_temp.acct('rrgood@example.test', 'Good Lister') as good \gset
select pg_temp.acct('rrbad@example.test', 'Bad Lister') as bad \gset
select pg_temp.queue(:'good', 'RR-1') as p1 \gset
select test.eq('a normal lister is paid as usual', pg_temp.st(:'p1'), 'pending');
-- the test fraud pattern: two card disputes on the account
insert into app.payment (reference, party_id, kind, status, amount_cents, captured_cents, intent_id, disputed) values ('RR-A', :'bad', 'charge', 'succeeded', 5000, 5000, 'pi_rr_a', true), ('RR-B', :'bad', 'charge', 'succeeded', 5000, 5000, 'pi_rr_b', true);
insert into app.payment_dispute (dispute_id, payment_id, status, amount_cents) select 'dp_' || intent_id, id, 'needs_response', 5000 from app.payment where intent_id in ('pi_rr_a', 'pi_rr_b');
select test.ok('the risk panel flags the pattern', exists (select 1 from jsonb_array_elements(app.account_risk(:'bad') -> 'flags') f where f ->> 'code' = 'disputes' and (f ->> 'level')::integer = 3));
select pg_temp.queue(:'bad', 'RR-2') as p2 \gset
select test.eq('and its payout is blocked', pg_temp.st(:'p2'), 'held');
select test.ok('Trust and Safety has a to-do with the reason', exists (select 1 from app.todo where subject = 'payout-risk:' || :'p2' and role = 'trust_safety' and detail like '%dispute%'));
select app.payouts_manual_todos(50);
select test.ok('nobody is asked to pay it by hand', not exists (select 1 from app.todo where source in ('payout:' || :'p2', 'payout_approve:' || :'p2')) and exists (select 1 from app.todo where source in ('payout:' || :'p1', 'payout_approve:' || :'p1')));
select test.throws('Finance cannot lift a risk hold', format($$select app.door(%L, 'aal2', 'staff_do', 'payout_hold', '{"id": "%s", "hold": false}')$$, :'fin', :'p2'), 'An Admin lifts it');
select app.door(:'adm', 'aal2', 'staff_do', 'payout_hold', jsonb_build_object('id', :'p2', 'hold', false));
select app.payouts_risk_hold();
select test.ok('an Admin who checked lifts it, and it stays lifted', (select status = 'pending' and risk_cleared_by = :'adm' from app.payout where id = :'p2'));
-- Finance may hold and lift an ordinary one (it was refused before)
select app.door(:'fin', 'aal2', 'staff_do', 'payout_hold', jsonb_build_object('id', :'p1', 'hold', true, 'reason', 'Checking a claim'));
select test.eq('Finance can put a payout on hold', pg_temp.st(:'p1'), 'held');
select app.door(:'fin', 'aal2', 'staff_do', 'payout_hold', jsonb_build_object('id', :'p1', 'hold', false));
select test.eq('and lift it', pg_temp.st(:'p1'), 'pending');
-- suspended while a payout waits
select app.account_suspend(:'good', 'Checking', true);
select test.eq('suspending an account holds its waiting payouts at once', pg_temp.st(:'p1'), 'held');
select test.throws('and not even an Admin releases it while suspended', format($$select app.door(%L, 'aal2', 'staff_do', 'payout_hold', '{"id": "%s", "hold": false}')$$, :'adm', :'p1'), 'suspended');
select test.throws('nothing starts to send behind the check', format($$update app.payout set status = 'sending' where id = %L$$, :'p1'), 'on hold');
select app.door(:'ts', 'aal2', 'ops_do', 'account_fraud', jsonb_build_object('id', :'bad', 'reason', 'Two chargebacks')) where exists (select 1 from app.door_allow where call = 'ops_do' and name = 'account_fraud');
select app.door(:'ts', 'aal2', 'staff_do', 'account_fraud', jsonb_build_object('id', :'bad', 'reason', 'Two chargebacks')) where exists (select 1 from app.door_allow where call = 'staff_do' and name = 'account_fraud') and not exists (select 1 from app.account where id = :'bad' and fraud_at is not null);
select test.eq('an account removed as fraud is not paid, even after a clearance', pg_temp.st(:'p2'), 'held');

-- refer a friend
select pg_temp.acct('rrm@example.test', 'Mia Member') as m \gset
select test.ok('off: nothing is offered', app.api('my_discounts', jsonb_build_object('account_id', :'m')) ->> 'referral' is null);
update app.setting set value = 'true' where key = 'referral_on';
select app.api('my_discounts', jsonb_build_object('account_id', :'m')) #>> '{referral,code}' as rc \gset
select app.api('account_register', jsonb_build_object('email', 'rrf@example.test', 'name', 'Finn Friend', 'password_hash', 'x', 'ref', lower(:'rc'))) ->> 'id' as f \gset
select test.ok('the friend gets a code of their own for a first rental', exists (select 1 from app.promo_code where email = 'rrf@example.test' and first_rental and value = 1000));
select test.ok('a wrong link never stops anyone', app.api('account_register', '{"email": "rrx@example.test", "name": "Xi", "password_hash": "x", "ref": "NOPE"}') ->> 'id' is not null);
update app.account set suspended_at = null where id = :'good';
insert into app.listing (account_id, title, status, slug, published_at, price_day_cents, category_id, place_id) values (:'good', 'Ladder', 'published', 'rr-ladder', now(), 5000, 'tools', 'toronto') returning id as lid \gset
create function pg_temp.done(p_l uuid, p_r uuid, p_o uuid, p_pi text) returns uuid language plpgsql as $$ declare v uuid; y uuid; n text; begin
  insert into app.rent_request (listing_id, renter_id, lister_id, start_date, end_date, units, price_day_cents, subtotal_cents, currency, status) values (p_l, p_r, p_o, current_date - 5, current_date - 4, 1, 5000, 10000, 'CAD', 'returned') returning id, number into v, n;
  insert into app.payment (reference, party_id, kind, status, amount_cents, captured_cents, intent_id) values (n, p_r, 'charge', 'succeeded', 10000, 10000, p_pi) returning id into y;
  update app.rent_request set status = 'closed', closed_at = now(), paid_at = now(), payment_id = y, payment_mode = 'card' where id = v; return v; end $$;
select app.api('referrals_due');
select test.eq('no credit before a finished rental', app.wallet_balance(:'m'), 0::bigint);
select pg_temp.done(:'lid', :'f', :'good', 'pi_rr_f');
select app.api('referrals_due'); select app.api('referrals_due');
select test.eq('one credit after the first finished rental, never two', app.wallet_balance(:'m'), 1000::bigint);
-- the same person twice
select app.api('account_register', jsonb_build_object('email', 'rrs@example.test', 'name', 'Same Person', 'password_hash', 'x', 'ref', :'rc')) ->> 'id' as s \gset
insert into app.payment_customer (party_id, customer_id, method_id, card_brand, card_last4, card_exp_month, card_exp_year) values (:'m', 'cus_rr_m', 'pm_1', 'visa', '4242', 1, 2030), (:'s', 'cus_rr_s', 'pm_2', 'visa', '4242', 1, 2030);
select pg_temp.done(:'lid', :'s', :'good', 'pi_rr_s');
select app.api('referrals_due');
select test.ok('the same card on both accounts earns nothing and is looked at', app.wallet_balance(:'m') = 1000 and exists (select 1 from app.referral where friend_id = :'s' and status = 'blocked') and exists (select 1 from app.todo where kind = 'referral'));

-- codes planned ahead
select app.door(:'mkt', 'aal2', 'staff_do', 'promo_save', jsonb_build_object('code', 'RRSOON', 'kind', 'percent', 'value', '10', 'starts', current_date + 20, 'expires', current_date + 30, 'announce', true, 'label', '10% off for the holiday'));
select test.ok('a planned code is not shown yet', app.api('promo_live') is null or app.api('promo_live') ->> 'code' <> 'RRSOON');
update app.promo_code set starts_at = now() - interval '1 day' where code = 'RRSOON';
select test.eq('it shows on its first day', app.api('promo_live') ->> 'code', 'RRSOON');
select app.door(:'mkt', 'aal2', 'staff_do', 'promo_save', '{"code": "RRSOON", "action": "stop"}');
select test.ok('and goes when it is stopped', app.api('promo_live') is null or app.api('promo_live') ->> 'code' <> 'RRSOON');
select test.throws('a shown code needs a last day', format($$select app.door(%L, 'aal2', 'staff_do', 'promo_save', '{"code": "RRNOEND", "kind": "percent", "value": "10", "announce": true}')$$, :'mkt'), 'last day');
select test.throws('the last day is after the first', format($$select app.door(%L, 'aal2', 'staff_do', 'promo_save', '{"code": "RRBACK", "kind": "percent", "value": "10", "starts": "2030-02-01", "expires": "2030-01-01"}')$$, :'mkt'), 'before the first');
