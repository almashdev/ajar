-- The in-house ledger: balanced entries, every money event posted once, manual entries, month close, reports.
select test.suite('yp_ledger');
update app.setting set value = 'false' where key = 'id_check_on';  -- ID checks have their own suite (99_yp_ids)
update app.setting set value = 'false' where key = 'require_lister_approval';
update app.setting set value = 'false' where key = 'payout_auto';
select test.mk_staff('YlFin', 'finance') as fin \gset
select test.mk_staff('YlAdm', 'admin') as adm \gset
select test.mk_staff('YlSup', 'support') as sup \gset
select app.api('account_register', '{"email": "yll@example.test", "name": "Lou Ledger", "password_hash": "x"}') ->> 'id' as l \gset
select app.api('account_register', '{"email": "ylr@example.test", "name": "Rhea Books", "password_hash": "x"}') ->> 'id' as r \gset
update app.account set email_verified_at = now() where id in (:'l', :'r');
create function pg_temp.d(n integer) returns text language sql as $$ select ((now() at time zone 'America/Toronto')::date + n)::text $$;
create function pg_temp.rental(p_from integer, p_to integer) returns uuid language plpgsql as $$
declare v uuid; s text; q uuid; l uuid := (select id from app.account where email = 'yll@example.test'); r uuid := (select id from app.account where email = 'ylr@example.test'); begin
  v := (app.api('listing_start', jsonb_build_object('account_id', l)) ->> 'id')::uuid;
  perform app.api('listing_save', jsonb_build_object('account_id', l, 'id', v, 'fields', jsonb_build_object('title', 'Pressure washer with surface cleaner ' || p_from, 'category_id', 'tools', 'place_id', 'toronto', 'condition', 'good', 'price_day', '50', 'description', 'Strong and easy to move, with a long hose and the patio cleaner head.')));
  insert into app.listing_photo (listing_id, storage_key, content_type, bytes) values (v, 'listing/yl/' || replace(v::text, '-', '') || '.jpg', 'image/jpeg', 1000);
  perform app.api('listing_submit', jsonb_build_object('account_id', l, 'id', v));
  update app.listing set status = 'published', published_at = coalesce(published_at, now()) where id = v;
  s := (select slug from app.listing where id = v);
  q := (app.api('request_create', jsonb_build_object('slug', s, 'account_id', r, 'start', pg_temp.d(p_from), 'end', pg_temp.d(p_to))) ->> 'id')::uuid;
  perform app.api('request_answer', jsonb_build_object('account_id', l, 'id', q, 'action', 'accept'));
  return q;
end $$;
create function pg_temp.pay(p_request uuid, p_intent text) returns jsonb language plpgsql as $$
declare b jsonb; begin
  b := app.api('pay_begin', jsonb_build_object('account_id', (select renter_id from app.rent_request where id = p_request), 'id', p_request, 'token_sha256', encode(sha256(convert_to(p_intent, 'UTF8')), 'hex'), 'use_wallet', 'false'));
  perform app.payreq_attach((b ->> 'payreq_id')::uuid, p_intent);
  return b || app.payreq_settle((b ->> 'payreq_id')::uuid, jsonb_build_object('id', p_intent, 'status', 'succeeded', 'amount', (b ->> 'amount_cents')::bigint, 'amount_received', (b ->> 'amount_cents')::bigint, 'currency', 'cad', 'charge_id', 'ch_' || p_intent,
    'customer_id', 'cus_yl', 'method_id', 'pm_yl', 'card', '{"brand": "visa", "last4": "4242", "exp_month": 12, "exp_year": 2030, "funding": "credit"}'::jsonb));
end $$;
create function pg_temp.lines(p_key text) returns jsonb language sql as $$
  select coalesce(jsonb_object_agg(account_code, s), '{}') from (select l.account_code, sum(l.debit_cents - l.credit_cents) s from app.journal j join app.journal_line l on l.journal_id = j.id where j.source_key = p_key group by 1) x $$;
create function pg_temp.unbalanced() returns void language plpgsql as $$
declare v bigint; begin
  insert into app.journal (source_key, kind, posted_on, event_on, memo) values ('test:unbalanced', 'manual', current_date, current_date, 'One-sided entry') returning id into v;
  insert into app.journal_line (journal_id, account_code, debit_cents) values (v, '1010', 100);
  set constraints all immediate;
end $$;

-- the chart and the balance rule
select test.ok('the chart has the Canadian defaults', (select count(*) from app.ledger_account where code in ('2100', '2000', '2200', '4000', '4010', '4020', '5000')) = 7 and (select cra_line from app.ledger_account where code = '2100') = '103');
select test.throws('an entry that does not balance is refused', 'select pg_temp.unbalanced()', 'does not balance');
select test.ok('the external push is gone', to_regclass('app.acct_push') is null and to_regclass('app.acct_link') is null and not exists (select 1 from app.api_allow where name like 'acct_%'));

-- a card payment: cash in, the card fee, and the split into fees, tax and the lister's share
select pg_temp.rental(5, 7) as q1 \gset
select pg_temp.pay(:'q1', 'pi_yl_q1') as p1 \gset
select id as pay1 from app.payment where reference = (select number from app.rent_request where id = :'q1') and kind = 'charge' \gset
select app.api('ledger_sweep') as s1 \gset
select pg_temp.lines('pay:' || :'pay1') as j1 \gset
select test.ok('the payment posts once, balanced', (select count(*) from app.journal where source_key = 'pay:' || :'pay1') = 1
  and (select sum(debit_cents) = sum(credit_cents) from app.journal_line l join app.journal j on j.id = l.journal_id where j.source_key = 'pay:' || :'pay1'));
select test.ok('fees, tax and the lister''s share are credited as the rental says', (select (:'j1'::jsonb ->> '4000')::bigint = -coalesce(renter_fee_cents, 0) and (:'j1'::jsonb ->> '4010')::bigint = -coalesce(commission_cents, 0)
  and coalesce((:'j1'::jsonb ->> '2100')::bigint, 0) = -(coalesce(tax_cents, 0) + coalesce(handoff_tax_cents, 0)) and (:'j1'::jsonb ->> '2000')::bigint = -lister_earnings_cents from app.rent_request where id = :'q1'), :'j1');
select test.ok('the card fee is booked at the Settings rate', (:'j1'::jsonb ->> '5000')::bigint = round((select total_cents from app.rent_request where id = :'q1') * 0.029) + 30);
select test.ok('the lister''s share is theirs on the ledger', exists (select 1 from app.journal_line l join app.journal j on j.id = l.journal_id where j.source_key = 'pay:' || :'pay1' and l.account_code = '2000' and l.party_id = :'l'));
select app.api('ledger_sweep') as s2 \gset
select test.eq('a second sweep posts nothing again', (select count(*) from app.journal where source_key = 'pay:' || :'pay1'), 1::bigint);

-- a refund gives back in proportion; Ajar's fees given back show as refunded fees
insert into app.payment (reference, party_id, kind, status, amount_cents, currency, refund_id, parent_id) select reference, party_id, 'refund', 'succeeded', captured_cents / 2, currency, 're_yl_1', id from app.payment where id = :'pay1' returning id as ref1 \gset
select app.api('ledger_sweep') as s3 \gset
select pg_temp.lines('refund:' || :'ref1') as j2 \gset
select test.ok('the refund takes cash back out and reverses half the split', (:'j2'::jsonb ->> '1000')::bigint = -(select amount_cents from app.payment where id = :'ref1')
  and (:'j2'::jsonb ->> '4900')::bigint > 0 and (:'j2'::jsonb ->> '2000')::bigint > 0 and not (:'j2'::jsonb ? '4000'), :'j2');

-- wallet credit: a gift is an expense; spending it pays the rental
insert into app.wallet_entry (account_id, amount_cents, kind, note) values (:'r', 1500, 'gift', 'Sorry for the wait') returning id as w1 \gset
select app.api('ledger_sweep') as s4 \gset
select test.eq('a wallet gift is goodwill owed to the renter', pg_temp.lines('wallet:' || :'w1'), '{"2300": -1500, "5020": 1500}'::jsonb);
insert into app.wallet_entry (account_id, amount_cents, kind, note, rent_request_id) values (:'r', -1000, 'spent', 'Spent on a rental', :'q1') returning id as w2 \gset
select app.api('ledger_sweep') as s5 \gset
select test.ok('spending credit moves it into the rental''s split', (pg_temp.lines('wallet:' || :'w2') ->> '2300')::bigint = 1000 and (pg_temp.lines('wallet:' || :'w2') ->> '2000')::bigint < 0);

-- payouts, payout reversals, cash-at-pickup fees and their settling
insert into app.payout (party_id, reference, amount_cents, currency, eligible_at, status, transfer_id, sent_at) values (:'l', 'yl-payout', 4000, 'cad', now(), 'sent', 'tr_yl_1', now()) returning id as po \gset
select app.api('ledger_sweep') as s6 \gset
select test.eq('a sent payout lowers what the lister is owed', pg_temp.lines('payout:' || :'po'), '{"1000": -4000, "2000": 4000}'::jsonb);
update app.payout set reversed_cents = 1000 where id = :'po';
select app.api('ledger_sweep') as s7 \gset
select test.eq('money back from a payout is owed again', pg_temp.lines('payout_rev:' || :'po'), '{"1000": 1000, "2000": -1000}'::jsonb);
select pg_temp.rental(10, 11) as q2 \gset
insert into app.lister_fee_due (lister_id, rent_request_id, amount_cents) select lister_id, id, coalesce(renter_fee_cents, 0) + coalesce(tax_cents, 0) + coalesce(commission_cents, 0) from app.rent_request where id = :'q2' returning id as fee \gset
select app.api('ledger_sweep') as s8 \gset
select test.ok('a cash rental''s fees are revenue owed by the lister', (pg_temp.lines('fee:' || :'fee') ->> '1150')::bigint = (select amount_cents from app.lister_fee_due where id = :'fee') and not (pg_temp.lines('fee:' || :'fee') ? '2000'));
update app.lister_fee_due set settled_at = now() where id = :'fee';
select app.api('ledger_sweep') as s9 \gset
select test.ok('settled from a payout, it comes off what the lister is owed', (pg_temp.lines('fee_settled:' || :'fee') ->> '2000')::bigint = (select amount_cents from app.lister_fee_due where id = :'fee'));

-- chargebacks: held while open, an expense when lost
insert into app.payment_dispute (dispute_id, payment_id, status, amount_cents) values ('dp_yl_1', :'pay1', 'needs_response', 2500);
select app.api('ledger_sweep') as s10 \gset
select test.eq('an open chargeback moves the money to held', pg_temp.lines('dispute:dp_yl_1:open'), '{"1000": -2500, "1200": 2500}'::jsonb);
update app.payment_dispute set status = 'lost' where dispute_id = 'dp_yl_1';
select app.api('ledger_sweep') as s11 \gset
select test.eq('a lost chargeback is an expense', pg_temp.lines('dispute:dp_yl_1:lost'), '{"1200": -2500, "5010": 2500}'::jsonb);

-- manual entries, reversals and who may
select test.throws('Support cannot write entries', format($$select app.door(%L, 'aal2', 'staff_do', 'ledger_entry', '{"memo": "Bank fee", "account_1": "5000", "debit_1": "5", "account_2": "1010", "credit_2": "5"}')$$, :'sup'), 'role');
select test.throws('debits and credits must match', format($$select app.door(%L, 'aal2', 'staff_do', 'ledger_entry', '{"memo": "Bank fee", "account_1": "5000", "debit_1": "5", "account_2": "1010", "credit_2": "4"}')$$, :'fin'), 'must be equal');
select app.door(:'fin', 'aal2', 'staff_do', 'ledger_entry', '{"memo": "HST paid on software", "account_1": "1300", "debit_1": "13", "account_2": "1010", "credit_2": "13"}') ->> 'id' as man \gset
select test.ok('a manual entry posts and is audited', (select kind = 'manual' and created_by = :'fin' from app.journal where id = :'man') and exists (select 1 from app.audit_log where action = 'ledger.entry' and subject = :'man'));
select app.door(:'fin', 'aal2', 'staff_do', 'ledger_entry', jsonb_build_object('action', 'reverse', 'id', :'man'));
select test.ok('a reversal undoes it exactly', (select sum(l.debit_cents - l.credit_cents) from app.journal_line l join app.journal j on j.id = l.journal_id where j.id = :'man'::bigint or j.source_key = 'reverse:' || :'man' group by l.account_code having l.account_code = '1300') = 0);
select test.throws('an entry is reversed once', format($$select app.door(%L, 'aal2', 'staff_do', 'ledger_entry', '{"action": "reverse", "id": "%s"}')$$, :'fin', :'man'), 'already reversed');
select test.throws('entries are never changed', format($$update app.journal set memo = 'changed' where id = %s$$, :'man'), 'cannot be changed');

-- month close: manual entries refused, automatic ones land in the next open month; only Admin reopens
select test.throws('the current month cannot be closed', format($$select app.door(%L, 'aal2', 'staff_do', 'ledger_period', '{"month": "%s"}')$$, :'fin', pg_temp.d(0)), 'has ended');
update app.todo set done_at = now() where kind = 'ledger_failed' and done_at is null;
select app.door(:'fin', 'aal2', 'staff_do', 'ledger_period', jsonb_build_object('month', (date_trunc('month', now()) - interval '1 month')::date));
select test.throws('a closed month takes no manual entry', format($$select app.door(%L, 'aal2', 'staff_do', 'ledger_entry', '{"memo": "Late bill", "posted_on": "%s", "account_1": "5000", "debit_1": "5", "account_2": "1010", "credit_2": "5"}')$$, :'fin', (date_trunc('month', now()) - interval '1 month')::date), 'is closed');
select app.ledger_post('test:late', 'payment', ((date_trunc('month', now()) - interval '1 month')::date + 3), null, 'Late card payment', '[{"a": "1000", "cents": 100}, {"a": "2400", "cents": -100}]');
select test.ok('an automatic entry dated in it moves to the next open month', (select posted_on = date_trunc('month', now())::date from app.journal where source_key = 'test:late'));
select test.throws('Finance cannot reopen a month', format($$select app.door(%L, 'aal2', 'staff_do', 'ledger_period', '{"action": "reopen", "month": "%s"}')$$, :'fin', (date_trunc('month', now()) - interval '1 month')::date), 'role');
select app.door(:'adm', 'aal2', 'staff_do', 'ledger_period', jsonb_build_object('action', 'reopen', 'month', (date_trunc('month', now()) - interval '1 month')::date));

-- the reports agree with each other
select app.door(:'fin', 'aal2', 'staff_read', 'accounting', jsonb_build_object('view', 'tb', 'to', pg_temp.d(400))) as tb \gset
select test.ok('the trial balance balances', (select sum((x ->> 'debit_cents')::bigint) = sum((x ->> 'credit_cents')::bigint) from jsonb_array_elements(:'tb'::jsonb -> 'rows') x));
select app.door(:'fin', 'aal2', 'staff_read', 'accounting', jsonb_build_object('view', 'bs', 'to', pg_temp.d(400))) as bs \gset
select test.ok('assets equal liabilities plus equity', (:'bs'::jsonb ->> 'assets_cents')::bigint = (:'bs'::jsonb ->> 'liabilities_cents')::bigint + (:'bs'::jsonb ->> 'equity_cents')::bigint, :'bs');
select app.door(:'fin', 'aal2', 'staff_read', 'accounting', jsonb_build_object('view', 'tax', 'from', pg_temp.d(-40), 'to', pg_temp.d(40))) as tax \gset
select test.ok('the GST/HST report carries the CRA lines', (select array_agg(x ->> 'line' order by x ->> 'line') from jsonb_array_elements(:'tax'::jsonb -> 'lines') x) = array['101', '103', '104', '105', '106', '108', '109']);
select test.ok('payouts owed lists the lister', exists (select 1 from jsonb_array_elements(app.door(:'fin', 'aal2', 'staff_read', 'accounting', '{"view": "payouts"}') -> 'rows') x where x ->> 'party_id' = :'l'));
select test.throws('Support cannot read the books', format($$select app.door(%L, 'aal2', 'staff_read', 'accounting', '{"view": "tb"}')$$, :'sup'), 'role');

-- the monthly statement goes to Finance once
select app.ledger_post('test:old', 'manual', (date_trunc('month', now()) - interval '2 month')::date, null, 'Opening balance', '[{"a": "1010", "cents": 500}, {"a": "3000", "cents": -500}]');
delete from app.ledger_period where month = (date_trunc('month', now() at time zone 'America/Toronto') - interval '1 month')::date;
select app.api('ledger_sweep') as st \gset
select test.ok('last month''s statement goes to Finance', exists (select 1 from jsonb_array_elements(:'st'::jsonb -> 'notices') n where n ->> 'code' = 'staff_ledger_statement' and n -> 'to' ? 'ylfin@example.test'), :'st');
select test.eq('and only once', (select count(*) from jsonb_array_elements(app.api('ledger_sweep') -> 'notices') n where n ->> 'code' = 'staff_ledger_statement'), 0::bigint);
