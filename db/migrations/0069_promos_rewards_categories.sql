-- Marketplace parity, part 15: promo codes with rules (YORENT_PARITY row 100; covered by Promo codes + expiry, My
-- discounts, Promo codes (rules) and Rewards (loyalty)) and the new industries as categories (row 125). Codes take a
-- percent off the rental, a flat amount off, or a percent off the service fee (the game prizes, which could not be
-- used until now), with an expiry, a start, a smallest number of days (duration), items (bulk) or amount, a category,
-- a use limit and first-rental-only. Ajar pays every discount: the lister's share never changes, and the ledger books
-- the discount to Promotions and goodwill credit (5020) on the payment. Renters earn reward points on closed rentals and
-- turn them into wallet credit, booked the same way.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

insert into app.setting (key, value, label, grp, is_public) values
  ('promo_on', 'true', 'Promo codes: renters may enter a code on the rent form', 'marketing', true),
  ('rewards_on', 'true', 'Rewards: renters earn points on finished rentals', 'marketing', true),
  ('rewards_points_per_dollar', '1', 'Rewards: points for each dollar of rental price on a finished rental', 'marketing', true),
  ('rewards_redeem_points', '500', 'Rewards: points needed for one wallet credit', 'marketing', true),
  ('rewards_redeem_cents', '500', 'Rewards: wallet credit for those points (cents)', 'marketing', true);

-- ------------------------------------------------------------------ codes and their rules
alter table app.promo_code drop constraint promo_code_kind_check, drop constraint promo_code_value_check, alter column expires_at drop not null;
alter table app.promo_code add column label text check (length(label) <= 120),
  add column active boolean not null default true,
  add column starts_at timestamptz,
  add column min_days integer check (min_days between 1 and 365),
  add column min_units integer check (min_units between 1 and 500),
  add column min_subtotal_cents integer check (min_subtotal_cents >= 0),
  add column category_id text references app.category (id) on delete set null,
  add column max_uses integer check (max_uses >= 1),
  add column uses integer not null default 0,
  add column first_rental boolean not null default false,
  add column created_by uuid references app.staff (id) on delete set null,
  add constraint promo_code_kind_check check (kind in ('fee_percent', 'percent', 'flat')),
  add constraint promo_code_value_check check ((kind in ('fee_percent', 'percent') and value between 1 and 100) or (kind = 'flat' and value between 100 and 100000)),
  add constraint promo_code_format check (code ~ '^[A-Z0-9-]{4,24}$');
create index promo_code_category on app.promo_code (category_id);
create index promo_code_staff on app.promo_code (created_by);
create index promo_code_email on app.promo_code (email);
-- the game prizes are for a first rental, as their labels say
update app.promo_code set first_rental = true, label = coalesce(label, value || '% off the service fee on your first rental') where kind = 'fee_percent';

alter table app.rent_request add column promo_code text references app.promo_code (code) on delete set null,
  add column discount_cents integer not null default 0 check (discount_cents >= 0);
create index rent_request_promo on app.rent_request (promo_code);

-- What a code takes off this rental, or why it cannot be used (a P0001 the renter reads).
create function app.promo_discount(p_code text, p_renter uuid, l app.listing, q jsonb, p_except uuid default null) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare c app.promo_code; v_off integer; v_email text := (select email from app.account where id = p_renter); v_sub integer := (q ->> 'subtotal_cents')::integer;
begin
  if not app.setting_bool('promo_on') then raise exception 'Promo codes are switched off for now.' using errcode = 'P0001'; end if;
  select * into c from app.promo_code where code = upper(btrim(p_code));
  if c.code is null or not c.active then raise exception 'That code is not valid.' using errcode = 'P0001'; end if;
  if c.expires_at is not null and c.expires_at < now() then raise exception 'That code expired on %.', to_char(c.expires_at at time zone 'America/Toronto', 'FMMonth FMDD') using errcode = 'P0001'; end if;
  if c.starts_at is not null and c.starts_at > now() then raise exception 'That code works from %.', to_char(c.starts_at at time zone 'America/Toronto', 'FMMonth FMDD') using errcode = 'P0001'; end if;
  if c.email is not null and c.email is distinct from v_email then raise exception 'That code belongs to another account.' using errcode = 'P0001'; end if;
  if c.max_uses is not null and c.uses >= c.max_uses then raise exception 'That code has been used up.' using errcode = 'P0001'; end if;
  if exists (select 1 from app.rent_request x where x.renter_id = p_renter and x.promo_code = c.code and x.id is distinct from p_except and x.status not in ('declined', 'cancelled', 'expired')) then
    raise exception 'You have used that code already.' using errcode = 'P0001'; end if;
  if c.first_rental and exists (select 1 from app.rent_request x where x.renter_id = p_renter and x.id is distinct from p_except and x.paid_at is not null) then raise exception 'That code is for a first rental.' using errcode = 'P0001'; end if;
  if c.category_id is not null and c.category_id <> l.category_id then raise exception 'That code is for % only.', (select lower(name) from app.category where id = c.category_id) using errcode = 'P0001'; end if;
  if c.min_days is not null and coalesce((q ->> 'days')::integer, 1) < c.min_days then raise exception 'That code needs a rental of % days or more.', c.min_days using errcode = 'P0001'; end if;
  if c.min_units is not null and coalesce((q ->> 'units')::integer, 1) < c.min_units then raise exception 'That code needs % or more items.', c.min_units using errcode = 'P0001'; end if;
  if c.min_subtotal_cents is not null and v_sub < c.min_subtotal_cents then raise exception 'That code needs a rental of % or more.', '$' || trim(to_char(c.min_subtotal_cents / 100.0, 'FM999990.00')) using errcode = 'P0001'; end if;
  v_off := case c.kind when 'fee_percent' then round((q ->> 'renter_fee_cents')::integer * c.value / 100.0) when 'percent' then round(v_sub * c.value / 100.0) else app.from_base(c.value, app.listing_currency(l)) end;
  v_off := least(greatest(v_off, 0), v_sub + (q ->> 'renter_fee_cents')::integer);
  return jsonb_build_object('code', c.code, 'cents', v_off, 'label', coalesce(c.label, case c.kind when 'fee_percent' then c.value || '% off the service fee' when 'percent' then c.value || '% off' else 'Money off' end));
end $$;

-- the price on a rental takes the discount off the total; the lister's share and the fees stay as they are
select pg_temp.patch_fn('app.rental_price_set(uuid,jsonb)'::regprocedure, $o$total_cents = (q ->> 'total_cents')::integer + v_h + v_tax,$o$, $n$total_cents = (q ->> 'total_cents')::integer + v_h + v_tax - least(rq.discount_cents, (q ->> 'total_cents')::integer),$n$);

select pg_temp.patch_fn('app.rental_create(jsonb)', $o$v_answers jsonb; v_hand jsonb; v_add jsonb;$o$, $n$v_answers jsonb; v_hand jsonb; v_add jsonb; v_promo jsonb;$n$);
select pg_temp.patch_fn('app.rental_create(jsonb)', $o$  v_add := app.addons_price(l, p -> 'addons', coalesce((q ->> 'billable_days')::integer, v_days), v_hours);$o$,
  $n$  v_add := app.addons_price(l, p -> 'addons', coalesce((q ->> 'billable_days')::integer, v_days), v_hours);
  if nullif(btrim(coalesce(p ->> 'promo', '')), '') is not null then
    v_promo := app.promo_discount(p ->> 'promo', r.id, l, case when (v_add ->> 'cents')::integer > 0 then app.quote(l, v_start, v_end, v_units, v_hours, (q ->> 'subtotal_cents')::integer + (v_add ->> 'cents')::integer) else q end);
  end if;$n$);
select pg_temp.patch_fn('app.rental_create(jsonb)', $o$  perform app.rental_price_set(v.id, q);
  select total_cents,$o$, $n$  if v_promo is not null then
    update app.rent_request set promo_code = v_promo ->> 'code', discount_cents = (v_promo ->> 'cents')::integer where id = v.id;
    update app.promo_code set uses = uses + 1, redeemed_at = coalesce(redeemed_at, now()) where code = v_promo ->> 'code';
  end if;
  perform app.rental_price_set(v.id, q);
  select total_cents,$n$);
select pg_temp.patch_fn('app.rental_create(jsonb)', $o$'addons', v_add -> 'lines', 'addons_cents', (v_add ->> 'cents')::integer,$o$, $n$'addons', v_add -> 'lines', 'addons_cents', (v_add ->> 'cents')::integer, 'discount', v_promo,$n$);

-- the rent form checks a code as it is typed
create or replace function app.api_promo_check(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare l app.listing; q jsonb;
begin
  select * into l from app.listing where slug = p ->> 'slug' and status = 'published';
  if l.id is null then raise exception 'This listing is not available right now.' using errcode = 'P0001'; end if;
  q := app.api_quote(p);
  if q is null then raise exception 'Choose the days first.' using errcode = 'P0001'; end if;
  return app.promo_discount(p ->> 'code', app.uuid_of(p, 'account_id'), l, q);
end $$;

-- the ledger: Ajar pays the discount (5020); everything else on the rental is booked as before
select pg_temp.patch_fn('app.ledger_alloc(bigint,jsonb,integer)'::regprocedure, $o$select sum(abs((e ->> 'cents')::bigint)) into v_w$o$, $n$select sum((e ->> 'cents')::bigint) into v_w$n$);
select pg_temp.patch_fn('app.ledger_alloc(bigint,jsonb,integer)'::regprocedure, $o$v_c := floor(p_amount * abs((x ->> 'cents')::bigint) / v_w);$o$, $n$v_c := trunc(p_amount * (x ->> 'cents')::bigint / v_w);$n$);
select pg_temp.patch_fn('app.ledger_rental_parts(app.rent_request)'::regprocedure, $o$      + case when coalesce(q.total_cents, 0) = 0 then 1 else 0 end))$o$,
  $n$      + coalesce(q.discount_cents, 0) + case when coalesce(q.total_cents, 0) = 0 and coalesce(q.discount_cents, 0) = 0 then 1 else 0 end))
    || case when coalesce(q.discount_cents, 0) > 0 then jsonb_build_array(jsonb_build_object('a', '5020', 'cents', -q.discount_cents)) else '[]'::jsonb end$n$);

-- staff make and stop codes; Marketing and Admin
create function app.d_promos(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
begin
  perform app.need_role('admin', 'marketing', 'finance', 'support');
  return jsonb_build_object('rows', (select coalesce(jsonb_agg(jsonb_build_object('code', c.code, 'kind', c.kind, 'value', c.value, 'label', c.label, 'active', c.active, 'expires_at', c.expires_at, 'starts_at', c.starts_at,
      'min_days', c.min_days, 'min_units', c.min_units, 'min_subtotal_cents', c.min_subtotal_cents, 'category_id', c.category_id, 'max_uses', c.max_uses, 'uses', c.uses, 'first_rental', c.first_rental, 'personal', c.email is not null,
      'discount_cents', (select coalesce(sum(discount_cents), 0) from app.rent_request x where x.promo_code = c.code and x.paid_at is not null)) order by c.created_at desc), '[]'::jsonb)
    from (select * from app.promo_code where email is null order by created_at desc limit 200) c),
    'game', (select jsonb_build_object('issued', count(*), 'used', count(*) filter (where uses > 0)) from app.promo_code where email is not null));
end $$;

create function app.d_promo_save(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_code text := upper(btrim(coalesce(p ->> 'code', ''))); v_kind text := coalesce(nullif(p ->> 'kind', ''), 'percent'); v_val integer;
begin
  perform app.need_role('admin', 'marketing');
  if p ->> 'action' = 'stop' then
    update app.promo_code set active = false where code = v_code;
    if not found then raise exception 'That code was not found.' using errcode = 'P0001'; end if;
    insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'promo.stop', v_code, '{}'::jsonb);
    return jsonb_build_object('ok', true);
  end if;
  if v_code !~ '^[A-Z0-9-]{4,24}$' then raise exception 'Codes are 4 to 24 letters, numbers or dashes.' using errcode = 'P0001'; end if;
  if exists (select 1 from app.promo_code where code = v_code) then raise exception 'That code exists already. Choose another.' using errcode = 'P0001'; end if;
  v_val := case when v_kind = 'flat' then app.cents_of(p ->> 'value') else nullif(p ->> 'value', '')::integer end;
  insert into app.promo_code (code, kind, value, label, expires_at, starts_at, min_days, min_units, min_subtotal_cents, category_id, max_uses, first_rental, created_by)
  values (v_code, v_kind, v_val, nullif(left(btrim(coalesce(p ->> 'label', '')), 120), ''), nullif(p ->> 'expires', '')::date + interval '1 day' - interval '1 second', nullif(p ->> 'starts', '')::date,
    nullif(p ->> 'min_days', '')::integer, nullif(p ->> 'min_units', '')::integer, app.cents_of(p ->> 'min_subtotal'), nullif(p ->> 'category', ''), nullif(p ->> 'max_uses', '')::integer,
    coalesce((p ->> 'first_rental')::boolean, false), app.me());
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'promo.create', v_code, jsonb_build_object('kind', v_kind, 'value', v_val));
  return jsonb_build_object('ok', true);
exception when check_violation or not_null_violation or invalid_text_representation or invalid_datetime_format or foreign_key_violation then
  raise exception 'Check the code: a percent is 1 to 100, money off is 1 to 1,000, dates are days and limits are whole numbers.' using errcode = 'P0001';
end $$;

-- ------------------------------------------------------------------ rewards points
create table app.reward_redeem (
  id             uuid primary key default gen_random_uuid(),
  account_id     uuid not null references app.account (id) on delete cascade,
  points         integer not null check (points > 0),
  cents          integer not null check (cents > 0),
  wallet_entry_id uuid references app.wallet_entry (id) on delete set null,
  created_at     timestamptz not null default now()
);
create index reward_redeem_account on app.reward_redeem (account_id);
create index reward_redeem_wallet on app.reward_redeem (wallet_entry_id);

create function app.reward_points(p_account uuid) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('earned', e.n, 'spent', s.n, 'balance', e.n - s.n, 'per_dollar', app.setting_int('rewards_points_per_dollar'), 'redeem_points', app.setting_int('rewards_redeem_points'), 'redeem_cents', app.setting_int('rewards_redeem_cents'))
  from (select coalesce(sum(floor(app.ledger_base(q.subtotal_cents, q.currency, q.start_date) / 100.0) * app.setting_int('rewards_points_per_dollar')), 0)::integer as n from app.rent_request q where q.renter_id = p_account and q.status = 'closed' and app.setting_bool('rewards_on')) e,
       (select coalesce(sum(points), 0)::integer as n from app.reward_redeem where account_id = p_account) s $$;

-- my discounts: codes for me, my points, and turning points into wallet credit
create function app.api_my_discounts(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare a app.account; v jsonb; w app.wallet_entry; v_need integer := app.setting_int('rewards_redeem_points'); v_cents integer := app.setting_int('rewards_redeem_cents');
begin
  select * into a from app.account where id = app.uuid_of(p, 'account_id') for update;
  if a.id is null then raise exception 'Sign in to continue.' using errcode = 'P0001'; end if;
  if p ->> 'action' = 'redeem' then
    if not app.setting_bool('rewards_on') then raise exception 'Rewards are switched off for now.' using errcode = 'P0001'; end if;
    if (app.reward_points(a.id) ->> 'balance')::integer < v_need then raise exception 'You need % points for a credit.', v_need using errcode = 'P0001'; end if;
    insert into app.wallet_entry (account_id, kind, amount_cents, note) values (a.id, 'gift', v_cents, 'Rewards: ' || v_need || ' points') returning * into w;
    insert into app.reward_redeem (account_id, points, cents, wallet_entry_id) values (a.id, v_need, v_cents, w.id);
  end if;
  return jsonb_build_object('points', app.reward_points(a.id), 'rewards_on', app.setting_bool('rewards_on'),
    'codes', (select coalesce(jsonb_agg(jsonb_build_object('code', c.code, 'label', coalesce(c.label, c.code), 'expires_at', c.expires_at,
      'used', exists (select 1 from app.rent_request x where x.renter_id = a.id and x.promo_code = c.code and x.status not in ('declined', 'cancelled', 'expired')),
      'live', c.active and (c.expires_at is null or c.expires_at > now())) order by c.created_at desc), '[]'::jsonb) from app.promo_code c where c.email = a.email),
    'saved_cents', (select coalesce(sum(discount_cents), 0) from app.rent_request where renter_id = a.id and paid_at is not null));
end $$;

select pg_temp.patch_fn('app.api_request_view(jsonb)', $o$    'addons', (select addons from app.rent_request where id = v_id),$o$,
  $n$    'addons', (select addons from app.rent_request where id = v_id), 'discount', (select case when discount_cents > 0 then jsonb_build_object('code', promo_code, 'cents', discount_cents) end from app.rent_request where id = v_id),$n$);

-- ------------------------------------------------------------------ new industries (row 125): categories are data
insert into app.category (id, name, blurb, examples, deposit_cents, requires_approval, sort) values
  ('equipment-hire', 'Equipment hire', 'Mini excavators, generators, scaffolding and floor sanders for the bigger job, from people and businesses nearby.', 'generator, scaffolding, floor sander, mini excavator', 0, false, 90),
  ('vehicles-trailers', 'Vehicles and trailers', 'Utility trailers, cargo vans, campers and e-bikes for a move, a trip or a weekend haul.', 'utility trailer, cargo van, camper, e-bike', 0, true, 100),
  ('boats-watercraft', 'Boats and watercraft', 'Canoes, paddle boards, small boats and life jackets for a day on the water.', 'canoe, paddle board, fishing boat, life jacket', 0, true, 110),
  ('adventure-sports', 'Adventure and sports', 'Climbing gear, snowshoes, wetsuits and mountain bikes for a new trail or a first try.', 'climbing harness, snowshoes, wetsuit, mountain bike', 0, false, 120)
on conflict (id) do nothing;
insert into app.category_attribute (category_id, key, label, kind, choices, required, is_filter, sort) values
  ('equipment-hire', 'power', 'Power source', 'choice', array['Electric', 'Gas', 'Diesel', 'Battery', 'Manual'], false, true, 10),
  ('equipment-hire', 'operator', 'Operator available', 'yes_no', '{}', false, true, 20),
  ('vehicles-trailers', 'licence', 'Licence class needed', 'choice', array['None', 'G (car)', 'G with trailer', 'M (motorcycle)', 'Other'], false, true, 10),
  ('vehicles-trailers', 'tow_kg', 'Towing or carrying capacity (kg)', 'number', '{}', false, true, 20),
  ('vehicles-trailers', 'insured', 'Rental insurance included', 'yes_no', '{}', false, true, 30),
  ('boats-watercraft', 'seats', 'People it carries', 'number', '{}', false, true, 10),
  ('boats-watercraft', 'motor', 'Motor', 'choice', array['None', 'Electric', 'Gas'], false, true, 20),
  ('boats-watercraft', 'life_jackets', 'Life jackets included', 'yes_no', '{}', false, true, 30),
  ('adventure-sports', 'level', 'Level', 'choice', array['Beginner', 'Intermediate', 'Expert'], false, true, 10),
  ('adventure-sports', 'size', 'Size', 'text', '{}', false, false, 20),
  ('party-events', 'guests', 'Good for this many guests', 'number', '{}', false, true, 10)
on conflict do nothing;

insert into app.api_allow (name) values ('promo_check'), ('my_discounts');
insert into app.door_allow (call, name) values ('staff_read', 'promos'), ('staff_do', 'promo_save');
insert into app.door_area (name, area) values ('promos', 'content'), ('promo_save', 'content');
select app.posture(array['reward_redeem']);
update app.schema_marker set version = 69, applied_at = now();
