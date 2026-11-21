-- @almash/ledger: the package's own database suite, on the host stub. Every check raises when it fails.
\set ON_ERROR_STOP 1
create function pg_temp.ok(p_ok boolean, p_name text) returns void language plpgsql as $$ begin if p_ok is not true then raise exception 'FAILED: %', p_name; end if; raise notice 'ok: %', p_name; end $$;
create function pg_temp.refused(p_sql text, p_name text) returns void language plpgsql as $$ begin
  begin execute p_sql; exception when others then raise notice 'ok: % (%)', p_name, left(sqlerrm, 60); return; end; raise exception 'FAILED (was allowed): %', p_name; end $$;
create function pg_temp.bal(p_code text, p_party uuid default null) returns bigint language sql as $$ select coalesce(sum(debit_cents - credit_cents), 0)::bigint from app.journal_line where account_code = p_code and (p_party is null or party_id = p_party) $$;
insert into app.staff (name, email, role) values ('Fin Tester', 'fin@example.test', 'finance') returning id as fin \gset
insert into app.staff (name, email, role) values ('Adm Tester', 'adm@example.test', 'admin') returning id as adm \gset
insert into app.staff (name, email, role) values ('Sup Tester', 'sup@example.test', 'support') returning id as sup \gset
insert into app.account (name, email) values ('Pat Partner', 'pat@example.test') returning id as party \gset
select set_config('ledger.party', :'party', false) \gset x_

-- the business's own rules: an order ORD-n is 10 percent fee (4000), 13 percent tax on the fee (2100), the rest owed to the partner
create or replace function app.ledger_parts(p_ref text, p_kind text) returns jsonb language sql stable as $$
  select case when p_ref like 'ORD-%' then jsonb_build_array(jsonb_build_object('a', '4000', 'cents', 1000), jsonb_build_object('a', '2100', 'cents', 130),
    jsonb_build_object('a', '2000', 'party', current_setting('ledger.party'), 'cents', 8870)) end $$;

-- 1. an entry balances or is refused; a key posts once; entries are never changed
select pg_temp.ok(app.ledger_post('t:1', 'manual', current_date, 'T-1', 'Opening cash', '[{"a": "1010", "cents": 50000}, {"a": "3000", "cents": -50000}]') is not null, 'a balanced entry posts');
select pg_temp.ok(app.ledger_post('t:1', 'manual', current_date, 'T-1', 'Opening cash', '[{"a": "1010", "cents": 50000}, {"a": "3000", "cents": -50000}]') is null, 'the same key posts nothing the second time');
select pg_temp.refused($$select app.ledger_post('t:2', 'manual', current_date, null, 'One sided', '[{"a": "1010", "cents": 100}, {"a": "3000", "cents": -99}]')$$, 'an entry that does not balance is refused');
select pg_temp.ok(not exists (select 1 from app.journal where source_key = 't:2'), 'and leaves nothing behind');
select pg_temp.refused($$update app.journal set memo = 'changed' where source_key = 't:1'$$, 'an entry cannot be changed');
select pg_temp.refused($$delete from app.journal_line$$, 'a line cannot be removed');
select pg_temp.refused($$select app.ledger_post('t:3', 'manual', current_date, null, 'Bad account', '[{"a": "9999", "cents": 100}, {"a": "3000", "cents": -100}]')$$, 'an unknown account is refused');

-- 2. spreading an amount keeps every cent, also with a negative part
select pg_temp.ok((select sum((e ->> 'cents')::bigint) from jsonb_array_elements(app.ledger_alloc(10001, '[{"a": "4000", "cents": 1}, {"a": "2100", "cents": 1}, {"a": "2000", "cents": 1}]')) e) = 10001, 'alloc keeps every cent');
select pg_temp.ok((select sum((e ->> 'cents')::bigint) from jsonb_array_elements(app.ledger_alloc(9000, '[{"a": "4000", "cents": 1000}, {"a": "2000", "cents": 9000}, {"a": "5020", "cents": -1000}]', -1)) e) = -9000, 'alloc with a discount part and a sign');

-- 3. a card payment, its refund, a payout, a chargeback: all through the sweep, each once
insert into app.payment (reference, kind, status, amount_cents, captured_cents) values ('ORD-1', 'charge', 'succeeded', 10000, 10000) returning id as pay \gset
insert into app.payment (reference, kind, status, amount_cents, captured_cents) values ('LOOSE', 'manual', 'succeeded', 2500, 2500);
select pg_temp.ok((app.api_ledger_sweep('{}') ->> 'posted')::integer = 2, 'the sweep posts both payments');
select pg_temp.ok(pg_temp.bal('4000') = -1000 and pg_temp.bal('2100') = -130 and pg_temp.bal('2000', :'party') = -8870, 'the card payment is split by the business rule');
select pg_temp.ok(pg_temp.bal('5000') = 320 and pg_temp.bal('1000') = 10000 - 320, 'the processing fee is booked at the rate in settings');
select pg_temp.ok(pg_temp.bal('2400') = -2500 and pg_temp.bal('1010') = 50000 + 2500, 'a payment nothing claims waits in unallocated payments, in the bank');
select pg_temp.ok((app.api_ledger_sweep('{}') ->> 'posted')::integer = 0, 'a second sweep posts nothing');
insert into app.payment (reference, kind, status, amount_cents, parent_id) values ('ORD-1', 'refund', 'succeeded', 5000, :'pay');
insert into app.payout (reference, party_id, status, amount_cents, sent_at) values ('ORD-1', :'party', 'sent', 4000, now());
insert into app.payment_dispute (dispute_id, payment_id, status, amount_cents) values ('dp_1', :'pay', 'lost', 1000);
select pg_temp.ok((app.api_ledger_sweep('{}') ->> 'posted')::integer = 4, 'refund, payout, chargeback opened and lost post');
select pg_temp.ok(pg_temp.bal('4900') = 500 and pg_temp.bal('2100') = -65 and pg_temp.bal('2000', :'party') = -8870 + 4435 + 4000, 'the refund gives back each part in proportion; the payout pays the partner');
select pg_temp.ok(pg_temp.bal('5010') = 1000 and pg_temp.bal('1200') = 0, 'a lost chargeback is an expense and clears the held funds');
select pg_temp.ok((select sum(debit_cents) = sum(credit_cents) from app.journal_line), 'the whole ledger balances');

-- 4. a business event through the hooks; one that fails becomes one to do and stops nothing
create table app.gift (id uuid primary key default gen_random_uuid(), cents bigint not null, bad boolean not null default false);
insert into app.ledger_account (code, name, type) values ('5020', 'Goodwill credit', 'expense'), ('2300', 'Customer credit', 'liability');
create or replace function app.ledger_extra_due(p_limit integer) returns table (k text, o integer, i text) language sql stable as $$
  select 'gift:' || g.id, 30, g.id::text from app.gift g where not exists (select 1 from app.journal j where j.source_key = 'gift:' || g.id) limit p_limit $$;
create or replace function app.ledger_extra_post(p_key text, p_o integer, p_i text) returns void language plpgsql as $$
begin perform app.ledger_post(p_key, 'gift', (now() at time zone 'America/Toronto')::date, null, 'Goodwill credit', jsonb_build_array(jsonb_build_object('a', case when g.bad then '9999' else '5020' end, 'cents', g.cents), jsonb_build_object('a', '2300', 'cents', -g.cents))) from app.gift g where g.id = p_i::uuid; end $$;
insert into app.gift (cents) values (700); insert into app.gift (cents, bad) values (300, true);
select app.api_ledger_sweep('{}') as sw \gset
select pg_temp.ok((:'sw'::jsonb ->> 'posted')::integer = 1 and (:'sw'::jsonb ->> 'failed')::integer = 1, 'the hook posts the good event and counts the bad one');
select pg_temp.ok(pg_temp.bal('5020') = 700 and (select count(*) from app.todo where kind = 'ledger_failed' and done_at is null) = 1, 'the failure is one to do for Finance');

-- 5. reports
select app.ledger_report('{"view": "tb"}') as tb \gset
select pg_temp.ok((select sum((r ->> 'debit_cents')::bigint) = sum((r ->> 'credit_cents')::bigint) from jsonb_array_elements(:'tb'::jsonb -> 'rows') r), 'trial balance: debits equal credits');
select app.ledger_report('{"view": "pl"}') as pl \gset
select pg_temp.ok((:'pl'::jsonb ->> 'revenue_cents')::bigint = 500 and (:'pl'::jsonb ->> 'expense_cents')::bigint = 320 + 1000 + 700 and (:'pl'::jsonb ->> 'net_cents')::bigint = 500 - 2020, 'profit and loss');
select app.ledger_report('{"view": "bs"}') as bs \gset
select pg_temp.ok((:'bs'::jsonb ->> 'assets_cents')::bigint = (:'bs'::jsonb ->> 'liabilities_cents')::bigint + (:'bs'::jsonb ->> 'equity_cents')::bigint, 'balance sheet: assets equal liabilities plus equity');
select app.ledger_report('{"view": "tax"}') as tax \gset
select pg_temp.ok((select (l ->> 'cents')::bigint from jsonb_array_elements(:'tax'::jsonb -> 'lines') l where l ->> 'line' = '109') = 65, 'GST/HST return: net tax is collected less given back');
select pg_temp.ok((app.ledger_report('{"view": "payouts"}') ->> 'total_cents')::bigint = 435 and app.ledger_report('{"view": "payouts"}') -> 'rows' -> 0 ->> 'name' = 'Pat Partner', 'what is owed, by party name');
select pg_temp.ok(jsonb_array_length(app.ledger_report('{"view": "gl", "account": "2000"}') -> 'rows') = 3, 'general ledger for one account');
select pg_temp.refused($$select app.ledger_report('{"view": "nope"}')$$, 'an unknown report is refused');

-- 6. staff: manual entries, reversal, month close, roles
select set_config('app.staff_id', :'sup', false) \gset x_
select pg_temp.refused($$select app.d_accounting('{"view": "tb"}')$$, 'Support cannot read the books');
select pg_temp.refused($$select app.d_ledger_entry('{"memo": "Bank fee", "account_1": "5900", "debit_1": "12.50", "account_2": "1010", "credit_2": "12.50"}')$$, 'Support cannot post');
select set_config('app.staff_id', :'fin', false) \gset x_
select (app.d_ledger_entry('{"memo": "Supplier bill with ITC", "account_1": "5900", "debit_1": "100", "account_2": "1300", "debit_2": "13", "account_3": "1010", "credit_3": "113"}') ->> 'id') as man \gset
select pg_temp.ok(pg_temp.bal('1300') = 1300 and (select count(*) from app.audit_log where action = 'ledger.entry') = 1, 'Finance posts a manual entry, audited');
select pg_temp.refused($$select app.d_ledger_entry('{"memo": "Lopsided", "account_1": "5900", "debit_1": "10", "account_2": "1010", "credit_2": "9"}')$$, 'debits must equal credits');
select pg_temp.ok((app.d_ledger_entry(jsonb_build_object('action', 'reverse', 'id', :'man')) ->> 'ok')::boolean and pg_temp.bal('1300') = 0, 'a manual entry is reversed by a new entry');
select pg_temp.refused(format($$select app.d_ledger_entry('{"action": "reverse", "id": "%s"}')$$, :'man'), 'and only once');
select to_char(date_trunc('month', now() at time zone 'America/Toronto') - interval '1 month', 'YYYY-MM-DD') as last \gset
select pg_temp.refused(format($$select app.d_ledger_period('{"month": "%s"}')$$, :'last'), 'a month with unposted events cannot be closed');
update app.todo set done_at = now() where kind = 'ledger_failed';
select pg_temp.ok((app.d_ledger_period(jsonb_build_object('month', :'last')) ->> 'ok')::boolean, 'Finance closes last month');
select pg_temp.refused(format($$select app.d_ledger_entry('{"memo": "Late entry", "posted_on": "%s", "account_1": "5900", "debit_1": "10", "account_2": "1010", "credit_2": "10"}')$$, :'last'), 'a manual entry in a closed month is refused');
select app.ledger_post('t:late', 'payment', :'last'::date, null, 'Late automatic entry', '[{"a": "1010", "cents": 100}, {"a": "2400", "cents": -100}]') as late \gset
select pg_temp.ok((select posted_on >= date_trunc('month', now() at time zone 'America/Toronto')::date and event_on = :'last'::date from app.journal where id = :late), 'an automatic entry dated in a closed month lands in the first open one and keeps its event date');
select pg_temp.refused(format($$select app.d_ledger_period('{"month": "%s", "action": "reopen"}')$$, :'last'), 'Finance cannot reopen a month');
select set_config('app.staff_id', :'adm', false) \gset x_
select pg_temp.ok((app.d_ledger_period(jsonb_build_object('month', :'last', 'action', 'reopen')) ->> 'ok')::boolean, 'an Admin can');
select pg_temp.refused(format($$select app.d_ledger_period('{"month": "%s"}')$$, to_char(now(), 'YYYY-MM-01')), 'the current month cannot be closed');

-- 7. the monthly statement goes to Finance once
select pg_temp.ok(app.api_ledger_sweep('{}') -> 'notices' = '[]'::jsonb, 'no statement while the ledger has no entry before this month (or it was sent)');
select pg_temp.ok((select sum(debit_cents) = sum(credit_cents) from app.journal_line), 'the ledger still balances at the end');
