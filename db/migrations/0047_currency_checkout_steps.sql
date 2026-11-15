-- Marketplace parity, part 5: prices in the lister's currency (YP-35) and checkout steps Admin adds, removes and orders
-- (YP-38). New builds of YORENT_PARITY; written here (no source row covers them), see docs/changes.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

insert into app.setting (key, value, label, grp, is_public) values
  ('currencies', '["CAD", "USD", "EUR", "GBP"]', 'Currencies: the ones listers may price in and renters may see prices in (the base is the Currency setting)', 'payments', true),
  ('fx_auto', 'true', 'Currencies: fetch the day''s rates from the Bank of Canada', 'payments', false),
  ('fx_stale_days', '3', 'Currencies: days without a new rate before Finance is told', 'payments', false),
  ('checkout_steps_on', 'true', 'Checkout steps: ask the extra questions Admin set before a rent request is sent', 'rentals', true);

-- ------------------------------------------------------------------ YP-35 multi-currency
-- One currency per lister (all their listings, so a balance and a payout are always in one currency). Rates are units
-- of the currency for one unit of the base, per day; a rate Finance types for a day wins over the bank's.
alter table app.account add column currency text check (currency ~ '^[A-Z]{3}$');
create table app.fx_rate (
  currency   text not null check (currency ~ '^[A-Z]{3}$'),
  day        date not null,
  per_base   numeric(20, 10) not null check (per_base > 0 and per_base < 1000000),
  source     text not null check (source in ('bank', 'manual')),
  staff_id   uuid references app.staff (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (currency, day)
);
create index fx_rate_staff on app.fx_rate (staff_id);

create function app.base_currency() returns text language sql stable security definer set search_path = app, pg_temp as $$
  select upper(coalesce(app.setting('currency') #>> '{}', 'CAD')) $$;
create function app.currency_list() returns text[] language sql stable security definer set search_path = app, pg_temp as $$
  select array(select distinct upper(x) from jsonb_array_elements_text(coalesce(app.setting('currencies'), '[]'::jsonb)) x where upper(x) ~ '^[A-Z]{3}$' union select app.base_currency()) $$;
-- the newest rate on or before the day (null when there is none)
create function app.fx(p_currency text, p_day date default null) returns numeric language sql stable security definer set search_path = app, pg_temp as $$
  select case when upper(p_currency) = app.base_currency() then 1::numeric
    else (select per_base from app.fx_rate where currency = upper(p_currency) and day <= coalesce(p_day, (now() at time zone 'America/Toronto')::date) order by day desc limit 1) end $$;
create function app.from_base(p_cents bigint, p_currency text, p_day date default null) returns bigint language sql stable security definer set search_path = app, pg_temp as $$
  select round(p_cents * coalesce(app.fx(p_currency, p_day), 1))::bigint $$;
create function app.to_base(p_cents bigint, p_currency text, p_day date default null) returns bigint language sql stable security definer set search_path = app, pg_temp as $$
  select round(p_cents / coalesce(app.fx(p_currency, p_day), 1))::bigint $$;
create function app.listing_currency(l app.listing) returns text language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce((select currency from app.account where id = l.account_id), app.base_currency()) $$;

-- the price of a rental is in the listing's currency: the category deposit and the least commission are converted
select pg_temp.patch_fn('app.quote(app.listing,date,date,integer,numeric,integer)'::regprocedure,
  $o$'deposit_cents', coalesce((select deposit_cents from app.category where id = l.category_id), 0) * v_units,$o$,
  $n$'deposit_cents', app.from_base(coalesce((select deposit_cents from app.category where id = l.category_id), 0), app.listing_currency(l)) * v_units,$n$);
select pg_temp.patch_fn('app.quote(app.listing,date,date,integer,numeric,integer)'::regprocedure,
  $o$coalesce(app.setting_int('commission_min_cents'), 0)$o$, $n$app.from_base(coalesce(app.setting_int('commission_min_cents'), 0), app.listing_currency(l))::integer$n$);
select pg_temp.patch_fn('app.quote(app.listing,date,date,integer,numeric,integer)'::regprocedure,
  $o$'currency', coalesce(app.setting('currency') #>> '{}', 'CAD'));$o$, $n$'currency', app.listing_currency(l));$n$);
select pg_temp.patch_fn('app.listing_card(app.listing)'::regprocedure, $o$'price_week_cents', l.price_week_cents,$o$, $n$'price_week_cents', l.price_week_cents, 'currency', app.listing_currency(l),$n$);
select pg_temp.patch_fn('app.api_listing_get(jsonb)'::regprocedure, $o$'deposit_cents', (select deposit_cents from app.category where id = l.category_id),$o$,
  $n$'deposit_cents', app.from_base((select deposit_cents from app.category where id = l.category_id), app.listing_currency(l)),$n$);
select pg_temp.patch_fn('app.listing_mine_json(app.listing)'::regprocedure, $o$'pay_at_pickup', l.pay_at_pickup,$o$,
  $n$'pay_at_pickup', l.pay_at_pickup, 'currency', app.listing_currency(l), 'currencies', to_jsonb(app.currency_list()),$n$);

-- the wallet holds the base currency: it pays and takes refunds only for rentals in that currency
select pg_temp.patch_fn('app.api_pay_begin(jsonb)'::regprocedure, $o$if v_plan <> 'pickup' and app.setting_bool('wallet_on')$o$, $n$if v_plan <> 'pickup' and v.currency = app.base_currency() and app.setting_bool('wallet_on')$n$);
select pg_temp.patch_fn('app.api_rental_money(jsonb)'::regprocedure, $o$app.uuid_of(p, 'account_id') and app.setting_bool('wallet_on')$o$, $n$app.uuid_of(p, 'account_id') and q.currency = app.base_currency() and app.setting_bool('wallet_on')$n$);
select pg_temp.patch_fn('app.refund_to_wallet()'::regprocedure, $o$(select refund_to from app.account where id = v_party) = 'wallet' then$o$,
  $n$(select refund_to from app.account where id = v_party) = 'wallet' and coalesce((select currency from app.rent_request where id = new.request_id), app.base_currency()) = app.base_currency() then$n$);

-- reports add up money in the base currency, each rental at the rate of the day it was paid
create or replace function app.report_rentals(p_from date, p_to date) returns setof app.rent_request language sql stable security definer set search_path = app, pg_temp as $$
  select (jsonb_populate_record(q, case when q.currency = app.base_currency() then '{}'::jsonb else jsonb_build_object(
      'subtotal_cents', app.to_base(q.subtotal_cents, q.currency, d.day), 'renter_fee_cents', app.to_base(q.renter_fee_cents, q.currency, d.day), 'tax_cents', app.to_base(q.tax_cents, q.currency, d.day),
      'total_cents', app.to_base(q.total_cents, q.currency, d.day), 'commission_cents', app.to_base(q.commission_cents, q.currency, d.day), 'lister_earnings_cents', app.to_base(q.lister_earnings_cents, q.currency, d.day),
      'deposit_cents', app.to_base(q.deposit_cents, q.currency, d.day), 'currency', app.base_currency()) end)).*
  from app.rent_request q cross join lateral (select (coalesce(q.paid_at, q.created_at) at time zone 'America/Toronto')::date as day) d
  where q.status in ('confirmed', 'active', 'returned', 'closed') and (q.paid_at is not null or q.payment_plan = 'pickup') and d.day between p_from and p_to $$;

-- public: the rates of the listed currencies (the site shows "about" prices with them)
create function app.api_fx_rates(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('base', app.base_currency(), 'rates', (select coalesce(jsonb_object_agg(c, app.fx(c)), '{}'::jsonb) from unnest(app.currency_list()) c where app.fx(c) is not null and c <> app.base_currency()),
    'day', (select max(day) from app.fx_rate where currency = any (app.currency_list()))) $$;

-- the lister's currency, for all their listings; it changes only when no rental is open or waiting for its payout
create function app.api_lister_currency(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare a app.account; v_cur text := upper(btrim(coalesce(p ->> 'currency', '')));
begin
  select * into a from app.account where id = app.uuid_of(p, 'account_id') for update;
  if a.id is null then raise exception 'Sign in to continue.' using errcode = 'P0001'; end if;
  if not v_cur = any (app.currency_list()) then raise exception 'Choose a currency from the list.' using errcode = 'P0001'; end if;
  if v_cur = coalesce(a.currency, app.base_currency()) then return jsonb_build_object('ok', true, 'notices', '[]'::jsonb); end if;
  if app.fx(v_cur) is null then raise exception 'Ajar has no exchange rate for % yet. Try again tomorrow.', v_cur using errcode = 'P0001'; end if;
  if exists (select 1 from app.rent_request q where q.lister_id = a.id and q.status not in ('cancelled', 'declined', 'expired') and (q.status <> 'closed' or (q.payout_id is null and coalesce(q.lister_earnings_cents, 0) > 0))) then
    raise exception 'You have rentals open or earnings not yet withdrawn in %. Change the currency once they are paid out.', coalesce(a.currency, app.base_currency()) using errcode = 'P0001';
  end if;
  update app.account set currency = case when v_cur = app.base_currency() then null else v_cur end, updated_at = now() where id = a.id;
  insert into app.audit_log (actor, action, subject, detail) values ('account:' || a.id, 'lister.currency', a.id::text, jsonb_build_object('from', coalesce(a.currency, app.base_currency()), 'to', v_cur));
  return jsonb_build_object('ok', true, 'notices', jsonb_build_array(jsonb_build_object('code', 'lister_currency_set', 'to', jsonb_build_array(a.email),
    'data', jsonb_build_object('first', app.first_name(a.name), 'currency', v_cur, 'from', coalesce(a.currency, app.base_currency()), 'listings', (select count(*) from app.listing where account_id = a.id and status = 'published')))));
end $$;

-- the daily rates: the tick asks what is due, fetches the bank's rates (or the fake) and saves them; any currency
-- without a fresh rate for fx_stale_days gives Finance a to do, an alert and an email, once until it is done
create function app.api_fx_due(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('base', app.base_currency(), 'currencies', to_jsonb(array(select c from unnest(app.currency_list()) c where c <> app.base_currency() order by c)),
    'due', app.setting_bool('fx_auto') and exists (select 1 from unnest(app.currency_list()) c where c <> app.base_currency()
      and not exists (select 1 from app.fx_rate r where r.currency = c and r.day = (now() at time zone 'America/Toronto')::date))) $$;
create function app.api_fx_save(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_today date := (now() at time zone 'America/Toronto')::date; v_days integer := coalesce(app.setting_int('fx_stale_days'), 3); k text; v_rate numeric; n integer := 0; v_notices jsonb := '[]'; c text; v_last date;
begin
  for k, v_rate in select upper(key), (value #>> '{}')::numeric from jsonb_each(coalesce(p -> 'rates', '{}'::jsonb)) loop
    if k = any (app.currency_list()) and k <> app.base_currency() and v_rate > 0 and v_rate < 1000000 then
      insert into app.fx_rate (currency, day, per_base, source) values (k, v_today, v_rate, 'bank')
        on conflict (currency, day) do update set per_base = excluded.per_base, created_at = now() where app.fx_rate.source = 'bank';
      update app.todo set done_at = now() where subject = 'fx:' || k and done_at is null;
      n := n + 1;
    end if;
  end loop;
  foreach c in array app.currency_list() loop
    continue when c = app.base_currency();
    select max(day) into v_last from app.fx_rate where currency = c;
    if v_last is null or v_last < v_today - v_days then
      insert into app.todo (title, priority, source, kind, role, url, subject) values ('No exchange rate for ' || c || ' since ' || coalesce(to_char(v_last, 'FMMonth FMDD'), 'the start'), 2, 'system', 'fx_stale', 'finance', '/staff/currencies', 'fx:' || c)
        on conflict (subject) where done_at is null do nothing;
      if found then
        insert into app.alert (staff_id, code, tier, title, body, url, grp) select s.id, 'fx_stale', 'normal', 'No fresh exchange rate for ' || c, 'Type today''s rate on the Currencies page so prices stay right.', '/staff/currencies', 'payments'
          from app.staff s where s.active and s.role in ('admin', 'finance');
        v_notices := v_notices || jsonb_build_array(jsonb_build_object('code', 'staff_fx_stale', 'to', app.staff_emails('admin', 'finance'), 'data', jsonb_build_object('currency', c, 'last_day', v_last, 'days', v_days)));
      end if;
    end if;
  end loop;
  return jsonb_build_object('saved', n, 'notices', v_notices);
exception when invalid_text_representation then raise exception 'A rate could not be read.' using errcode = 'P0001';
end $$;

-- staff: the currencies, their newest rates and where each came from; Finance or Admin types a rate for today
create function app.d_currencies(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('base', app.base_currency(), 'auto', app.setting_bool('fx_auto'),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('currency', c, 'per_base', r.per_base, 'day', r.day, 'source', r.source, 'by', (select name from app.staff where id = r.staff_id),
        'listers', (select count(*) from app.account a where a.currency = c)) order by c), '[]'::jsonb)
      from unnest(app.currency_list()) c left join lateral (select * from app.fx_rate x where x.currency = c order by x.day desc limit 1) r on true where c <> app.base_currency()),
    'history', (select coalesce(jsonb_agg(jsonb_build_object('currency', currency, 'day', day, 'per_base', per_base, 'source', source) order by day desc, currency), '[]'::jsonb)
      from (select * from app.fx_rate order by day desc limit 60) h)) $$;
create function app.d_fx_set(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_cur text := upper(btrim(coalesce(p ->> 'currency', ''))); v_rate numeric;
begin
  perform app.need_role('admin', 'finance');
  if not v_cur = any (app.currency_list()) or v_cur = app.base_currency() then raise exception 'Choose one of the listed currencies (not the base).' using errcode = 'P0001'; end if;
  begin v_rate := nullif(btrim(p ->> 'per_base'), '')::numeric; exception when others then raise exception 'Write the rate as a number, like 0.72.' using errcode = 'P0001'; end;
  if v_rate is null or v_rate <= 0 or v_rate >= 1000000 then raise exception 'Write the rate as a number above zero, like 0.72.' using errcode = 'P0001'; end if;
  insert into app.fx_rate (currency, day, per_base, source, staff_id) values (v_cur, (now() at time zone 'America/Toronto')::date, v_rate, 'manual', app.me())
    on conflict (currency, day) do update set per_base = excluded.per_base, source = 'manual', staff_id = excluded.staff_id, created_at = now();
  update app.todo set done_at = now() where subject = 'fx:' || v_cur and done_at is null;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'fx.set', v_cur, jsonb_build_object('per_base', v_rate));
  return jsonb_build_object('ok', true);
end $$;

-- ------------------------------------------------------------------ YP-38 custom checkout steps
-- Questions asked on the rent form, before the fixed steps (the lister's answer, signing and paying). For every
-- category or one; Admin orders them by number. The answers are kept on the rental as they were asked.
create table app.checkout_step (
  id          uuid primary key default gen_random_uuid(),
  label       text not null check (length(label) between 3 and 120),
  help        text check (length(help) <= 300),
  kind        text not null check (kind in ('text', 'choice', 'agree', 'notes')),
  choices     jsonb not null default '[]' check (jsonb_typeof(choices) = 'array'),
  required    boolean not null default false,
  sort        integer not null default 0,
  active      boolean not null default true,
  category_id text references app.category (id) on delete cascade,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index checkout_step_category on app.checkout_step (category_id);
alter table app.rent_request add column checkout_answers jsonb not null default '[]' check (jsonb_typeof(checkout_answers) = 'array');

create function app.checkout_steps_for(p_category text) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'label', s.label, 'help', s.help, 'kind', s.kind, 'choices', s.choices, 'required', s.required) order by s.sort, s.created_at), '[]'::jsonb)
  from app.checkout_step s where s.active and app.setting_bool('checkout_steps_on') and (s.category_id is null or s.category_id = p_category) $$;
-- the renter's answers, checked against the steps of the listing's category; a step answered "no" or left empty is
-- refused when it is required
create function app.checkout_answers_check(p_category text, p_answers jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare st jsonb; v_val text; v_out jsonb := '[]';
begin
  for st in select jsonb_array_elements(app.checkout_steps_for(p_category)) loop
    v_val := btrim(coalesce(p_answers ->> (st ->> 'id'), ''));
    if st ->> 'kind' = 'agree' then v_val := case when v_val in ('true', 'on', 'yes') then 'Yes' else '' end; end if;
    if (st ->> 'required')::boolean and v_val = '' then
      raise exception '%', case when st ->> 'kind' = 'agree' then 'Tick "' || (st ->> 'label') || '" to send the request.' else 'Answer "' || (st ->> 'label') || '" to send the request.' end using errcode = 'P0001';
    end if;
    continue when v_val = '';
    if st ->> 'kind' = 'choice' and not (st -> 'choices') ? v_val then raise exception 'Choose an answer from the list for "%".', st ->> 'label' using errcode = 'P0001'; end if;
    if length(v_val) > (case when st ->> 'kind' = 'notes' then 2000 else 300 end) then raise exception 'The answer to "%" is too long.', st ->> 'label' using errcode = 'P0001'; end if;
    v_out := v_out || jsonb_build_array(jsonb_build_object('label', st ->> 'label', 'kind', st ->> 'kind', 'value', app.mask_contact(v_val)));
  end loop;
  return v_out;
end $$;

select pg_temp.patch_fn('app.rental_create(jsonb)'::regprocedure, $o$v_today date := (now() at time zone 'America/Toronto')::date; v_m0 integer; v_m1 integer;$o$,
  $n$v_today date := (now() at time zone 'America/Toronto')::date; v_m0 integer; v_m1 integer; v_answers jsonb;$n$);
select pg_temp.patch_fn('app.rental_create(jsonb)'::regprocedure, $o$  q := app.quote(l, v_start, v_end, v_units, v_hours);$o$,
  $n$  v_answers := app.checkout_answers_check(l.category_id, coalesce(p -> 'answers', '{}'::jsonb));
  q := app.quote(l, v_start, v_end, v_units, v_hours);$n$);
select pg_temp.patch_fn('app.rental_create(jsonb)'::regprocedure, $o$  perform app.rental_price_set(v.id, q);$o$,
  $n$  perform app.rental_price_set(v.id, q);
  if jsonb_array_length(v_answers) > 0 then update app.rent_request set checkout_answers = v_answers where id = v.id; end if;$n$);
select pg_temp.patch_fn('app.rental_create(jsonb)'::regprocedure, $o$'renter_email', r.email, 'renter_first',$o$, $n$'answers', v_answers, 'renter_email', r.email, 'renter_first',$n$);
select pg_temp.patch_fn('app.api_listing_get(jsonb)'::regprocedure, $o$'units', l.units, 'rent_mode', l.rent_mode,$o$, $n$'checkout_steps', app.checkout_steps_for(l.category_id), 'units', l.units, 'rent_mode', l.rent_mode,$n$);
select pg_temp.patch_fn('app.api_request_view(jsonb)'::regprocedure, $o$    'messages', (select$o$, $n$    'answers', (select checkout_answers from app.rent_request where id = v_id),
    'messages', (select$n$);
select pg_temp.patch_fn('app.d_request_more(jsonb)'::regprocedure, $o$'signed_at', q.signed_at,$o$, $n$'answers', q.checkout_answers, 'signed_at', q.signed_at,$n$);

create function app.d_checkout_steps(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('on', app.setting_bool('checkout_steps_on'),
    'steps', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'label', s.label, 'help', s.help, 'kind', s.kind, 'choices', s.choices, 'required', s.required, 'sort', s.sort, 'active', s.active,
        'category_id', s.category_id, 'category', (select name from app.category where id = s.category_id)) order by s.active desc, s.sort, s.created_at), '[]'::jsonb) from app.checkout_step s),
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name), '[]'::jsonb) from app.category)) $$;
create function app.d_checkout_step_save(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_id uuid := app.uuid_of(p, 'id'); v_kind text := coalesce(nullif(p ->> 'kind', ''), 'text'); v_choices jsonb; v_label text := btrim(coalesce(p ->> 'label', ''));
begin
  perform app.need_role('admin');
  if coalesce((p ->> 'remove')::boolean, false) then
    delete from app.checkout_step where id = v_id;
    insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'checkout_step.remove', v_id::text, '{}');
    return jsonb_build_object('ok', true);
  end if;
  if length(v_label) < 3 then raise exception 'Write the question renters read (at least 3 characters).' using errcode = 'P0001'; end if;
  if v_kind not in ('text', 'choice', 'agree', 'notes') then raise exception 'Choose the kind of answer.' using errcode = 'P0001'; end if;
  v_choices := coalesce((select jsonb_agg(c) from (select distinct on (lower(btrim(x))) left(btrim(x), 80) c from regexp_split_to_table(coalesce(p ->> 'choices', ''), '[,\n]') x where btrim(x) <> '') t), '[]'::jsonb);
  if v_kind = 'choice' and jsonb_array_length(v_choices) < 2 then raise exception 'A choice needs at least two answers, separated by commas.' using errcode = 'P0001'; end if;
  if v_kind <> 'choice' then v_choices := '[]'; end if;
  if nullif(p ->> 'category_id', '') is not null and not exists (select 1 from app.category where id = p ->> 'category_id') then raise exception 'Choose a category from the list.' using errcode = 'P0001'; end if;
  if v_id is null then
    insert into app.checkout_step (label, help, kind, choices, required, sort, active, category_id)
      values (left(v_label, 120), nullif(left(btrim(coalesce(p ->> 'help', '')), 300), ''), v_kind, v_choices, coalesce((p ->> 'required')::boolean, false),
        coalesce(nullif(p ->> 'sort', '')::integer, (select coalesce(max(sort), 0) + 10 from app.checkout_step)), coalesce((p ->> 'active')::boolean, true), nullif(p ->> 'category_id', '')) returning id into v_id;
  else
    update app.checkout_step set label = left(v_label, 120), help = nullif(left(btrim(coalesce(p ->> 'help', '')), 300), ''), kind = v_kind, choices = v_choices, required = coalesce((p ->> 'required')::boolean, false),
      sort = coalesce(nullif(p ->> 'sort', '')::integer, sort), active = coalesce((p ->> 'active')::boolean, active), category_id = nullif(p ->> 'category_id', ''), updated_at = now() where id = v_id;
    if not found then raise exception 'That step was not found.' using errcode = 'P0001'; end if;
  end if;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'checkout_step.save', v_id::text, jsonb_build_object('label', v_label, 'kind', v_kind));
  return jsonb_build_object('ok', true, 'id', v_id);
exception when invalid_text_representation then raise exception 'Write the order as a whole number.' using errcode = 'P0001';
end $$;
-- move a step one place up or down (swaps the order numbers with its neighbour)
create function app.d_checkout_step_move(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare a app.checkout_step; b app.checkout_step;
begin
  perform app.need_role('admin');
  select * into a from app.checkout_step where id = app.uuid_of(p, 'id');
  if a.id is null then raise exception 'That step was not found.' using errcode = 'P0001'; end if;
  if p ->> 'dir' = 'up' then select * into b from app.checkout_step where (sort, created_at) < (a.sort, a.created_at) order by sort desc, created_at desc limit 1;
  else select * into b from app.checkout_step where (sort, created_at) > (a.sort, a.created_at) order by sort, created_at limit 1; end if;
  if b.id is null then return jsonb_build_object('ok', true); end if;
  update app.checkout_step set sort = case when id = a.id then b.sort else a.sort end, updated_at = now() where id in (a.id, b.id);
  if a.sort = b.sort then update app.checkout_step set sort = sort + case when p ->> 'dir' = 'up' then -1 else 1 end where id = a.id; end if;
  return jsonb_build_object('ok', true);
end $$;

insert into app.checkout_step (label, help, kind, choices, required, sort) values
  ('What will you use it for?', 'A few words help the lister get it ready for you.', 'notes', '[]', false, 10);

insert into app.api_allow (name) values ('fx_rates'), ('lister_currency'), ('fx_due'), ('fx_save');
insert into app.door_allow (call, name) values ('staff_read', 'currencies'), ('staff_do', 'fx_set'), ('staff_read', 'checkout_steps'), ('admin_do', 'checkout_step_save'), ('admin_do', 'checkout_step_move');
insert into app.door_area (name, area) values ('currencies', 'payments'), ('fx_set', 'payments'), ('checkout_steps', 'settings'), ('checkout_step_save', 'settings'), ('checkout_step_move', 'settings');
select app.posture(array['fx_rate', 'checkout_step']);
update app.schema_marker set version = 47, applied_at = now();
