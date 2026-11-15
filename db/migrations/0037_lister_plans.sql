-- Lister plans (YP-23): Free, Plus and Pro, each with a monthly price, a listing limit, a commission discount and
-- featured days each month. Paid by card, renewed from the card on file (the monthly plans of 0036). A lapsed plan
-- downgrades gently: every listing stays live, only new listings beyond the free limit, the discount and the featured
-- days stop. Admin edits the plans and can give one by hand with an end date. New build (YORENT_PARITY YP-23).

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

create table app.lister_package (
  id            text primary key check (id ~ '^[a-z]{2,20}$'),
  name          text not null check (length(name) between 2 and 40),
  blurb         text not null default '' check (length(blurb) <= 200),
  price_cents   integer not null check (price_cents >= 0),
  listing_limit integer check (listing_limit is null or listing_limit between 1 and 100000),
  commission_off_bps integer not null default 0 check (commission_off_bps between 0 and 5000),
  featured_days integer not null default 0 check (featured_days between 0 and 365),
  active        boolean not null default true,
  sort          integer not null default 0
);
insert into app.lister_package (id, name, blurb, price_cents, listing_limit, commission_off_bps, featured_days, sort) values
  ('free', 'Free', 'List up to 10 items and pay commission only when you earn.', 0, 10, 0, 0, 10),
  ('plus', 'Plus', 'Up to 50 items, 2 points off your commission and 7 featured days a month.', 1900, 50, 200, 7, 20),
  ('pro', 'Pro', 'No item limit, 4 points off your commission and 21 featured days a month.', 4900, null, 400, 21, 30);
alter table app.listing_feature add column plan_days integer check (plan_days is null or plan_days > 0);

-- The lister's plan now: the paid plan that is live, else Free.
create function app.lister_plan(p_account uuid) returns app.lister_package language sql stable security definer set search_path = app, pg_temp as $$
  select k.* from app.lister_package k
   where k.id = coalesce((select substr(s.product, 8) from app.subscription s where s.account_id = p_account and s.product like 'lister\_%' and s.status <> 'ended'
                            and app.plan_live(p_account, s.product) limit 1), 'free') $$;
create function app.plan_featured_left(p_account uuid) returns integer language sql stable security definer set search_path = app, pg_temp as $$
  select greatest(coalesce((app.lister_plan(p_account)).featured_days, 0) - coalesce((select sum(f.plan_days) from app.listing_feature f where f.account_id = p_account and f.plan_days is not null
    and f.created_at > coalesce((select s.period_end - interval '1 month' from app.subscription s where s.account_id = p_account and s.product like 'lister\_%' and s.status <> 'ended' limit 1), now())), 0), 0)::integer $$;

-- the commission discount of the plan, from the next quote
select pg_temp.patch_fn('app.commission_bps_for(uuid, text)'::regprocedure,
  $o$select coalesce((select commission_bps from app.account where id = p_lister), (select commission_bps from app.category where id = p_category), app.setting_int('lister_commission_percent') * 100)$o$,
  $n$select greatest(coalesce((select commission_bps from app.account where id = p_lister), (select commission_bps from app.category where id = p_category), app.setting_int('lister_commission_percent') * 100)
    - coalesce((app.lister_plan(p_lister)).commission_off_bps, 0), 0)$n$);

-- the listing limit: a new listing beyond the plan's limit is refused; existing listings are never touched
create function app.listing_limit_check() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
declare k app.lister_package := app.lister_plan(new.account_id);
begin
  if k.listing_limit is not null and (select count(*) from app.listing where account_id = new.account_id and status <> 'archived') >= k.listing_limit then
    raise exception 'Your % plan holds % listings. Choose a bigger plan in My plan, or archive a listing first.', k.name, k.listing_limit using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger listing_limit before insert on app.listing for each row execute function app.listing_limit_check();

-- featured days of the plan, used like a package (p: account_id, kind featured, listing_id, days, pay 'plan')
select pg_temp.patch_fn('app.api_purchase_begin(jsonb)'::regprocedure, $o$  if p ->> 'kind' = 'ad_topup' then$o$,
  $n$  if p ->> 'kind' = 'featured' and p ->> 'pay' = 'plan' then
    select * into l from app.listing where id = app.uuid_of(p, 'listing_id') and account_id = a.id;
    if l.id is null or l.status <> 'published' then raise exception 'Choose one of your live listings.' using errcode = 'P0001'; end if;
    v_amount := coalesce(nullif(p ->> 'days', '')::integer, 7);
    if v_amount < 1 or v_amount > app.plan_featured_left(a.id) then raise exception 'Your plan has % featured days left this month.', app.plan_featured_left(a.id) using errcode = 'P0001'; end if;
    insert into app.listing_feature (listing_id, account_id, placement, starts_at, ends_at, status, plan_days)
      select l.id, a.id, 'category', st, st + make_interval(days => v_amount), 'active', v_amount
        from (select greatest(now(), coalesce(max(ends_at), now())) st from app.listing_feature where listing_id = l.id and status = 'active' and ends_at > now()) x;
    perform app.live_bump(array['listings']);
    return jsonb_build_object('paid', true, 'number', null);
  end if;
  if p ->> 'kind' = 'ad_topup' then$n$);
-- a lister plan is bought like the store plan
select pg_temp.patch_fn('app.api_purchase_begin(jsonb)'::regprocedure, $o$  else raise exception 'That cannot be bought here.' using errcode = 'P0001'; end if;$o$,
  $n$  elsif p ->> 'kind' = 'lister_plan' then
    if a.lister_status <> 'approved' then raise exception 'Plans are for approved listers.' using errcode = 'P0001'; end if;
    v_amount := (select price_cents from app.lister_package where id = p ->> 'package' and active and price_cents > 0);
    if v_amount is null then raise exception 'Choose Plus or Pro.' using errcode = 'P0001'; end if;
    if app.plan_live(a.id, 'lister_' || (p ->> 'package')) and not exists (select 1 from app.subscription where account_id = a.id and product = 'lister_' || (p ->> 'package') and status = 'past_due') then
      raise exception 'You are on this plan already.' using errcode = 'P0001'; end if;
    v_title := (select name || ' plan, one month' from app.lister_package where id = p ->> 'package'); v_pay := 'card';
    v_detail := jsonb_build_object('product', 'lister_' || (p ->> 'package'));
  else raise exception 'That cannot be bought here.' using errcode = 'P0001'; end if;$n$);
select pg_temp.patch_fn('app.d_plan_grant(jsonb)'::regprocedure, $o$if coalesce(p ->> 'product', '') <> 'store_domain' then$o$,
  $n$if coalesce(p ->> 'product', '') <> 'store_domain' and not exists (select 1 from app.lister_package where 'lister_' || id = p ->> 'product' and price_cents > 0) then$n$);

create function app.api_plan_mine(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('approved', a.lister_status = 'approved', 'current', to_jsonb(app.lister_plan(a.id)), 'featured_left', app.plan_featured_left(a.id),
    'listings', (select count(*) from app.listing where account_id = a.id and status <> 'archived'),
    'packages', (select coalesce(jsonb_agg(to_jsonb(k) order by k.sort), '[]'::jsonb) from app.lister_package k where k.active),
    'plan', (select jsonb_build_object('product', x.product, 'status', x.status, 'period_end', x.period_end, 'cancel_at_period_end', x.cancel_at_period_end, 'price_cents', x.price_cents, 'granted', x.granted_by is not null)
               from app.subscription x where x.account_id = a.id and x.product like 'lister\_%' and x.status <> 'ended' limit 1),
    'live_listings', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'title', l.title) order by l.title), '[]'::jsonb) from app.listing l where l.account_id = a.id and l.status = 'published'),
    'card', (select jsonb_build_object('brand', c.card_brand, 'last4', c.card_last4) from app.payment_customer c where c.party_id = a.id and c.method_id is not null))
  from app.account a where a.id = app.uuid_of(p, 'account_id') $$;

create function app.d_plans(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('packages', (select coalesce(jsonb_agg(to_jsonb(k) order by k.sort), '[]'::jsonb) from app.lister_package k),
    'subscribers', (select coalesce(jsonb_agg(jsonb_build_object('name', a.name, 'email', a.email, 'product', s.product, 'status', s.status, 'period_end', s.period_end, 'cancel', s.cancel_at_period_end, 'granted', s.granted_by is not null) order by s.created_at desc), '[]'::jsonb)
                      from app.subscription s join app.account a on a.id = s.account_id where s.status <> 'ended'),
    'mrr_cents', (select coalesce(sum(price_cents), 0) from app.subscription where status = 'active' and not cancel_at_period_end)) $$;
create function app.d_lister_package_set(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  perform app.need_role('admin');
  update app.lister_package set name = coalesce(nullif(btrim(p ->> 'name'), ''), name), blurb = coalesce(p ->> 'blurb', blurb), price_cents = round((p ->> 'price')::numeric * 100)::integer,
      listing_limit = nullif(p ->> 'listing_limit', '')::integer, commission_off_bps = round(coalesce(nullif(p ->> 'commission_off', ''), '0')::numeric * 100)::integer,
      featured_days = coalesce(nullif(p ->> 'featured_days', '')::integer, 0), active = coalesce((p ->> 'active')::boolean, active)
   where id = p ->> 'id';
  if not found then raise exception 'That plan was not found.' using errcode = 'P0001'; end if;
  if p ->> 'id' = 'free' and (select price_cents from app.lister_package where id = 'free') <> 0 then raise exception 'The Free plan stays free.' using errcode = 'P0001'; end if;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'plans.package', p ->> 'id', p);
  return jsonb_build_object('ok', true);
exception when check_violation or invalid_text_representation then raise exception 'Check the price, the limit, the points off (0 to 50) and the featured days.' using errcode = 'P0001';
end $$;

insert into app.api_allow (name) values ('plan_mine');
insert into app.door_allow (call, name) values ('staff_read', 'plans'), ('admin_do', 'lister_package_set');
select app.posture(array['lister_package']);
update app.schema_marker set version = 37, applied_at = now();
