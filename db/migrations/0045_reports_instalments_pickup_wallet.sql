-- Marketplace parity, part 4: marketplace reports with a spreadsheet export (YP-30), monthly payments for long rentals
-- (YP-31), pay at pickup (YP-32) and the renter wallet (YP-33). New builds of YORENT_PARITY; written here (no source row
-- covers them), see docs/changes.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

insert into app.setting (key, value, label, grp, is_public) values
  ('wallet_on', 'true', 'Wallet: renters keep credit and it is spent at checkout before the card', 'payments', true),
  ('wallet_min_card_cents', '100', 'Wallet: the least the card pays when credit is used, in cents (so the card is saved for the deposit hold)', 'payments', false),
  ('wallet_credit_limit_cents', '20000', 'Wallet: the largest credit Finance gives alone, in cents (more needs an Admin)', 'payments', false),
  ('instalments_on', 'true', 'Monthly payments: offered on long rentals', 'payments', true),
  ('instalments_min_days', '31', 'Monthly payments: the shortest rental, in days, that can be paid monthly', 'payments', true),
  ('instalment_retry_hours', '24', 'Monthly payments: hours between tries of a declined payment', 'payments', false),
  ('instalment_max_tries', '3', 'Monthly payments: tries before Finance takes over', 'payments', false),
  ('instalment_remind_days', '3', 'Monthly payments: days before a payment that the renter is reminded', 'payments', false),
  ('pay_at_pickup_on', 'true', 'Pay at pickup: listers may let renters pay cash at pickup', 'payments', true),
  ('report_idle_days', '60', 'Reports: days without a rental before a live listing counts as not performing', 'reports', false);

-- ------------------------------------------------------------------ YP-33 the renter wallet
alter table app.account add column refund_to text not null default 'card' check (refund_to in ('card', 'wallet'));
create table app.wallet_entry (
  id              uuid primary key default gen_random_uuid(),
  account_id      uuid not null references app.account (id) on delete cascade,
  amount_cents    integer not null check (amount_cents <> 0 and abs(amount_cents) <= 10000000),
  kind            text not null check (kind in ('refund', 'gift', 'reimbursement', 'spent', 'returned', 'adjust')),
  note            text not null check (length(note) between 3 and 300),
  rent_request_id uuid references app.rent_request (id) on delete set null,
  refund_ask_id   uuid references app.refund_ask (id) on delete set null,
  staff_id        uuid references app.staff (id) on delete set null,
  noticed_at      timestamptz,
  created_at      timestamptz not null default now()
);
create index wallet_entry_account on app.wallet_entry (account_id, created_at desc);
create index wallet_entry_request on app.wallet_entry (rent_request_id);
create index wallet_entry_refund on app.wallet_entry (refund_ask_id);
create index wallet_entry_staff on app.wallet_entry (staff_id);
create index wallet_entry_unnoticed on app.wallet_entry (created_at) where noticed_at is null;

create function app.wallet_balance(p_account uuid) returns bigint language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(sum(amount_cents), 0)::bigint from app.wallet_entry where account_id = p_account $$;
create function app.wallet_add(p_account uuid, p_cents bigint, p_kind text, p_note text, p_request uuid default null, p_refund uuid default null, p_staff uuid default null, p_noticed boolean default false) returns uuid
language sql security definer set search_path = app, pg_temp as $$
  insert into app.wallet_entry (account_id, amount_cents, kind, note, rent_request_id, refund_ask_id, staff_id, noticed_at)
  values (p_account, p_cents, p_kind, left(p_note, 300), p_request, p_refund, p_staff, case when p_noticed or p_cents < 0 then now() end) returning id $$;
create function app.wallet_entry_json(e app.wallet_entry) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('id', e.id, 'amount_cents', e.amount_cents, 'kind', e.kind, 'note', e.note, 'at', e.created_at, 'request_id', e.rent_request_id,
    'number', (select number from app.rent_request where id = e.rent_request_id)) $$;

create function app.api_wallet(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('on', app.setting_bool('wallet_on'), 'balance_cents', app.wallet_balance(a.id), 'refund_to', a.refund_to,
    'entries', (select coalesce(jsonb_agg(app.wallet_entry_json(e) order by e.created_at desc), '[]'::jsonb) from (select * from app.wallet_entry where account_id = a.id order by created_at desc limit 100) e))
  from app.account a where a.id = app.uuid_of(p, 'account_id') $$;
create function app.api_wallet_pref(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if p ->> 'refund_to' not in ('card', 'wallet') then raise exception 'Choose card or wallet.' using errcode = 'P0001'; end if;
  update app.account set refund_to = p ->> 'refund_to', updated_at = now() where id = app.uuid_of(p, 'account_id');
  if not found then raise exception 'Sign in to continue.' using errcode = 'P0001'; end if;
  return jsonb_build_object('ok', true);
end $$;
-- staff: balances and the newest movements; Finance and Admin give credit (gifts and reimbursements)
create function app.d_wallet(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object(
    'total_cents', (select coalesce(sum(amount_cents), 0) from app.wallet_entry),
    'accounts', (select coalesce(jsonb_agg(x order by (x ->> 'balance_cents')::bigint desc), '[]'::jsonb) from (
       select jsonb_build_object('id', a.id, 'name', a.name, 'email', a.email, 'balance_cents', sum(e.amount_cents)) x from app.wallet_entry e join app.account a on a.id = e.account_id group by a.id having sum(e.amount_cents) <> 0 order by sum(e.amount_cents) desc limit 100) t),
    'entries', (select coalesce(jsonb_agg(app.wallet_entry_json(e) || jsonb_build_object('name', (select name from app.account where id = e.account_id), 'by', (select name from app.staff where id = e.staff_id)) order by e.created_at desc), '[]'::jsonb)
       from (select * from app.wallet_entry order by created_at desc limit 100) e)) $$;
create function app.d_wallet_credit(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare a app.account; v_cents bigint; v_kind text := coalesce(nullif(p ->> 'kind', ''), 'gift'); v_note text := btrim(coalesce(p ->> 'note', '')); v_staff app.staff;
begin
  perform app.need_role('admin', 'finance');
  select * into v_staff from app.staff where id = app.me();
  select * into a from app.account where lower(email) = lower(btrim(coalesce(p ->> 'email', ''))) and deleted_at is null;
  if a.id is null then raise exception 'No member has that email address.' using errcode = 'P0001'; end if;
  begin v_cents := round(nullif(p ->> 'amount', '')::numeric * 100)::bigint; exception when others then raise exception 'Write the amount as a number, like 25.' using errcode = 'P0001'; end;
  if v_kind not in ('gift', 'reimbursement', 'adjust') then raise exception 'Choose gift, reimbursement or correction.' using errcode = 'P0001'; end if;
  if coalesce(v_cents, 0) = 0 or (v_kind <> 'adjust' and v_cents < 0) then raise exception 'Write an amount above zero (a correction may take credit away).' using errcode = 'P0001'; end if;
  if length(v_note) < 10 then raise exception 'Write the reason the member will read (at least 10 characters).' using errcode = 'P0001'; end if;
  if app.wallet_balance(a.id) + v_cents < 0 then raise exception 'That would leave the wallet below zero. The balance is $%.', to_char(app.wallet_balance(a.id) / 100.0, 'FM999990.00') using errcode = 'P0001'; end if;
  if abs(v_cents) > coalesce(app.setting_int('wallet_credit_limit_cents'), 20000) and v_staff.role <> 'admin' then
    raise exception 'Credit above $% is given by an Admin.', to_char(coalesce(app.setting_int('wallet_credit_limit_cents'), 20000) / 100.0, 'FM999990') using errcode = '42501';
  end if;
  perform app.wallet_add(a.id, v_cents, v_kind, v_note, null, null, v_staff.id, true);
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'wallet.' || v_kind, a.id::text, jsonb_build_object('amount_cents', v_cents));
  return jsonb_build_object('ok', true, 'balance_cents', app.wallet_balance(a.id), 'notices', jsonb_build_array(jsonb_build_object('code', 'renter_wallet_credit', 'to', jsonb_build_array(a.email),
    'data', jsonb_build_object('first', app.first_name(a.name), 'amount_cents', v_cents, 'kind', v_kind, 'note', v_note, 'balance_cents', app.wallet_balance(a.id)))));
end $$;

-- a refund for a member who chose the wallet becomes credit at once (no trip to the card), and counts as refunded
create function app.refund_to_wallet() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
declare v_party uuid;
begin
  if new.status = 'approved' and (tg_op = 'INSERT' or old.status is distinct from 'approved') and app.setting_bool('wallet_on') then
    select y.party_id into v_party from app.payment y where y.id = new.payment_id;
    if v_party is not null and (select refund_to from app.account where id = v_party) = 'wallet' then
      perform app.wallet_add(v_party, new.amount_cents, 'refund', 'Refund for rental ' || coalesce((select number from app.rent_request where id = new.request_id), ''), new.request_id, new.id);
      update app.payment set refunded_cents = refunded_cents + new.amount_cents, note = left(coalesce(note || ' ', '') || 'Refund of ' || new.amount_cents || ' cents went to the wallet.', 500), updated_at = now() where id = new.payment_id;
      update app.refund_ask set status = 'done', refund_id = 'wallet:' || new.id, noticed_at = now() where id = new.id;
    end if;
  end if;
  return null;
end $$;
create trigger refund_ask_wallet after insert or update of status on app.refund_ask for each row execute function app.refund_to_wallet();

-- ------------------------------------------------------------------ YP-31 monthly payments, YP-32 pay at pickup
alter table app.listing add column pay_at_pickup boolean not null default false;
alter table app.payment_request add column plan text not null default 'full' check (plan in ('full', 'monthly', 'pickup')),
  add column wallet_cents bigint not null default 0 check (wallet_cents >= 0);
alter table app.rent_request add column payment_plan text not null default 'full' check (payment_plan in ('full', 'monthly', 'pickup')),
  add column wallet_cents bigint not null default 0 check (wallet_cents >= 0), add column cash_received_at timestamptz,
  drop constraint rent_request_payment_mode_check, add constraint rent_request_payment_mode_check check (payment_mode in ('payment_by_link', 'card', 'manual', 'pickup'));
create table app.instalment (
  id              uuid primary key default gen_random_uuid(),
  rent_request_id uuid not null references app.rent_request (id) on delete cascade,
  seq             integer not null check (seq >= 1),
  due_on          date not null,
  amount_cents    bigint not null check (amount_cents > 0),
  status          text not null default 'due' check (status in ('due', 'paid', 'failed', 'cancelled')),
  payment_id      uuid references app.payment (id) on delete set null,
  tries           integer not null default 0,
  tried_at        timestamptz,
  error           text,
  reminded_at     timestamptz,
  created_at      timestamptz not null default now(),
  unique (rent_request_id, seq)
);
create index instalment_due on app.instalment (due_on) where status in ('due', 'failed');
create index instalment_payment on app.instalment (payment_id);
select pg_temp.patch_fn('app.listing_mine_json(app.listing)'::regprocedure, $o$'open_hours', l.open_hours, 'terms', l.terms,$o$, $n$'open_hours', l.open_hours, 'terms', l.terms, 'pay_at_pickup', l.pay_at_pickup,$n$);
-- cash rentals: what the lister owes Ajar (the renter's fee, tax and the commission), taken from the next withdrawal
create table app.lister_fee_due (
  id              uuid primary key default gen_random_uuid(),
  lister_id       uuid not null references app.account (id) on delete cascade,
  rent_request_id uuid not null unique references app.rent_request (id) on delete cascade,
  amount_cents    bigint not null check (amount_cents > 0),
  payout_id       uuid references app.payout (id) on delete set null,
  settled_at      timestamptz,
  created_at      timestamptz not null default now()
);
create index lister_fee_due_lister on app.lister_fee_due (lister_id) where settled_at is null;
create index lister_fee_due_payout on app.lister_fee_due (payout_id);

-- the first monthly payment: the amount split evenly over the months, the odd cents on the first
create function app.instalment_first(p_cents bigint, p_days integer) returns bigint language sql immutable as $$
  select p_cents - (p_cents / ceil(p_days / 30.0)::integer) * (ceil(p_days / 30.0)::integer - 1) $$;

select pg_temp.patch_fn('app.api_pay_begin(jsonb)'::regprocedure, $o$declare v app.rent_request; r app.account; l app.listing; v_id uuid;$o$,
  $n$declare v app.rent_request; r app.account; l app.listing; v_id uuid; v_plan text := coalesce(nullif(p ->> 'plan', ''), 'full'); v_wallet bigint := 0; v_amount bigint;$n$);
select pg_temp.patch_fn('app.api_pay_begin(jsonb)'::regprocedure, $o$  insert into app.payment_request (token_sha256, reference, party_id, kind, amount_cents, reason, expires_at)
    values (p ->> 'token_sha256', v.number, v.renter_id, 'charge', v.total_cents, left(l.title, 300), now() + interval '2 hours') returning id into v_id;
  return jsonb_build_object('payreq_id', v_id, 'reference', v.number, 'amount_cents', v.total_cents,$o$, $n$  -- how to pay (YP-31, YP-32): in full, monthly on a long rental, or cash at pickup (the card is saved for the deposit)
  if v_plan not in ('full', 'monthly', 'pickup') then raise exception 'Choose how to pay.' using errcode = 'P0001'; end if;
  if v_plan = 'monthly' and not (app.setting_bool('instalments_on') and v.hours is null and v.days >= coalesce(app.setting_int('instalments_min_days'), 31)) then
    raise exception 'Monthly payments are for rentals of % days or more.', coalesce(app.setting_int('instalments_min_days'), 31) using errcode = 'P0001';
  end if;
  if v_plan = 'pickup' and not (app.setting_bool('pay_at_pickup_on') and l.pay_at_pickup) then raise exception 'This lister takes payment online only.' using errcode = 'P0001'; end if;
  -- wallet credit (YP-33) is spent before the card; the card still pays a little so it is saved for the deposit hold
  if v_plan <> 'pickup' and app.setting_bool('wallet_on') and coalesce(p ->> 'use_wallet', 'true') <> 'false' then
    v_wallet := greatest(least(app.wallet_balance(v.renter_id), v.total_cents - coalesce(app.setting_int('wallet_min_card_cents'), 100)), 0);
  end if;
  v_amount := case v_plan when 'pickup' then 0 when 'monthly' then app.instalment_first(v.total_cents - v_wallet, v.days) else v.total_cents - v_wallet end;
  insert into app.payment_request (token_sha256, reference, party_id, kind, amount_cents, reason, expires_at, plan, wallet_cents)
    values (p ->> 'token_sha256', v.number, v.renter_id, case when v_plan = 'pickup' then 'setup' else 'charge' end, v_amount, left(l.title, 300), now() + interval '2 hours', v_plan, v_wallet) returning id into v_id;
  return jsonb_build_object('payreq_id', v_id, 'reference', v.number, 'amount_cents', v_amount, 'kind', case when v_plan = 'pickup' then 'setup' else 'charge' end, 'plan', v_plan, 'wallet_cents', v_wallet,$n$);

select pg_temp.patch_fn('app.api_pay_view(jsonb)'::regprocedure, $o$'renter_id', q.renter_id)$o$,
  $n$'renter_id', q.renter_id, 'plan', f.plan, 'wallet_cents', f.wallet_cents, 'today_cents', f.amount_cents,
    'months', case when f.plan = 'monthly' then ceil(q.days / 30.0)::integer end, 'month_cents', case when f.plan = 'monthly' and q.days > 30 then (q.total_cents - f.wallet_cents) / ceil(q.days / 30.0)::integer end)$n$);

-- after the payment link is paid (and after the rental is booked by rental_paid): the wallet is spent, the monthly
-- schedule is written, or a cash-at-pickup rental is booked once the card is saved
create function app.rental_plan_paid() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
declare v app.rent_request; v_n integer; v_each bigint;
begin
  if new.status = 'paid' and old.status is distinct from 'paid' then
    if new.kind = 'setup' and new.plan = 'pickup' then
      update app.rent_request set status = 'confirmed', payment_mode = 'pickup', payment_plan = 'pickup' where number = new.reference and status = 'accepted' returning * into v;
      if v.id is not null then
        update app.todo set done_at = now() where subject = 'request:' || v.id and done_at is null;
        perform app.act('request', 'Rental ' || v.number || ' is booked, paid in cash at pickup', '/staff/requests/' || v.id, 'paid', 'rent_request', v.id::text);
        perform app.live_bump(array['requests']);
      end if;
    elsif new.kind = 'charge' then
      select * into v from app.rent_request where number = new.reference and payment_id = new.payment_id;
      if v.id is not null then
        update app.rent_request set payment_plan = new.plan, wallet_cents = new.wallet_cents where id = v.id;
        if new.wallet_cents > 0 then perform app.wallet_add(v.renter_id, -new.wallet_cents, 'spent', 'Spent on rental ' || v.number, v.id); end if;
        if new.plan = 'monthly' then
          v_n := ceil(v.days / 30.0)::integer; v_each := (v.total_cents - new.wallet_cents) / v_n;
          insert into app.instalment (rent_request_id, seq, due_on, amount_cents, status, payment_id, tries, tried_at) values (v.id, 1, (now() at time zone 'America/Toronto')::date, new.amount_cents, 'paid', new.payment_id, 1, now());
          insert into app.instalment (rent_request_id, seq, due_on, amount_cents) select v.id, k, v.start_date + (k - 1) * 30, v_each from generate_series(2, v_n) k;
        end if;
      end if;
    end if;
  end if;
  return new;
end $$;
create trigger payment_request_plan after update of status on app.payment_request for each row execute function app.rental_plan_paid();

-- a cancelled rental: the payments still to come are dropped, and wallet credit spent on it comes back when it is
-- cancelled before pickup
create function app.rental_money_cancelled() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    update app.instalment set status = 'cancelled' where rent_request_id = new.id and status in ('due', 'failed');
    if new.wallet_cents > 0 and new.picked_up_at is null and not exists (select 1 from app.wallet_entry where rent_request_id = new.id and kind = 'returned') then
      perform app.wallet_add(new.renter_id, new.wallet_cents, 'returned', 'Credit back from cancelled rental ' || new.number, new.id);
    end if;
  end if;
  return null;
end $$;
create trigger rent_request_money after update of status on app.rent_request for each row execute function app.rental_money_cancelled();

-- what the rental page shows about paying: the ways open to the renter, the wallet, the monthly schedule and cash
create function app.api_rental_money(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('role', case when q.renter_id = app.uuid_of(p, 'account_id') then 'renter' else 'lister' end, 'status', q.status, 'plan', q.payment_plan, 'mode', q.payment_mode,
    'wallet_cents', q.wallet_cents, 'cash_received_at', q.cash_received_at, 'total_cents', q.total_cents, 'currency', q.currency, 'deposit_cents', q.deposit_cents,
    'fee_cents', case when q.lister_id = app.uuid_of(p, 'account_id') and q.payment_plan = 'pickup' then coalesce(q.renter_fee_cents, 0) + coalesce(q.tax_cents, 0) + coalesce(q.commission_cents, 0) end,
    'wallet_balance_cents', case when q.renter_id = app.uuid_of(p, 'account_id') and app.setting_bool('wallet_on') then app.wallet_balance(q.renter_id) else 0 end,
    'wallet_min_card_cents', coalesce(app.setting_int('wallet_min_card_cents'), 100),
    'monthly', app.setting_bool('instalments_on') and q.hours is null and q.days >= coalesce(app.setting_int('instalments_min_days'), 31),
    'months', ceil(q.days / 30.0)::integer,
    'pickup', app.setting_bool('pay_at_pickup_on') and l.pay_at_pickup,
    'instalments', (select coalesce(jsonb_agg(jsonb_build_object('seq', i.seq, 'due_on', i.due_on, 'amount_cents', i.amount_cents, 'status', i.status) order by i.seq), '[]'::jsonb) from app.instalment i where i.rent_request_id = q.id))
  from app.rent_request q join app.listing l on l.id = q.listing_id
  where q.id = app.uuid_of(p, 'id') and app.uuid_of(p, 'account_id') in (q.renter_id, q.lister_id) $$;

create function app.api_listing_pay_options(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if coalesce((p ->> 'pay_at_pickup')::boolean, false) and not app.setting_bool('pay_at_pickup_on') then raise exception 'Pay at pickup is switched off on Ajar for now.' using errcode = 'P0001'; end if;
  update app.listing set pay_at_pickup = coalesce((p ->> 'pay_at_pickup')::boolean, false), updated_at = now() where id = app.uuid_of(p, 'id') and account_id = app.uuid_of(p, 'account_id');
  if not found then raise exception 'That listing was not found.' using errcode = 'P0001'; end if;
  return jsonb_build_object('ok', true);
end $$;

-- the lister confirms the cash: the renter gets a receipt, and Ajar's share is owed from the lister's next withdrawal
create function app.api_cash_received(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v app.rent_request; a app.account; o app.account; l app.listing; v_fee bigint;
begin
  select * into v from app.rent_request where id = app.uuid_of(p, 'id') and lister_id = app.uuid_of(p, 'account_id') for update;
  if v.id is null then raise exception 'That rental was not found.' using errcode = 'P0001'; end if;
  if v.payment_plan <> 'pickup' then raise exception 'This rental was paid online.' using errcode = 'P0001'; end if;
  if v.cash_received_at is not null then raise exception 'You already confirmed the cash for this rental.' using errcode = 'P0001'; end if;
  if v.status not in ('confirmed', 'active', 'returned', 'closed') then raise exception 'This rental is not booked.' using errcode = 'P0001'; end if;
  v_fee := coalesce(v.renter_fee_cents, 0) + coalesce(v.tax_cents, 0) + coalesce(v.commission_cents, 0);
  update app.rent_request set cash_received_at = now(), updated_at = now() where id = v.id;
  if v_fee > 0 then insert into app.lister_fee_due (lister_id, rent_request_id, amount_cents) values (v.lister_id, v.id, v_fee); end if;
  update app.todo set done_at = now() where subject = 'cash:' || v.id and done_at is null;
  insert into app.audit_log (actor, action, subject, detail) values ('account:' || v.lister_id, 'rental.cash_received', v.id::text, jsonb_build_object('total_cents', v.total_cents, 'fee_cents', v_fee));
  select * into a from app.account where id = v.renter_id; select * into o from app.account where id = v.lister_id; select * into l from app.listing where id = v.listing_id;
  return jsonb_build_object('ok', true, 'notices', jsonb_build_array(
    jsonb_build_object('code', 'renter_cash_receipt', 'to', jsonb_build_array(a.email), 'data', jsonb_build_object('first', app.first_name(a.name), 'title', l.title, 'id', v.id, 'number', v.number, 'total_cents', v.total_cents, 'currency', v.currency)),
    jsonb_build_object('code', 'lister_cash_fee', 'to', jsonb_build_array(o.email), 'data', jsonb_build_object('first', app.first_name(o.name), 'title', l.title, 'id', v.id, 'number', v.number, 'total_cents', v.total_cents, 'fee_cents', v_fee, 'currency', v.currency))));
end $$;

-- withdrawals net off what cash rentals owe; a rental whose earnings the fees used up rides along with the first payout
select pg_temp.patch_fn('app.lister_withdraw(uuid)'::regprocedure, $o$v_last timestamptz;$o$, $n$v_last timestamptz; v_owed bigint; v_take bigint; v_first uuid; v_used uuid[] := '{}';$n$);
select pg_temp.patch_fn('app.lister_withdraw(uuid)'::regprocedure, $o$  if v_sum < v_min then$o$, $n$  select coalesce(sum(amount_cents), 0) into v_owed from app.lister_fee_due where lister_id = p_lister and settled_at is null;
  if v_owed >= v_sum then raise exception 'Fees from rentals paid in cash at pickup ($%) come out of your earnings first, so nothing is left to withdraw yet.', trim(to_char(v_owed / 100.0, 'FM999990.00')) using errcode = 'P0001'; end if;
  v_sum := v_sum - v_owed;
  if v_sum < v_min then$n$);
select pg_temp.patch_fn('app.lister_withdraw(uuid)'::regprocedure, $o$    v_payout := app.payout_queue(jsonb_build_object('party_id', p_lister, 'reference', r.number, 'source_payment', r.payment_id, 'amount_cents', r.lister_earnings_cents, 'currency', lower(r.currency), 'eligible_at', now()));
    update app.rent_request set payout_id = v_payout where id = r.id;
    n := n + 1;
  end loop;$o$, $n$    v_take := least(v_owed, r.lister_earnings_cents); v_owed := v_owed - v_take;
    if r.lister_earnings_cents - v_take <= 0 then v_used := v_used || r.id; continue; end if;
    v_payout := app.payout_queue(jsonb_build_object('party_id', p_lister, 'reference', r.number, 'source_payment', r.payment_id, 'amount_cents', r.lister_earnings_cents - v_take, 'currency', lower(r.currency), 'eligible_at', now()));
    update app.rent_request set payout_id = v_payout where id = r.id;
    v_first := coalesce(v_first, v_payout);
    n := n + 1;
  end loop;
  update app.rent_request set payout_id = v_first where id = any (v_used);
  update app.lister_fee_due set settled_at = now(), payout_id = v_first where lister_id = p_lister and settled_at is null;$n$);
select pg_temp.patch_fn('app.lister_balance(uuid)'::regprocedure, $o$    'sent_cents', $o$, $n$    'fees_owed_cents', (select coalesce(sum(f.amount_cents), 0) from app.lister_fee_due f where f.lister_id = p_lister and f.settled_at is null),
    'sent_cents', $n$);

-- the money tick: monthly payments due (charged on the card on file by the server), reminders, cash rentals booked,
-- unconfirmed cash, wallet credit notices; automatic payouts skip a lister whose cash fees use up the balance
select pg_temp.patch_fn('app.api_tick_money(jsonb)'::regprocedure, $o$      perform app.lister_withdraw(r.lister_id);$o$, $n$      begin perform app.lister_withdraw(r.lister_id); exception when sqlstate 'P0001' then null; end;$n$);
select pg_temp.patch_fn('app.api_tick_money(jsonb)'::regprocedure, $o$  return jsonb_build_object('notices', v_notices,$o$, $n$  -- monthly payments: a reminder a few days before each one
  for r in update app.instalment i set reminded_at = now() from app.rent_request q where q.id = i.rent_request_id and i.status = 'due' and i.reminded_at is null and i.seq > 1
           and q.status in ('confirmed', 'active', 'returned') and i.due_on <= (v_now::date + coalesce(app.setting_int('instalment_remind_days'), 3)) returning i.*, q.renter_id, q.number, q.listing_id, q.currency loop
    v_notices := v_notices || (select jsonb_build_array(jsonb_build_object('code', 'renter_instalment_soon', 'to', jsonb_build_array(a.email), 'data', jsonb_build_object('first', app.first_name(a.name), 'title', l.title, 'id', r.rent_request_id,
      'number', r.number, 'seq', r.seq, 'due_on', r.due_on, 'amount_cents', r.amount_cents, 'currency', r.currency))) from app.account a, app.listing l where a.id = r.renter_id and l.id = r.listing_id);
  end loop;
  -- cash at pickup: both sides hear the rental is booked
  for r in update app.rent_request q set paid_notice_at = now() where q.payment_plan = 'pickup' and q.status = 'confirmed' and q.paid_notice_at is null returning q.* loop
    v_notices := v_notices || (select jsonb_build_array(
      jsonb_build_object('code', 'renter_booked_pay_pickup', 'to', jsonb_build_array(a.email), 'data', jsonb_build_object('first', app.first_name(a.name), 'title', l.title, 'id', r.id, 'number', r.number, 'start_date', r.start_date, 'end_date', r.end_date,
        'total_cents', r.total_cents, 'deposit_cents', r.deposit_cents, 'currency', r.currency)),
      jsonb_build_object('code', 'lister_booked_pay_pickup', 'to', jsonb_build_array(o.email), 'data', jsonb_build_object('first', app.first_name(o.name), 'title', l.title, 'id', r.id, 'number', r.number, 'start_date', r.start_date, 'end_date', r.end_date,
        'total_cents', r.total_cents, 'fee_cents', coalesce(r.renter_fee_cents, 0) + coalesce(r.tax_cents, 0) + coalesce(r.commission_cents, 0), 'currency', r.currency)))
      from app.account a, app.account o, app.listing l where a.id = r.renter_id and o.id = r.lister_id and l.id = r.listing_id);
  end loop;
  -- cash not confirmed by the end of the rental: Support asks the lister
  insert into app.todo (title, priority, source, kind, role, url, subject)
    select 'Rental ' || q.number || ' was paid in cash at pickup and the lister has not confirmed the cash', 2, 'request', 'cash_unconfirmed', 'support', '/staff/requests/' || q.id, 'cash:' || q.id
      from app.rent_request q where q.payment_plan = 'pickup' and q.cash_received_at is null and q.status in ('returned', 'closed')
    on conflict (subject) where done_at is null do nothing;
  -- wallet credit that came from a refund or a cancellation
  for r in update app.wallet_entry e set noticed_at = now() where e.noticed_at is null returning e.* loop
    v_notices := v_notices || (select jsonb_build_array(jsonb_build_object('code', 'renter_wallet_credit', 'to', jsonb_build_array(a.email), 'data', jsonb_build_object('first', app.first_name(a.name),
      'amount_cents', r.amount_cents, 'kind', r.kind, 'note', r.note, 'balance_cents', app.wallet_balance(a.id)))) from app.account a where a.id = r.account_id);
  end loop;
  return jsonb_build_object('notices', v_notices,
    -- monthly payments due today or retried after a decline, on the card on file
    'instalments', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'number', q.number, 'seq', i.seq, 'party_id', q.renter_id, 'amount_cents', i.amount_cents, 'currency', lower(q.currency), 'customer_id', c.customer_id, 'method_id', c.method_id)), '[]'::jsonb)
      from app.instalment i join app.rent_request q on q.id = i.rent_request_id join app.payment_customer c on c.party_id = q.renter_id
      where i.status in ('due', 'failed') and i.due_on <= v_now::date and q.status in ('confirmed', 'active', 'returned', 'closed') and c.method_id is not null
        and i.tries < coalesce(app.setting_int('instalment_max_tries'), 3) and (i.tried_at is null or i.tried_at < now() - make_interval(hours => coalesce(app.setting_int('instalment_retry_hours'), 24)))),$n$);

create function app.api_instalment_result(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare i app.instalment; q app.rent_request; a app.account; l app.listing; v_max integer := coalesce(app.setting_int('instalment_max_tries'), 3); v_ok boolean := app.uuid_of(p, 'payment_id') is not null; v_n jsonb;
begin
  update app.instalment set tries = tries + 1, tried_at = now(), status = case when v_ok then 'paid' else 'failed' end, payment_id = coalesce(app.uuid_of(p, 'payment_id'), payment_id),
      error = case when v_ok then null else left(coalesce(p ->> 'error', 'declined'), 300) end
   where id = app.uuid_of(p, 'id') and status in ('due', 'failed') returning * into i;
  if i.id is null then return jsonb_build_object('notices', '[]'::jsonb); end if;
  select * into q from app.rent_request where id = i.rent_request_id; select * into a from app.account where id = q.renter_id; select * into l from app.listing where id = q.listing_id;
  v_n := jsonb_build_object('first', app.first_name(a.name), 'title', l.title, 'id', q.id, 'number', q.number, 'seq', i.seq, 'due_on', i.due_on, 'amount_cents', i.amount_cents, 'currency', q.currency,
    'left', (select count(*) from app.instalment where rent_request_id = q.id and status in ('due', 'failed')), 'tries', i.tries, 'final', i.tries >= v_max);
  if v_ok then return jsonb_build_object('notices', jsonb_build_array(jsonb_build_object('code', 'renter_instalment_paid', 'to', jsonb_build_array(a.email), 'data', v_n))); end if;
  if i.tries >= v_max then
    insert into app.todo (title, priority, source, kind, role, url, subject) values ('Monthly payment ' || i.seq || ' of rental ' || q.number || ' was declined ' || i.tries || ' times', 1, 'request', 'instalment_failed', 'finance', '/staff/requests/' || q.id, 'instalment:' || i.id)
      on conflict (subject) where done_at is null do nothing;
    insert into app.alert (staff_id, code, tier, title, body, url, grp) select s.id, 'instalment_failed', 'urgent', 'A monthly payment failed for good: rental ' || q.number, 'Contact the renter and agree how they pay the balance.', '/staff/requests/' || q.id, 'requests'
      from app.staff s where s.active and s.role in ('admin', 'finance');
  end if;
  return jsonb_build_object('notices', jsonb_build_array(jsonb_build_object('code', 'renter_instalment_failed', 'to', jsonb_build_array(a.email), 'data', v_n))
    || case when i.tries >= v_max then jsonb_build_array(jsonb_build_object('code', 'staff_instalment_failed', 'to', app.staff_emails('admin', 'finance'), 'data', v_n - 'first')) else '[]'::jsonb end);
end $$;

-- the receipt names the wallet credit and the monthly plan
select pg_temp.patch_fn('app.api_tick_money(jsonb)'::regprocedure, $o$'total_cents', r.total_cents, 'deposit_cents', r.deposit_cents, 'currency', r.currency)),
      jsonb_build_object('code', 'lister_booking_confirmed'$o$, $n$'total_cents', r.total_cents, 'deposit_cents', r.deposit_cents, 'currency', r.currency,
        'wallet_cents', r.wallet_cents, 'plan', r.payment_plan, 'months', ceil(r.days / 30.0)::integer)),
      jsonb_build_object('code', 'lister_booking_confirmed'$n$);

-- ------------------------------------------------------------------ YP-30 marketplace reports
-- one read per report, for a period (default the last 30 days); the staff page shows it and the export writes the
-- same rows to a spreadsheet. Paid rentals are those booked and paid (or booked to pay at pickup).
create function app.report_rentals(p_from date, p_to date) returns setof app.rent_request language sql stable security definer set search_path = app, pg_temp as $$
  select * from app.rent_request where status in ('confirmed', 'active', 'returned', 'closed') and (paid_at is not null or payment_plan = 'pickup')
     and (coalesce(paid_at, created_at) at time zone 'America/Toronto')::date between p_from and p_to $$;
create function app.d_reports(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare v_to date := coalesce(nullif(p ->> 'to', '')::date, (now() at time zone 'America/Toronto')::date); v_from date := coalesce(nullif(p ->> 'from', '')::date, v_to - 29);
  v_idle integer := coalesce(app.setting_int('report_idle_days'), 60); v_kind text := coalesce(nullif(p ->> 'report', ''), 'sales'); v jsonb;
begin
  perform app.need_role('admin', 'finance', 'marketing', 'support');
  if v_from > v_to then raise exception 'The start date is after the end date.' using errcode = 'P0001'; end if;
  if v_to - v_from > 731 then raise exception 'Choose a period of two years or less.' using errcode = 'P0001'; end if;
  if v_kind = 'sales' then
    v := jsonb_build_object(
      'totals', (select jsonb_build_object('rentals', count(*), 'total_cents', coalesce(sum(total_cents), 0), 'rental_cents', coalesce(sum(subtotal_cents), 0), 'fee_cents', coalesce(sum(renter_fee_cents), 0),
          'tax_cents', coalesce(sum(tax_cents), 0), 'commission_cents', coalesce(sum(commission_cents), 0), 'lister_cents', coalesce(sum(lister_earnings_cents), 0), 'wallet_cents', coalesce(sum(wallet_cents), 0),
          'refund_cents', (select coalesce(sum(f.amount_cents), 0) from app.refund_ask f where f.status = 'done' and (f.created_at at time zone 'America/Toronto')::date between v_from and v_to))
        from app.report_rentals(v_from, v_to)),
      'by_month', (select coalesce(jsonb_agg(jsonb_build_object('month', m, 'rentals', n, 'total_cents', t, 'commission_cents', c) order by m), '[]'::jsonb) from (select to_char(coalesce(paid_at, created_at) at time zone 'America/Toronto', 'YYYY-MM') m, count(*) n,
          sum(total_cents) t, sum(coalesce(commission_cents, 0)) c from app.report_rentals(v_from, v_to) group by 1) x),
      'top_listers', (select coalesce(jsonb_agg(x order by (x ->> 'rental_cents')::bigint desc), '[]'::jsonb) from (select jsonb_build_object('name', a.name, 'rentals', count(*), 'rental_cents', sum(q.subtotal_cents), 'commission_cents', sum(coalesce(q.commission_cents, 0))) x
          from app.report_rentals(v_from, v_to) q join app.account a on a.id = q.lister_id group by a.id order by sum(q.subtotal_cents) desc limit 10) t),
      'top_categories', (select coalesce(jsonb_agg(x order by (x ->> 'rental_cents')::bigint desc), '[]'::jsonb) from (select jsonb_build_object('name', c.name, 'rentals', count(*), 'rental_cents', sum(q.subtotal_cents)) x
          from app.report_rentals(v_from, v_to) q join app.listing l on l.id = q.listing_id join app.category c on c.id = l.category_id group by c.id order by sum(q.subtotal_cents) desc limit 10) t));
  elsif v_kind = 'listings' then
    v := jsonb_build_object(
      'top', (select coalesce(jsonb_agg(x order by (x ->> 'rental_cents')::bigint desc), '[]'::jsonb) from (select jsonb_build_object('title', l.title, 'slug', l.slug, 'rentals', count(*), 'rental_cents', sum(q.subtotal_cents), 'days', sum(q.days)) x
          from app.report_rentals(v_from, v_to) q join app.listing l on l.id = q.listing_id group by l.id order by sum(q.subtotal_cents) desc limit 20) t),
      'idle', (select coalesce(jsonb_agg(jsonb_build_object('title', l.title, 'slug', l.slug, 'published_at', l.published_at, 'last_rental', (select max(q.start_date) from app.rent_request q where q.listing_id = l.id and q.paid_at is not null)) order by l.published_at), '[]'::jsonb)
          from app.listing l where l.status = 'published' and l.published_at < now() - make_interval(days => v_idle)
           and not exists (select 1 from app.rent_request q where q.listing_id = l.id and q.paid_at is not null and q.created_at > now() - make_interval(days => v_idle))),
      'refunded', (select coalesce(jsonb_agg(x order by (x ->> 'refund_cents')::bigint desc), '[]'::jsonb) from (select jsonb_build_object('title', l.title, 'slug', l.slug, 'refunds', count(*), 'refund_cents', sum(f.amount_cents)) x
          from app.refund_ask f join app.rent_request q on q.id = f.request_id join app.listing l on l.id = q.listing_id where f.status = 'done' and (f.created_at at time zone 'America/Toronto')::date between v_from and v_to
          group by l.id order by sum(f.amount_cents) desc limit 20) t),
      'saved', (select coalesce(jsonb_agg(x order by (x ->> 'saves')::bigint desc), '[]'::jsonb) from (select jsonb_build_object('title', l.title, 'slug', l.slug, 'saves', count(*)) x
          from app.saved_listing s join app.listing l on l.id = s.listing_id where l.status = 'published' group by l.id order by count(*) desc limit 20) t));
  elsif v_kind = 'inventory' then
    v := jsonb_build_object(
      'by_status', (select coalesce(jsonb_object_agg(status, n), '{}'::jsonb) from (select status, count(*) n from app.listing group by status) t),
      'by_category', (select coalesce(jsonb_agg(x order by x ->> 'name'), '[]'::jsonb) from (select jsonb_build_object('name', c.name, 'listings', count(l.id), 'units', coalesce(sum(l.units), 0),
          'out_now', (select coalesce(sum(q.units), 0) from app.rent_request q join app.listing l2 on l2.id = q.listing_id where l2.category_id = c.id and q.status = 'active')) x
          from app.category c left join app.listing l on l.category_id = c.id and l.status = 'published' group by c.id) t),
      'pending_returns', (select coalesce(jsonb_agg(jsonb_build_object('number', q.number, 'title', l.title, 'end_date', q.end_date, 'late', q.end_date < v_to) order by q.end_date), '[]'::jsonb)
          from app.rent_request q join app.listing l on l.id = q.listing_id where q.status = 'active'),
      'low_units', (select coalesce(jsonb_agg(jsonb_build_object('title', l.title, 'slug', l.slug, 'units', l.units, 'alert_at', l.low_units_alert)), '[]'::jsonb)
          from app.listing l where l.status = 'published' and l.low_units_alert is not null and l.low_alerted_at is not null));
  elsif v_kind = 'listers' then
    v := jsonb_build_object('rows', (select coalesce(jsonb_agg(x order by (x ->> 'rental_cents')::bigint desc, x ->> 'name'), '[]'::jsonb) from (select jsonb_build_object('name', a.name, 'since', a.lister_decided_at,
        'listings', (select count(*) from app.listing l where l.account_id = a.id and l.status = 'published'),
        'rentals', (select count(*) from app.report_rentals(v_from, v_to) q where q.lister_id = a.id),
        'rental_cents', (select coalesce(sum(q.subtotal_cents), 0) from app.report_rentals(v_from, v_to) q where q.lister_id = a.id),
        'rating', (select round(avg(r.rating), 2) from app.review r where r.lister_id = a.id and r.status = 'published'),
        'cancelled', (select count(*) from app.rent_request q where q.lister_id = a.id and q.status = 'cancelled' and q.cancelled_by = 'lister' and (q.cancelled_at at time zone 'America/Toronto')::date between v_from and v_to),
        'refund_cents', (select coalesce(sum(f.amount_cents), 0) from app.refund_ask f join app.rent_request q on q.id = f.request_id where q.lister_id = a.id and f.status = 'done' and (f.created_at at time zone 'America/Toronto')::date between v_from and v_to)) x
      from app.account a where a.lister_status = 'approved' and a.deleted_at is null limit 500) t));
  elsif v_kind = 'users' then
    v := jsonb_build_object(
      'totals', jsonb_build_object('new_accounts', (select count(*) from app.account where (created_at at time zone 'America/Toronto')::date between v_from and v_to),
        'renters', (select count(distinct renter_id) from app.report_rentals(v_from, v_to)),
        'new_renters', (select count(distinct q.renter_id) from app.report_rentals(v_from, v_to) q where not exists (select 1 from app.rent_request e where e.renter_id = q.renter_id and e.paid_at is not null and e.paid_at < q.paid_at)),
        'wallet_cents', (select coalesce(sum(amount_cents), 0) from app.wallet_entry)),
      'rows', (select coalesce(jsonb_agg(x order by (x ->> 'spent_cents')::bigint desc), '[]'::jsonb) from (select jsonb_build_object('name', a.name, 'joined', a.created_at, 'rentals', count(*), 'spent_cents', sum(q.total_cents),
          'returning', exists (select 1 from app.rent_request e where e.renter_id = a.id and e.paid_at is not null and (e.paid_at at time zone 'America/Toronto')::date < v_from), 'wallet_cents', app.wallet_balance(a.id)) x
        from app.report_rentals(v_from, v_to) q join app.account a on a.id = q.renter_id group by a.id order by sum(q.total_cents) desc limit 200) t));
  else raise exception 'Choose a report.' using errcode = 'P0001';
  end if;
  return v || jsonb_build_object('report', v_kind, 'from', v_from, 'to', v_to);
end $$;

insert into app.api_allow (name) values ('wallet'), ('wallet_pref'), ('rental_money'), ('listing_pay_options'), ('cash_received'), ('instalment_result');
insert into app.door_allow (call, name) values ('staff_read', 'wallet'), ('staff_do', 'wallet_credit'), ('staff_read', 'reports');
insert into app.door_area (name, area) values ('wallet', 'payments'), ('wallet_credit', 'payments'), ('reports', 'payments');
select app.posture(array['wallet_entry', 'instalment', 'lister_fee_due']);
update app.setting set value = value || '["renter_instalment_failed"]'::jsonb where key = 'texts_urgent_codes';
update app.schema_marker set version = 45, applied_at = now();
