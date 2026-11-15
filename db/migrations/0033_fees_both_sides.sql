-- Fees on both ends (owner, 2026-11-15). The renter's service fee joins the lister's commission as a rate per category
-- with a per-lister override, both set by Admin or Finance on one page (Fees); the quote keeps the rate it used, and
-- the lister's emails, payouts and statement show the rental, the commission and what they keep. Extends YP-06.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

alter table app.category add column renter_fee_bps integer check (renter_fee_bps is null or renter_fee_bps between 0 and 5000);
alter table app.account add column renter_fee_bps integer check (renter_fee_bps is null or renter_fee_bps between 0 and 5000);
alter table app.rent_request add column renter_fee_bps integer;

-- The renter's service fee for a lister's item: the lister's own rate, else the category's, else the default.
create function app.renter_fee_bps_for(p_lister uuid, p_category text) returns integer language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce((select renter_fee_bps from app.account where id = p_lister), (select renter_fee_bps from app.category where id = p_category), app.setting_int('renter_fee_percent') * 100) $$;
revoke all on function app.renter_fee_bps_for(uuid, text) from public, anon, authenticated;

select pg_temp.patch_fn('app.quote(app.listing, date, date, integer, numeric, integer)'::regprocedure,
  $o$v_fee := round(v_sub * app.setting_int('renter_fee_percent') / 100.0)::integer;$o$,
  $n$v_fee := round(v_sub * app.renter_fee_bps_for(l.account_id, l.category_id) / 10000.0)::integer;$n$);
select pg_temp.patch_fn('app.quote(app.listing, date, date, integer, numeric, integer)'::regprocedure,
  $o$'renter_fee_cents', v_fee,$o$, $n$'renter_fee_cents', v_fee, 'renter_fee_bps', app.renter_fee_bps_for(l.account_id, l.category_id),$n$);
select pg_temp.patch_fn('app.rental_price_set(uuid, jsonb)'::regprocedure,
  $o$renter_fee_cents = (q ->> 'renter_fee_cents')::integer,$o$, $n$renter_fee_cents = (q ->> 'renter_fee_cents')::integer, renter_fee_bps = (q ->> 'renter_fee_bps')::integer,$n$);

-- Admin and Finance set either side's rate for a category or a lister (by id or email). An empty percent removes the
-- rate (the next level applies).
create or replace function app.d_commission_set(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v integer := case when nullif(btrim(coalesce(p ->> 'percent', '')), '') is null then null else round((p ->> 'percent')::numeric * 100)::integer end;
  v_side text := coalesce(nullif(p ->> 'side', ''), 'lister'); v_account uuid := app.uuid_of(p, 'account');
begin
  perform app.need_role('admin', 'finance');
  if v_side not in ('lister', 'renter') then raise exception 'Choose the renter fee or the lister commission.' using errcode = 'P0001'; end if;
  if v is not null and v not between 0 and 5000 then raise exception 'Use a rate from 0 to 50 percent.' using errcode = 'P0001'; end if;
  if v_account is null and nullif(btrim(coalesce(p ->> 'email', '')), '') is not null then
    select id into v_account from app.account where email = lower(btrim(p ->> 'email')) and lister_status <> 'none';
    if v_account is null then raise exception 'No lister has that email.' using errcode = 'P0001'; end if;
  end if;
  if nullif(p ->> 'category', '') is not null then
    if v_side = 'lister' then update app.category set commission_bps = v where id = p ->> 'category'; else update app.category set renter_fee_bps = v where id = p ->> 'category'; end if;
  elsif v_account is not null then
    if v_side = 'lister' then update app.account set commission_bps = v where id = v_account; else update app.account set renter_fee_bps = v where id = v_account; end if;
  else raise exception 'Choose a category or a lister.' using errcode = 'P0001'; end if;
  if not found then raise exception 'That was not found.' using errcode = 'P0001'; end if;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'fees.' || v_side, coalesce(p ->> 'category', v_account::text), jsonb_build_object('bps', v));
  perform app.live_bump(array['listings']);
  return jsonb_build_object('ok', true);
exception when invalid_text_representation or numeric_value_out_of_range then raise exception 'Use a rate from 0 to 50 percent.' using errcode = 'P0001';
end $$;
create or replace function app.d_rental_rules(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object(
    'closed', (select coalesce(jsonb_agg(to_jsonb(c) order by c.created_at), '[]'::jsonb) from app.closed_day c where c.account_id is null and c.listing_id is null),
    'tax', (select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]'::jsonb) from app.tax_rule t),
    'categories', (select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'commission_bps', commission_bps, 'renter_fee_bps', renter_fee_bps) order by sort) from app.category),
    'default_percent', app.setting_int('lister_commission_percent'), 'renter_default_percent', app.setting_int('renter_fee_percent'), 'commission_min_cents', app.setting_int('commission_min_cents'),
    'overrides', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'email', email, 'commission_bps', commission_bps, 'renter_fee_bps', renter_fee_bps) order by name), '[]'::jsonb)
                    from app.account where commission_bps is not null or renter_fee_bps is not null)) $$;

-- The lister sees both numbers on what they earn: the payout rows (their statement) and the two emails about money.
select pg_temp.patch_fn('app.lister_balance(uuid)'::regprocedure, $o$'earnings_cents', q.lister_earnings_cents,$o$,
  $n$'earnings_cents', q.lister_earnings_cents, 'rental_cents', q.subtotal_cents, 'commission_cents', coalesce(q.commission_cents, 0), 'start_date', q.start_date,$n$);
select pg_temp.patch_fn('app.api_tick_money(jsonb)'::regprocedure, $o$'lister_earnings_cents', r.lister_earnings_cents, 'currency', r.currency)))$o$,
  $n$'lister_earnings_cents', r.lister_earnings_cents, 'subtotal_cents', r.subtotal_cents, 'commission_cents', coalesce(r.commission_cents, 0), 'commission_bps', coalesce(r.commission_bps, 0), 'currency', r.currency)))$n$);
select pg_temp.patch_fn('app.api_tick_rentals(jsonb)'::regprocedure, $o$returning q.id, q.number, q.renter_id, q.lister_id, q.listing_id, q.lister_earnings_cents, q.currency loop$o$,
  $n$returning q.id, q.number, q.renter_id, q.lister_id, q.listing_id, q.lister_earnings_cents, q.currency, q.subtotal_cents, q.commission_cents loop$n$);
select pg_temp.patch_fn('app.api_tick_rentals(jsonb)'::regprocedure, $o$'number', r.number, 'lister_earnings_cents', r.lister_earnings_cents, 'currency', r.currency))$o$,
  $n$'number', r.number, 'lister_earnings_cents', r.lister_earnings_cents, 'subtotal_cents', r.subtotal_cents, 'commission_cents', coalesce(r.commission_cents, 0), 'currency', r.currency))$n$);

update app.setting set label = 'Default renter service fee, percent of the rental subtotal (a category or a lister may have its own on the Fees page)' where key = 'renter_fee_percent';
update app.setting set label = 'Default lister commission, percent of the rental subtotal (a category or a lister may have its own on the Fees page)' where key = 'lister_commission_percent';

update app.schema_marker set version = 33, applied_at = now();
