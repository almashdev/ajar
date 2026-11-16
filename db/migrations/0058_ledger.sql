-- Accounting in Ajar itself (owner change 2026-11-15): the push to Xero or QuickBooks (0053) is retired and replaced by
-- an in-house double-entry ledger. A chart of accounts with Canadian defaults, journal entries that always balance (a
-- deferred constraint checks every entry at commit), automatic and idempotent posting of every money event (payments,
-- refunds, payouts, platform fees, chargebacks, wallet credit; tips when they ship), manual entries with an audit
-- trail, month close and lock, and the reports an accountant needs (general ledger, P&L, balance sheet, trial
-- balance, GST/HST by period with the CRA return lines, payouts owed). Existing money is posted by the first sweep.
-- New build: no source row covers it, see docs/changes.

-- ------------------------------------------------------------------ retire the external push (0053)
update app.todo set done_at = now() where kind = 'acct_failed' and done_at is null;
delete from app.door_area where name in ('acct_connect', 'acct_retry', 'accounting');
delete from app.door_allow where name in ('acct_connect', 'acct_retry', 'accounting');
delete from app.api_allow where name in ('acct_due', 'acct_result');
drop function app.d_acct_connect(jsonb);
drop function app.d_acct_retry(jsonb);
drop function app.d_accounting(jsonb);
drop function app.api_acct_due(jsonb);
drop function app.api_acct_result(jsonb);
drop function app.acct_payload(text, text);
drop table app.acct_push;
drop table app.acct_link;
delete from app.setting where key in ('acct_auto', 'acct_max_tries');

insert into app.setting (key, value, label, grp, is_public) values
  ('ledger_on', 'true', 'Accounting: post every money event to the ledger automatically', 'payments', false),
  ('ledger_card_fee_bps', '290', 'Accounting: card processing fee booked on each card payment, in hundredths of a percent', 'payments', false),
  ('ledger_card_fee_cents', '30', 'Accounting: fixed card processing fee booked on each card payment, in cents', 'payments', false),
  ('ledger_purchase_tax_bps', '1300', 'Accounting: GST/HST included in the price of plans, stores and promotions, in hundredths of a percent', 'payments', false),
  ('ledger_statement_on', 'true', 'Accounting: email Finance the monthly statement on the 1st', 'payments', false);

-- ------------------------------------------------------------------ chart of accounts
create table app.ledger_account (
  code     text primary key check (code ~ '^[0-9]{4}$'),
  name     text not null check (length(name) between 2 and 80),
  type     text not null check (type in ('asset', 'liability', 'equity', 'revenue', 'expense')),
  cra_line text check (cra_line ~ '^[0-9]{3}$'),
  note     text check (length(note) <= 300),
  active   boolean not null default true
);
insert into app.ledger_account (code, name, type, cra_line, note) values
  ('1000', 'Stripe balance', 'asset', null, 'Card payments in, payouts and card refunds out'),
  ('1010', 'Bank account', 'asset', null, 'Payments recorded by hand (e-transfer, cheque, bank, cash)'),
  ('1150', 'Platform fees owed by listers', 'asset', null, 'Fees on rentals paid in cash at pickup, taken from the next payout'),
  ('1200', 'Funds held in disputes', 'asset', null, 'Money the card network holds while a chargeback is open'),
  ('1300', 'GST/HST paid on purchases (ITCs)', 'asset', '106', 'Input tax credits, entered by hand from supplier bills'),
  ('2000', 'Lister payouts payable', 'liability', null, 'What Ajar owes listers, per lister'),
  ('2100', 'GST/HST payable', 'liability', '103', 'Tax collected on rentals, sales and platform services'),
  ('2200', 'Tips held for listers', 'liability', null, 'Tips paid by renters, owed to the lister in full'),
  ('2300', 'Renter wallet credit', 'liability', null, 'Credit renters hold and spend at checkout'),
  ('2400', 'Unallocated payments', 'liability', null, 'Money in that no rental, sale or purchase claims yet'),
  ('3000', 'Owner''s equity', 'equity', null, null),
  ('3100', 'Retained earnings', 'equity', null, 'Profit of closed years'),
  ('4000', 'Renter-side service fees', 'revenue', '101', 'Service fees renters and buyers pay'),
  ('4010', 'Lister-side commission', 'revenue', '101', 'Commission taken from listers on rentals and sales'),
  ('4020', 'Sponsored and promoted listings', 'revenue', '101', 'Featured listings and pay-per-click budgets'),
  ('4030', 'Lister plans and stores', 'revenue', '101', 'Monthly plans and store subscriptions'),
  ('4900', 'Refunded platform fees', 'revenue', '101', 'Fees given back on refunds (reduces revenue)'),
  ('5000', 'Card processing fees', 'expense', null, 'Booked on each card payment at the rate in Settings'),
  ('5010', 'Chargebacks lost', 'expense', null, null),
  ('5020', 'Promotions and goodwill credit', 'expense', null, 'Wallet credit given as gifts, reimbursements or adjustments'),
  ('5900', 'Rounding and currency differences', 'expense', null, null);

create table app.ledger_period (
  month        date primary key check (extract(day from month) = 1),
  closed_at    timestamptz,
  closed_by    uuid references app.staff (id) on delete set null,
  statement_at timestamptz
);
create index ledger_period_staff on app.ledger_period (closed_by);

create table app.journal (
  id          bigint generated always as identity primary key,
  source_key  text not null unique check (length(source_key) between 3 and 120),
  kind        text not null check (kind in ('payment', 'refund', 'payout', 'payout_reversal', 'fee', 'fee_settled', 'dispute', 'wallet', 'tip', 'manual', 'reversal')),
  posted_on   date not null,
  event_on    date not null,
  ref         text check (length(ref) <= 80),
  memo        text not null check (length(memo) between 2 and 300),
  created_by  uuid references app.staff (id) on delete set null,
  created_at  timestamptz not null default now()
);
create index journal_posted on app.journal (posted_on);
create index journal_staff on app.journal (created_by);
create index journal_ref on app.journal (ref);

create table app.journal_line (
  id           bigint generated always as identity primary key,
  journal_id   bigint not null references app.journal (id),
  account_code text not null references app.ledger_account (code),
  debit_cents  bigint not null default 0 check (debit_cents >= 0),
  credit_cents bigint not null default 0 check (credit_cents >= 0),
  party_id     uuid,  -- the lister (on 2000) or renter (on 2300); no foreign key: the books keep the line after an account goes
  check ((debit_cents > 0) <> (credit_cents > 0))
);
create index journal_line_journal on app.journal_line (journal_id);
create index journal_line_account on app.journal_line (account_code);
create index journal_line_party on app.journal_line (party_id) where party_id is not null;

-- every entry balances: checked at commit for each entry touched, so an entry is written in one go and never half
create function app.journal_balanced() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
declare v_id bigint; v_d bigint; v_c bigint; v_n integer;
begin
  if tg_table_name = 'journal' then v_id := new.id; else v_id := new.journal_id; end if;
  select coalesce(sum(debit_cents), 0), coalesce(sum(credit_cents), 0), count(*) into v_d, v_c, v_n from app.journal_line where journal_id = v_id;
  if v_n < 2 or v_d <> v_c then raise exception 'Journal entry % does not balance (debits %, credits %, % lines).', v_id, v_d, v_c, v_n using errcode = '23514'; end if;
  return null;
end $$;
create constraint trigger journal_balanced after insert on app.journal deferrable initially deferred for each row execute function app.journal_balanced();
create constraint trigger journal_line_balanced after insert on app.journal_line deferrable initially deferred for each row execute function app.journal_balanced();

-- the books are written once: a mistake is fixed by a reversing entry, never by changing or removing one
create function app.journal_frozen() returns trigger language plpgsql as $$
begin raise exception 'Journal entries cannot be changed or removed. Post a reversing entry instead.' using errcode = 'P0001'; end $$;
create trigger journal_frozen before update or delete on app.journal for each row execute function app.journal_frozen();
create trigger journal_line_frozen before update or delete on app.journal_line for each row execute function app.journal_frozen();

-- a closed month takes no entries: an automatic one lands on the first open day after it, a manual one is refused
create function app.journal_period() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
begin
  while exists (select 1 from app.ledger_period where month = date_trunc('month', new.posted_on)::date and closed_at is not null) loop
    if new.kind in ('manual', 'reversal') then raise exception '% is closed. Reopen it or date the entry in an open month.', to_char(new.posted_on, 'FMMonth YYYY') using errcode = 'P0001'; end if;
    new.posted_on := (date_trunc('month', new.posted_on) + interval '1 month')::date;
  end loop;
  return new;
end $$;
create trigger journal_period before insert on app.journal for each row execute function app.journal_period();

-- post one entry. p_lines: [{a, cents (+ debit, - credit), party}] in the base currency; lines on the same account and
-- party are added up, zero lines dropped. A key seen before posts nothing (null back), so every event posts once.
create function app.ledger_post(p_key text, p_kind text, p_on date, p_ref text, p_memo text, p_lines jsonb, p_staff uuid default null) returns bigint
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_id bigint;
begin
  if exists (select 1 from app.journal where source_key = p_key) then return null; end if;
  insert into app.journal (source_key, kind, posted_on, event_on, ref, memo, created_by) values (p_key, p_kind, p_on, p_on, left(p_ref, 80), left(p_memo, 300), p_staff) returning id into v_id;
  insert into app.journal_line (journal_id, account_code, debit_cents, credit_cents, party_id)
    select v_id, a, greatest(s, 0), greatest(-s, 0), party from (
      select x ->> 'a' a, nullif(x ->> 'party', '')::uuid party, sum((x ->> 'cents')::bigint) s from jsonb_array_elements(p_lines) x group by 1, 2) g where s <> 0;
  -- checked now, so a caller that catches the error keeps the rest of its work
  set constraints app.journal_balanced, app.journal_line_balanced immediate;
  set constraints app.journal_balanced, app.journal_line_balanced deferred;
  return v_id;
end $$;

-- spread an amount over weighted parts [{a, cents, party}] (sign kept), the odd cents on the largest part
create function app.ledger_alloc(p_amount bigint, p_parts jsonb, p_sign integer default 1) returns jsonb language plpgsql immutable as $$
declare v_w numeric; v_out jsonb := '[]'; v_done bigint := 0; v_big integer; x jsonb; i integer := 0; v_c bigint;
begin
  select sum(abs((e ->> 'cents')::bigint)) into v_w from jsonb_array_elements(p_parts) e;
  if coalesce(v_w, 0) = 0 or p_amount = 0 then return '[]'; end if;
  select o - 1 into v_big from jsonb_array_elements(p_parts) with ordinality t(e, o) order by abs((e ->> 'cents')::bigint) desc, o limit 1;
  for x in select e from jsonb_array_elements(p_parts) e loop
    v_c := floor(p_amount * abs((x ->> 'cents')::bigint) / v_w);
    v_out := v_out || jsonb_build_array(jsonb_build_object('a', x ->> 'a', 'party', x ->> 'party', 'cents', p_sign * v_c));
    v_done := v_done + v_c; i := i + 1;
  end loop;
  return jsonb_set(v_out, array[v_big::text, 'cents'], to_jsonb(p_sign * (((v_out -> v_big ->> 'cents')::bigint * p_sign) + p_amount - v_done)));
end $$;

-- what a rental's money is made of: renter fee and commission (Ajar's), tax, and the lister's share (the rest)
create function app.ledger_rental_parts(q app.rent_request) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_array(jsonb_build_object('a', '4000', 'cents', coalesce(q.renter_fee_cents, 0)), jsonb_build_object('a', '4010', 'cents', coalesce(q.commission_cents, 0)),
    jsonb_build_object('a', '2100', 'cents', coalesce(q.tax_cents, 0) + coalesce(q.handoff_tax_cents, 0)),
    jsonb_build_object('a', '2000', 'party', q.lister_id, 'cents', greatest(coalesce(q.total_cents, 0) - coalesce(q.renter_fee_cents, 0) - coalesce(q.commission_cents, 0) - coalesce(q.tax_cents, 0) - coalesce(q.handoff_tax_cents, 0), 0)
      + case when coalesce(q.total_cents, 0) = 0 then 1 else 0 end)) $$;

-- the parts a payment pays for, found from its reference (rental, sale, purchase or cart)
create function app.ledger_parts(p_ref text, p_kind text) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare q app.rent_request; s app.sale_order; u app.purchase; v_tax bigint; v_out jsonb := '[]'; r record;
begin
  if p_ref like 'AJ-%' then
    select * into q from app.rent_request where number = p_ref;
    if q.id is null then return null; end if;
    -- a deposit hold that was collected pays an approved claim: it goes to the lister
    if p_kind = 'hold' then return jsonb_build_array(jsonb_build_object('a', '2000', 'party', q.lister_id, 'cents', 1)); end if;
    return app.ledger_rental_parts(q);
  elsif p_ref like 'AJS-%' then
    select * into s from app.sale_order where number = p_ref;
    if s.id is null then return null; end if;
    return jsonb_build_array(jsonb_build_object('a', '4000', 'cents', s.fee_cents), jsonb_build_object('a', '4010', 'cents', s.commission_cents), jsonb_build_object('a', '2100', 'cents', s.tax_cents),
      jsonb_build_object('a', '2000', 'party', s.lister_id, 'cents', greatest(s.total_cents - s.fee_cents - s.commission_cents - s.tax_cents, 0) + case when s.total_cents = 0 then 1 else 0 end));
  elsif p_ref like 'AJP-%' then
    select * into u from app.purchase where number = p_ref;
    if u.id is null then return null; end if;
    v_tax := round(u.amount_cents * coalesce(app.setting_int('ledger_purchase_tax_bps'), 0)::numeric / (10000 + coalesce(app.setting_int('ledger_purchase_tax_bps'), 0)));
    return jsonb_build_array(jsonb_build_object('a', case when u.kind in ('store_plan', 'lister_plan') then '4030' else '4020' end, 'cents', u.amount_cents - v_tax), jsonb_build_object('a', '2100', 'cents', v_tax));
  elsif p_ref like 'AJC-%' then
    for r in select q2 from app.cart_line l join app.cart_checkout c on c.id = l.cart_id join app.rent_request q2 on q2.id = l.request_id where c.number = p_ref loop
      v_out := v_out || app.ledger_alloc(coalesce((r.q2).total_cents, 0), app.ledger_rental_parts(r.q2));
    end loop;
    return case when jsonb_array_length(v_out) = 0 then null else v_out end;
  end if;
  return null;
end $$;

create function app.ledger_base(p_cents bigint, p_currency text, p_day date) returns bigint language sql stable security definer set search_path = app, pg_temp as $$
  select case when upper(p_currency) = upper(app.base_currency()) then p_cents else app.to_base(p_cents, upper(p_currency), p_day) end $$;

-- ------------------------------------------------------------------ posting each kind of event
create function app.ledger_payment(x app.payment) returns bigint language plpgsql security definer set search_path = app, pg_temp as $$
declare v_day date := (coalesce(x.updated_at, x.created_at) at time zone 'America/Toronto')::date; v_amt bigint; v_parts jsonb; v_cash text := case when x.kind = 'manual' then '1010' else '1000' end; v_fee bigint := 0; v_lines jsonb;
begin
  v_amt := app.ledger_base(x.captured_cents, x.currency, v_day);
  v_parts := app.ledger_parts(x.reference, x.kind);
  if v_parts is null then v_parts := jsonb_build_array(jsonb_build_object('a', '2400', 'cents', 1)); end if;
  if v_cash = '1000' then v_fee := least(round(v_amt * coalesce(app.setting_int('ledger_card_fee_bps'), 0) / 10000.0) + coalesce(app.setting_int('ledger_card_fee_cents'), 0), v_amt); end if;
  v_lines := jsonb_build_array(jsonb_build_object('a', v_cash, 'cents', v_amt), jsonb_build_object('a', '5000', 'cents', v_fee), jsonb_build_object('a', '1000', 'cents', -v_fee)) || app.ledger_alloc(v_amt, v_parts, -1);
  return app.ledger_post('pay:' || x.id, 'payment', v_day, x.reference, case x.kind when 'hold' then 'Deposit hold collected for ' when 'manual' then 'Payment recorded by hand for ' else 'Card payment for ' end || x.reference, v_lines);
end $$;

-- a refund gives back, in proportion, what the payment paid for; Ajar's fees given back show as refunded fees
create function app.ledger_refund(x app.payment) returns bigint language plpgsql security definer set search_path = app, pg_temp as $$
declare v_day date := (coalesce(x.updated_at, x.created_at) at time zone 'America/Toronto')::date; v_amt bigint; v_parts jsonb; v_cash text;
begin
  select coalesce(jsonb_agg(jsonb_build_object('a', case when l.account_code like '40%' then '4900' else l.account_code end, 'party', l.party_id, 'cents', l.credit_cents)), '[]'), max(case when l.debit_cents > 0 and l.account_code in ('1000', '1010') then l.account_code end)
    into v_parts, v_cash from app.journal j join app.journal_line l on l.journal_id = j.id
   where j.source_key = 'pay:' || x.parent_id and l.credit_cents > 0 and not (l.account_code = '1000');
  if jsonb_array_length(v_parts) = 0 then return null; end if;  -- its payment is posted first
  v_amt := app.ledger_base(x.amount_cents, x.currency, v_day);
  return app.ledger_post('refund:' || x.id, 'refund', v_day, x.reference, 'Refund on ' || x.reference, app.ledger_alloc(v_amt, v_parts) || jsonb_build_array(jsonb_build_object('a', coalesce(v_cash, '1000'), 'cents', -v_amt)));
end $$;

create function app.ledger_wallet(w app.wallet_entry) returns bigint language plpgsql security definer set search_path = app, pg_temp as $$
declare v_day date := (w.created_at at time zone 'America/Toronto')::date; q app.rent_request; v_parts jsonb; v_amt bigint := abs(w.amount_cents); v_lines jsonb;
begin
  if w.rent_request_id is not null then select * into q from app.rent_request where id = w.rent_request_id; v_parts := app.ledger_rental_parts(q); end if;
  if w.kind = 'spent' and v_parts is not null then
    v_lines := jsonb_build_array(jsonb_build_object('a', '2300', 'party', w.account_id, 'cents', v_amt)) || app.ledger_alloc(v_amt, v_parts, -1);
  elsif w.kind in ('returned', 'refund') and v_parts is not null then
    v_lines := app.ledger_alloc(v_amt, (select jsonb_agg(jsonb_set(e, '{a}', to_jsonb(case when e ->> 'a' like '40%' then '4900' else e ->> 'a' end))) from jsonb_array_elements(v_parts) e))
      || jsonb_build_array(jsonb_build_object('a', '2300', 'party', w.account_id, 'cents', -v_amt));
  else
    v_lines := jsonb_build_array(jsonb_build_object('a', '5020', 'cents', w.amount_cents), jsonb_build_object('a', '2300', 'party', w.account_id, 'cents', -w.amount_cents));
  end if;
  return app.ledger_post('wallet:' || w.id, 'wallet', v_day, q.number, 'Wallet ' || w.kind || ': ' || w.note, v_lines);
end $$;

-- ------------------------------------------------------------------ the sweep: posts what is new, idempotently
create function app.api_ledger_sweep(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare r record; v_n integer := 0; v_err integer := 0; v_lim integer := greatest(least(coalesce((p ->> 'limit')::integer, 500), 5000), 1); v_notices jsonb := '[]'; v_key text;
  v_month date := (date_trunc('month', now() at time zone 'America/Toronto') - interval '1 month')::date; v_s jsonb;
begin
  if not app.setting_bool('ledger_on') then return jsonb_build_object('posted', 0, 'failed', 0, 'notices', v_notices); end if;
  for r in
    select 'pay:' || x.id k, 1 o, x.id::text i from app.payment x where x.kind in ('charge', 'manual', 'hold') and x.status = 'succeeded' and x.captured_cents > 0 and not exists (select 1 from app.journal j where j.source_key = 'pay:' || x.id)
    union all select 'refund:' || x.id, 2, x.id::text from app.payment x where x.kind = 'refund' and x.status = 'succeeded' and not exists (select 1 from app.journal j where j.source_key = 'refund:' || x.id)
    union all select 'wallet:' || w.id, 3, w.id::text from app.wallet_entry w where not exists (select 1 from app.journal j where j.source_key = 'wallet:' || w.id)
    union all select 'fee:' || f.id, 4, f.id::text from app.lister_fee_due f where not exists (select 1 from app.journal j where j.source_key = 'fee:' || f.id)
    union all select 'fee_settled:' || f.id, 5, f.id::text from app.lister_fee_due f where f.settled_at is not null and not exists (select 1 from app.journal j where j.source_key = 'fee_settled:' || f.id)
    union all select 'payout:' || o.id, 6, o.id::text from app.payout o where o.status in ('sent', 'reversed') and not exists (select 1 from app.journal j where j.source_key = 'payout:' || o.id)
    union all select 'payout_rev:' || o.id, 7, o.id::text from app.payout o where o.reversed_cents > 0 and not exists (select 1 from app.journal j where j.source_key = 'payout_rev:' || o.id)
    union all select 'dispute:' || d.dispute_id || ':open', 8, d.dispute_id from app.payment_dispute d where d.amount_cents > 0 and not exists (select 1 from app.journal j where j.source_key = 'dispute:' || d.dispute_id || ':open')
    union all select 'dispute:' || d.dispute_id || ':' || d.status, 9, d.dispute_id from app.payment_dispute d where d.status in ('won', 'lost') and d.amount_cents > 0 and not exists (select 1 from app.journal j where j.source_key = 'dispute:' || d.dispute_id || ':' || d.status)
    order by 2 limit v_lim
  loop
    begin
      v_key := r.k;
      case r.o
        when 1 then perform app.ledger_payment(x) from app.payment x where x.id = r.i::uuid;
        when 2 then perform app.ledger_refund(x) from app.payment x where x.id = r.i::uuid;
        when 3 then perform app.ledger_wallet(w) from app.wallet_entry w where w.id = r.i::uuid;
        when 4 then perform app.ledger_post(r.k, 'fee', (f.created_at at time zone 'America/Toronto')::date, q.number, 'Platform fees owed by the lister on cash rental ' || q.number,
            jsonb_build_array(jsonb_build_object('a', '1150', 'party', f.lister_id, 'cents', app.ledger_base(f.amount_cents, q.currency, (f.created_at at time zone 'America/Toronto')::date)))
            || app.ledger_alloc(app.ledger_base(f.amount_cents, q.currency, (f.created_at at time zone 'America/Toronto')::date), (select jsonb_agg(e) from jsonb_array_elements(app.ledger_rental_parts(q)) e where e ->> 'a' <> '2000'), -1))
          from app.lister_fee_due f join app.rent_request q on q.id = f.rent_request_id where f.id::text = r.i;
        when 5 then perform app.ledger_post(r.k, 'fee_settled', (f.settled_at at time zone 'America/Toronto')::date, q.number, 'Lister fees on ' || q.number || ' taken from a payout',
            jsonb_build_array(jsonb_build_object('a', '2000', 'party', f.lister_id, 'cents', app.ledger_base(f.amount_cents, q.currency, (f.settled_at at time zone 'America/Toronto')::date)),
              jsonb_build_object('a', '1150', 'party', f.lister_id, 'cents', -app.ledger_base(f.amount_cents, q.currency, (f.settled_at at time zone 'America/Toronto')::date))))
          from app.lister_fee_due f join app.rent_request q on q.id = f.rent_request_id where f.id::text = r.i;
        when 6 then perform app.ledger_post(r.k, 'payout', (coalesce(o.sent_at, o.updated_at) at time zone 'America/Toronto')::date, o.reference, 'Payout to the lister for ' || o.reference,
            jsonb_build_array(jsonb_build_object('a', '2000', 'party', o.party_id, 'cents', app.ledger_base(o.amount_cents, o.currency, (coalesce(o.sent_at, o.updated_at) at time zone 'America/Toronto')::date)),
              jsonb_build_object('a', '1000', 'cents', -app.ledger_base(o.amount_cents, o.currency, (coalesce(o.sent_at, o.updated_at) at time zone 'America/Toronto')::date))))
          from app.payout o where o.id = r.i::uuid;
        when 7 then perform app.ledger_post(r.k, 'payout_reversal', (o.updated_at at time zone 'America/Toronto')::date, o.reference, 'Payout for ' || o.reference || ' came back',
            jsonb_build_array(jsonb_build_object('a', '1000', 'cents', app.ledger_base(o.reversed_cents, o.currency, (o.updated_at at time zone 'America/Toronto')::date)),
              jsonb_build_object('a', '2000', 'party', o.party_id, 'cents', -app.ledger_base(o.reversed_cents, o.currency, (o.updated_at at time zone 'America/Toronto')::date))))
          from app.payout o where o.id = r.i::uuid;
        when 8 then perform app.ledger_post(r.k, 'dispute', (d.updated_at at time zone 'America/Toronto')::date, x.reference, 'Chargeback opened on ' || coalesce(x.reference, d.dispute_id),
            jsonb_build_array(jsonb_build_object('a', '1200', 'cents', app.ledger_base(d.amount_cents, coalesce(x.currency, 'cad'), (d.updated_at at time zone 'America/Toronto')::date)),
              jsonb_build_object('a', '1000', 'cents', -app.ledger_base(d.amount_cents, coalesce(x.currency, 'cad'), (d.updated_at at time zone 'America/Toronto')::date))))
          from app.payment_dispute d left join app.payment x on x.id = d.payment_id where d.dispute_id = r.i;
        else perform app.ledger_post(r.k, 'dispute', (d.updated_at at time zone 'America/Toronto')::date, x.reference, 'Chargeback ' || d.status || ' on ' || coalesce(x.reference, d.dispute_id),
            jsonb_build_array(jsonb_build_object('a', case when d.status = 'won' then '1000' else '5010' end, 'cents', app.ledger_base(d.amount_cents, coalesce(x.currency, 'cad'), (d.updated_at at time zone 'America/Toronto')::date)),
              jsonb_build_object('a', '1200', 'cents', -app.ledger_base(d.amount_cents, coalesce(x.currency, 'cad'), (d.updated_at at time zone 'America/Toronto')::date))))
          from app.payment_dispute d left join app.payment x on x.id = d.payment_id where d.dispute_id = r.i and exists (select 1 from app.journal j where j.source_key = 'dispute:' || d.dispute_id || ':open');
      end case;
      if exists (select 1 from app.journal where source_key = v_key) then v_n := v_n + 1; end if;
    exception when others then
      v_err := v_err + 1;
      insert into app.todo (title, priority, source, kind, role, url, subject, detail) values ('The ledger could not post ' || v_key || ': check it on the Accounting page', 2, 'system', 'ledger_failed', 'finance', '/staff/accounting', 'ledger:' || v_key, left(sqlerrm, 300))
        on conflict (subject) where done_at is null do nothing;
    end;
  end loop;
  -- the monthly statement for Finance, once, for last month (from the first month with entries)
  if app.setting_bool('ledger_statement_on') and exists (select 1 from app.journal where posted_on < v_month + interval '1 month')
     and not exists (select 1 from app.ledger_period where month = v_month and statement_at is not null) then
    insert into app.ledger_period (month, statement_at) values (v_month, now()) on conflict (month) do update set statement_at = now();
    v_s := app.ledger_report(jsonb_build_object('view', 'pl', 'from', v_month, 'to', (v_month + interval '1 month' - interval '1 day')::date));
    v_notices := v_notices || jsonb_build_array(jsonb_build_object('code', 'staff_ledger_statement', 'to', coalesce(nullif(app.staff_emails('finance'), '[]'::jsonb), app.staff_emails('admin')),
      'data', jsonb_build_object('month', to_char(v_month, 'FMMonth YYYY'), 'from', v_month, 'revenue_cents', v_s -> 'revenue_cents', 'expense_cents', v_s -> 'expense_cents', 'net_cents', v_s -> 'net_cents',
        'tax', app.ledger_report(jsonb_build_object('view', 'tax', 'from', v_month, 'to', (v_month + interval '1 month' - interval '1 day')::date)) -> 'lines',
        'owed_cents', (select coalesce(sum(credit_cents - debit_cents), 0) from app.journal_line where account_code = '2000'), 'currency', app.base_currency())));
  end if;
  return jsonb_build_object('posted', v_n, 'failed', v_err, 'notices', v_notices);
end $$;

-- ------------------------------------------------------------------ reports (one read for the page, the export and the statement)
create function app.ledger_report(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare v_view text := coalesce(nullif(p ->> 'view', ''), 'tb'); v_today date := (now() at time zone 'America/Toronto')::date;
  v_from date := coalesce(nullif(p ->> 'from', '')::date, date_trunc('month', v_today)::date); v_to date := coalesce(nullif(p ->> 'to', '')::date, v_today); v jsonb;
  v_103 bigint; v_104 bigint; v_101 bigint; v_106 bigint;
begin
  if v_to < v_from then raise exception 'The end date is before the start date.' using errcode = 'P0001'; end if;
  v := jsonb_build_object('view', v_view, 'from', v_from, 'to', v_to, 'currency', app.base_currency(),
    'periods', (select coalesce(jsonb_agg(jsonb_build_object('month', month, 'closed_at', closed_at, 'by', (select name from app.staff where id = closed_by)) order by month desc), '[]') from app.ledger_period where closed_at is not null));
  if v_view = 'tb' then
    return v || jsonb_build_object('rows', (select coalesce(jsonb_agg(jsonb_build_object('code', a.code, 'name', a.name, 'type', a.type, 'debit_cents', coalesce(t.d, 0), 'credit_cents', coalesce(t.c, 0)) order by a.code), '[]')
      from app.ledger_account a left join (select l.account_code, sum(l.debit_cents) d, sum(l.credit_cents) c from app.journal_line l join app.journal j on j.id = l.journal_id where j.posted_on <= v_to group by 1) t on t.account_code = a.code
      where coalesce(t.d, 0) + coalesce(t.c, 0) > 0 or a.active));
  elsif v_view = 'pl' then
    select v || jsonb_build_object('rows', coalesce(jsonb_agg(jsonb_build_object('code', code, 'name', name, 'type', type, 'cents', cents) order by code), '[]'),
        'revenue_cents', coalesce(sum(cents) filter (where type = 'revenue'), 0), 'expense_cents', coalesce(sum(cents) filter (where type = 'expense'), 0),
        'net_cents', coalesce(sum(cents) filter (where type = 'revenue'), 0) - coalesce(sum(cents) filter (where type = 'expense'), 0)) into v
      from (select a.code, a.name, a.type, coalesce(sum(case when a.type = 'revenue' then l.credit_cents - l.debit_cents else l.debit_cents - l.credit_cents end), 0)::bigint cents
        from app.ledger_account a left join app.journal_line l on l.account_code = a.code and exists (select 1 from app.journal j where j.id = l.journal_id and j.posted_on between v_from and v_to)
        where a.type in ('revenue', 'expense') group by a.code, a.name, a.type) s;
    return v;
  elsif v_view = 'bs' then
    return v || (select jsonb_build_object('rows', coalesce(jsonb_agg(jsonb_build_object('code', code, 'name', name, 'type', type, 'cents', cents) order by code) filter (where type in ('asset', 'liability', 'equity')), '[]'),
        'assets_cents', coalesce(sum(cents) filter (where type = 'asset'), 0), 'liabilities_cents', coalesce(sum(cents) filter (where type = 'liability'), 0),
        'earnings_cents', coalesce(sum(cents) filter (where type = 'revenue'), 0) - coalesce(sum(cents) filter (where type = 'expense'), 0),
        'equity_cents', coalesce(sum(cents) filter (where type = 'equity'), 0) + coalesce(sum(cents) filter (where type = 'revenue'), 0) - coalesce(sum(cents) filter (where type = 'expense'), 0))
      from (select a.code, a.name, a.type, coalesce(sum(case when a.type in ('asset', 'expense') then l.debit_cents - l.credit_cents else l.credit_cents - l.debit_cents end), 0)::bigint cents
        from app.ledger_account a left join app.journal_line l on l.account_code = a.code and exists (select 1 from app.journal j where j.id = l.journal_id and j.posted_on <= v_to) group by a.code, a.name, a.type) s);
  elsif v_view = 'gl' then
    return v || jsonb_build_object('account', nullif(p ->> 'account', ''), 'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', j.id, 'posted_on', j.posted_on, 'kind', j.kind, 'ref', j.ref, 'memo', j.memo, 'code', l.account_code,
        'name', a.name, 'debit_cents', l.debit_cents, 'credit_cents', l.credit_cents, 'party', (select name from app.account where id = l.party_id)) order by j.posted_on, j.id, l.id), '[]')
      from (select * from app.journal j where j.posted_on between v_from and v_to order by j.posted_on desc, j.id desc limit 2000) j join app.journal_line l on l.journal_id = j.id join app.ledger_account a on a.code = l.account_code
      where coalesce(p ->> 'account', '') = '' or l.account_code = p ->> 'account'));
  elsif v_view = 'tax' then
    -- the GST/HST return (GST34) for the period: 101 revenue, 103 tax collected, 104 adjustments (tax refunded), 106 ITCs, 109 net tax
    select coalesce(sum(l.credit_cents - l.debit_cents), 0) into v_101 from app.journal_line l join app.journal j on j.id = l.journal_id join app.ledger_account a on a.code = l.account_code where a.cra_line = '101' and j.posted_on between v_from and v_to;
    select coalesce(sum(l.credit_cents), 0), -coalesce(sum(l.debit_cents), 0) into v_103, v_104 from app.journal_line l join app.journal j on j.id = l.journal_id where l.account_code = '2100' and j.kind not in ('manual', 'reversal') and j.posted_on between v_from and v_to;
    select coalesce(sum(l.debit_cents - l.credit_cents), 0) into v_106 from app.journal_line l join app.journal j on j.id = l.journal_id where l.account_code = '1300' and j.posted_on between v_from and v_to;
    return v || jsonb_build_object('lines', jsonb_build_array(
      jsonb_build_object('line', '101', 'label', 'Sales and other revenue', 'cents', v_101), jsonb_build_object('line', '103', 'label', 'GST/HST collected or collectible', 'cents', v_103),
      jsonb_build_object('line', '104', 'label', 'Adjustments (tax given back on refunds)', 'cents', v_104), jsonb_build_object('line', '105', 'label', 'Total GST/HST and adjustments', 'cents', v_103 + v_104),
      jsonb_build_object('line', '106', 'label', 'Input tax credits (ITCs)', 'cents', v_106), jsonb_build_object('line', '108', 'label', 'Total ITCs and adjustments', 'cents', v_106),
      jsonb_build_object('line', '109', 'label', 'Net tax', 'cents', v_103 + v_104 - v_106)));
  elsif v_view = 'payouts' then
    return v || jsonb_build_object('rows', (select coalesce(jsonb_agg(jsonb_build_object('party_id', party_id, 'name', coalesce(a.name, 'Closed account'), 'email', a.email, 'cents', owed) order by owed desc), '[]')
      from (select party_id, sum(credit_cents - debit_cents) owed from app.journal_line where account_code = '2000' and party_id is not null group by 1 having sum(credit_cents - debit_cents) <> 0) o left join app.account a on a.id = o.party_id),
      'total_cents', (select coalesce(sum(credit_cents - debit_cents), 0) from app.journal_line where account_code = '2000'));
  elsif v_view = 'journal' then
    return v || jsonb_build_object('accounts', (select jsonb_agg(jsonb_build_object('code', code, 'name', name) order by code) from app.ledger_account where active),
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', j.id, 'posted_on', j.posted_on, 'kind', j.kind, 'ref', j.ref, 'memo', j.memo, 'by', (select name from app.staff where id = j.created_by),
        'reversed', exists (select 1 from app.journal r where r.source_key = 'reverse:' || j.id),
        'lines', (select jsonb_agg(jsonb_build_object('code', l.account_code, 'debit_cents', l.debit_cents, 'credit_cents', l.credit_cents) order by l.id) from app.journal_line l where l.journal_id = j.id)) order by j.id desc), '[]')
      from (select * from app.journal where kind in ('manual', 'reversal') and posted_on between v_from and v_to order by id desc limit 300) j),
      'problems', (select count(*) from app.todo where kind = 'ledger_failed' and done_at is null));
  end if;
  raise exception 'Choose a report.' using errcode = 'P0001';
end $$;

create function app.d_accounting(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
begin
  perform app.need_role('admin', 'finance');
  return app.ledger_report(p);
exception when invalid_datetime_format or datetime_field_overflow then raise exception 'Enter dates as YYYY-MM-DD.' using errcode = 'P0001';
end $$;

-- a manual entry (up to 8 lines: account_N, debit_N, credit_N) or the reversal of one; both audited
create function app.d_ledger_entry(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_lines jsonb := '[]'; i integer; v_a text; v_d bigint; v_c bigint; v_sd bigint := 0; v_sc bigint := 0; v_id bigint; j app.journal;
  v_on date := coalesce(nullif(p ->> 'posted_on', '')::date, (now() at time zone 'America/Toronto')::date); v_memo text := btrim(left(coalesce(p ->> 'memo', ''), 300));
begin
  perform app.need_role('admin', 'finance');
  if p ->> 'action' = 'reverse' then
    select * into j from app.journal where id = (p ->> 'id')::bigint and kind = 'manual';
    if j.id is null then raise exception 'Only a manual entry can be reversed here.' using errcode = 'P0001'; end if;
    v_id := app.ledger_post('reverse:' || j.id, 'reversal', v_on, j.ref, 'Reverses entry ' || j.id || ': ' || j.memo,
      (select jsonb_agg(jsonb_build_object('a', l.account_code, 'party', l.party_id, 'cents', l.credit_cents - l.debit_cents)) from app.journal_line l where l.journal_id = j.id), app.me());
    if v_id is null then raise exception 'This entry was already reversed.' using errcode = 'P0001'; end if;
  else
    if length(v_memo) < 2 then raise exception 'Say what the entry is for.' using errcode = 'P0001'; end if;
    for i in 1..8 loop
      v_a := nullif(btrim(p ->> ('account_' || i)), '');
      v_d := coalesce(round(nullif(btrim(p ->> ('debit_' || i)), '')::numeric * 100), 0); v_c := coalesce(round(nullif(btrim(p ->> ('credit_' || i)), '')::numeric * 100), 0);
      continue when v_a is null and v_d = 0 and v_c = 0;
      if v_a is null or not exists (select 1 from app.ledger_account where code = v_a and active) then raise exception 'Line %: choose an account.', i using errcode = 'P0001'; end if;
      if v_d < 0 or v_c < 0 or (v_d > 0) = (v_c > 0) then raise exception 'Line %: enter a debit or a credit, not both.', i using errcode = 'P0001'; end if;
      v_lines := v_lines || jsonb_build_array(jsonb_build_object('a', v_a, 'cents', v_d - v_c)); v_sd := v_sd + v_d; v_sc := v_sc + v_c;
    end loop;
    if jsonb_array_length(v_lines) < 2 then raise exception 'An entry needs at least two lines.' using errcode = 'P0001'; end if;
    if v_sd <> v_sc then raise exception 'Debits ($%) and credits ($%) must be equal.', trim(to_char(v_sd / 100.0, 'FM99999990.00')), trim(to_char(v_sc / 100.0, 'FM99999990.00')) using errcode = 'P0001'; end if;
    v_id := app.ledger_post('manual:' || gen_random_uuid(), 'manual', v_on, nullif(btrim(left(p ->> 'ref', 80)), ''), v_memo, v_lines, app.me());
  end if;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'ledger.' || coalesce(p ->> 'action', 'entry'), v_id::text, jsonb_build_object('memo', coalesce(nullif(v_memo, ''), j.memo), 'on', v_on, 'lines', v_lines));
  return jsonb_build_object('ok', true, 'id', v_id);
exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then raise exception 'Enter amounts like 12.50 and dates as YYYY-MM-DD.' using errcode = 'P0001';
end $$;

-- close a month (Finance or Admin, a month that has ended) or reopen it (Admin only)
create function app.d_ledger_period(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_m date := date_trunc('month', nullif(p ->> 'month', '')::date)::date;
begin
  perform app.need_role('admin', 'finance');
  if v_m is null then raise exception 'Choose a month.' using errcode = 'P0001'; end if;
  if p ->> 'action' = 'reopen' then
    perform app.need_role('admin');
    update app.ledger_period set closed_at = null, closed_by = null where month = v_m and closed_at is not null;
    if not found then raise exception 'That month is open.' using errcode = 'P0001'; end if;
  else
    if v_m >= date_trunc('month', now() at time zone 'America/Toronto')::date then raise exception 'Only a month that has ended can be closed.' using errcode = 'P0001'; end if;
    if exists (select 1 from app.todo where kind = 'ledger_failed' and done_at is null) then raise exception 'Some money events could not be posted yet. Fix them first (see the to do list).' using errcode = 'P0001'; end if;
    insert into app.ledger_period (month, closed_at, closed_by) values (v_m, now(), app.me()) on conflict (month) do update set closed_at = now(), closed_by = app.me() where app.ledger_period.closed_at is null;
  end if;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'ledger.' || coalesce(p ->> 'action', 'close'), v_m::text, '{}'::jsonb);
  return jsonb_build_object('ok', true);
exception when invalid_datetime_format or datetime_field_overflow then raise exception 'Choose a month.' using errcode = 'P0001';
end $$;

insert into app.api_allow (name) values ('ledger_sweep');
insert into app.door_allow (call, name) values ('staff_read', 'accounting'), ('staff_do', 'ledger_entry'), ('staff_do', 'ledger_period');
insert into app.door_area (name, area) values ('accounting', 'payments'), ('ledger_entry', 'payments'), ('ledger_period', 'payments');
select app.posture(array['ledger_account', 'ledger_period', 'journal', 'journal_line']);
update app.schema_marker set version = 58, applied_at = now();
