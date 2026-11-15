-- Sponsored listings, paid by the lister: featured placement by package (YP-29) and promoted listings paid per click
-- (YP-34). Both are always labelled "Sponsored" to renters. Listers pay by card or from a prepaid ad balance that they
-- top up by card; every paid extra is a purchase (one table for every lister purchase, also used by store plans and
-- lister plans) paid through a kit pay link, settled by the same pay page and webhook as rentals.
-- New builds (YORENT_PARITY YP-29, YP-34); no source row.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

insert into app.setting (key, value, label, grp, is_public) values
  ('sponsored_on', 'true', 'Listers may buy featured placement and promoted listings', 'sponsored', true),
  ('promo_min_cpc_cents', '25', 'Smallest bid per click for a promoted listing (cents)', 'sponsored', true),
  ('promo_max_cpc_cents', '500', 'Largest bid per click for a promoted listing (cents)', 'sponsored', true),
  ('promo_min_daily_cents', '200', 'Smallest daily spending cap for a promoted listing (cents)', 'sponsored', true),
  ('promo_slots', '2', 'Promoted listings shown above the results on a search or category page', 'sponsored', false),
  ('promo_click_window_minutes', '30', 'A repeat click by the same visitor on the same promoted listing within this many minutes is free', 'sponsored', false),
  ('ad_topup_min_cents', '1000', 'Smallest top-up of the ad balance (cents)', 'sponsored', true),
  ('featured_max_per_category', '6', 'Most featured listings shown first in one category page', 'sponsored', false);

-- ------------------------------------------------------------------ purchases: anything a lister pays Ajar for
create sequence app.purchase_number start 50001;
create table app.purchase (
  id          uuid primary key default gen_random_uuid(),
  number      text not null unique default 'AJP-' || nextval('app.purchase_number'),
  account_id  uuid not null references app.account (id) on delete cascade,
  kind        text not null check (kind in ('ad_topup', 'featured', 'store_plan', 'lister_plan')),
  title       text not null check (length(title) between 3 and 200),
  amount_cents integer not null check (amount_cents > 0),
  currency    text not null default 'CAD',
  detail      jsonb not null default '{}'::jsonb,
  status      text not null default 'open' check (status in ('open', 'paid', 'cancelled')),
  paid_with   text check (paid_with is null or paid_with in ('card', 'ad_balance', 'card_on_file', 'staff')),
  payment_id  uuid references app.payment (id),
  created_at  timestamptz not null default now(),
  paid_at     timestamptz,
  noticed_at  timestamptz
);
create index purchase_account on app.purchase (account_id, created_at desc);
create index purchase_payment on app.purchase (payment_id);
create index purchase_unnoticed on app.purchase (paid_at) where status = 'paid' and noticed_at is null;

-- ------------------------------------------------------------------ the ad balance (prepaid, topped up by card)
create table app.ad_ledger (
  id          uuid primary key default gen_random_uuid(),
  account_id  uuid not null references app.account (id) on delete cascade,
  kind        text not null check (kind in ('topup', 'featured', 'click', 'grant', 'refund')),
  amount_cents integer not null check (amount_cents <> 0),
  note        text check (note is null or length(note) <= 200),
  purchase_id uuid references app.purchase (id),
  staff_id    uuid references app.staff (id),
  created_at  timestamptz not null default now()
);
create index ad_ledger_account on app.ad_ledger (account_id, created_at desc);
create index ad_ledger_purchase on app.ad_ledger (purchase_id);
create index ad_ledger_staff on app.ad_ledger (staff_id);
create function app.ad_balance(p_account uuid) returns integer language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(sum(amount_cents), 0)::integer from app.ad_ledger where account_id = p_account $$;
-- The balance never goes below zero (DB rule).
create function app.ad_ledger_guard() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
begin
  perform pg_advisory_xact_lock(hashtext('ad:' || new.account_id::text));
  if new.amount_cents < 0 and app.ad_balance(new.account_id) + new.amount_cents < 0 then raise exception 'Your ad balance is too low. Top it up first.' using errcode = 'P0001'; end if;
  return new;
end $$;
create trigger ad_ledger_guard before insert on app.ad_ledger for each row execute function app.ad_ledger_guard();
create function app.ad_ledger_no_change() returns trigger language plpgsql set search_path = app, pg_temp as $$ begin raise exception 'The ad balance ledger cannot be changed.'; end $$;
create trigger ad_ledger_no_change before update or delete on app.ad_ledger for each row execute function app.ad_ledger_no_change();

-- ------------------------------------------------------------------ featured listings (YP-29)
create table app.feature_package (
  id          text primary key check (id ~ '^[a-z0-9-]{2,40}$'),
  name        text not null check (length(name) between 3 and 80),
  placement   text not null check (placement in ('category', 'home')),
  days        integer not null check (days between 1 and 365),
  price_cents integer not null check (price_cents >= 0),
  active      boolean not null default true,
  sort        integer not null default 0
);
insert into app.feature_package (id, name, placement, days, price_cents, sort) values
  ('category-7', 'Top of its category, 7 days', 'category', 7, 999, 10),
  ('category-30', 'Top of its category, 30 days', 'category', 30, 2999, 20),
  ('home-7', 'Home page and top of its category, 7 days', 'home', 7, 1999, 30),
  ('home-30', 'Home page and top of its category, 30 days', 'home', 30, 5999, 40);
create table app.listing_feature (
  id          uuid primary key default gen_random_uuid(),
  listing_id  uuid not null references app.listing (id) on delete cascade,
  account_id  uuid not null references app.account (id) on delete cascade,
  package_id  text references app.feature_package (id),
  placement   text not null check (placement in ('category', 'home')),
  starts_at   timestamptz,
  ends_at     timestamptz,
  status      text not null default 'waiting' check (status in ('waiting', 'active', 'ended', 'cancelled')),
  purchase_id uuid references app.purchase (id),
  granted_by  uuid references app.staff (id),
  created_at  timestamptz not null default now(),
  ended_noticed_at timestamptz
);
create index listing_feature_listing on app.listing_feature (listing_id);
create index listing_feature_account on app.listing_feature (account_id);
create index listing_feature_package on app.listing_feature (package_id);
create index listing_feature_purchase on app.listing_feature (purchase_id);
create index listing_feature_granted_by on app.listing_feature (granted_by);
create index listing_feature_live on app.listing_feature (ends_at) where status = 'active';
-- A listing is featured while a paid feature is active and in its dates (no job needed to end it on time).
create function app.featured_at(p_listing uuid, p_placement text default null) returns boolean language sql stable security definer set search_path = app, pg_temp as $$
  select exists (select 1 from app.listing_feature f where f.listing_id = p_listing and f.status = 'active' and now() >= f.starts_at and now() < f.ends_at
    and (p_placement is null or f.placement = p_placement or (p_placement = 'category' and f.placement = 'home'))) $$;

-- ------------------------------------------------------------------ promoted listings, paid per click (YP-34)
create table app.promo_campaign (
  id          uuid primary key default gen_random_uuid(),
  listing_id  uuid not null references app.listing (id) on delete cascade,
  account_id  uuid not null references app.account (id) on delete cascade,
  bid_cents   integer not null check (bid_cents > 0),
  daily_cap_cents integer not null check (daily_cap_cents > 0),
  budget_cents integer check (budget_cents is null or budget_cents > 0),
  spent_cents integer not null default 0 check (spent_cents >= 0),
  status      text not null default 'active' check (status in ('active', 'paused', 'out_of_budget', 'ended')),
  stopped_reason text,
  stop_noticed_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (listing_id)
);
create index promo_campaign_account on app.promo_campaign (account_id);
create index promo_campaign_live on app.promo_campaign (bid_cents desc) where status = 'active';
create table app.promo_day (
  campaign_id uuid not null references app.promo_campaign (id) on delete cascade,
  day         date not null,
  impressions integer not null default 0,
  clicks      integer not null default 0,
  free_clicks integer not null default 0,
  bot_hits    integer not null default 0,
  spend_cents integer not null default 0,
  primary key (campaign_id, day)
);
create table app.promo_click (
  id          bigint generated always as identity primary key,
  campaign_id uuid not null references app.promo_campaign (id) on delete cascade,
  visitor     text not null check (length(visitor) between 8 and 128),
  charged_cents integer not null default 0,
  at          timestamptz not null default now()
);
create index promo_click_seen on app.promo_click (campaign_id, visitor, at desc);
create function app.toronto_today() returns date language sql stable set search_path = app, pg_temp as $$ select (now() at time zone 'America/Toronto')::date $$;
create function app.promo_spent_today(p_campaign uuid) returns integer language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce((select spend_cents from app.promo_day where campaign_id = p_campaign and day = app.toronto_today()), 0) $$;
-- A campaign can be shown when it is active, its listing is live, today's cap and the total budget have room for one
-- more click, and the lister's ad balance covers one click.
create function app.promo_can_show(c app.promo_campaign) returns boolean language sql stable security definer set search_path = app, pg_temp as $$
  select c.status = 'active' and app.setting_bool('sponsored_on')
     and exists (select 1 from app.listing l where l.id = c.listing_id and l.status = 'published')
     and app.promo_spent_today(c.id) + c.bid_cents <= c.daily_cap_cents
     and (c.budget_cents is null or c.spent_cents + c.bid_cents <= c.budget_cents)
     and app.ad_balance(c.account_id) >= c.bid_cents $$;

-- ------------------------------------------------------------------ search: featured first, promoted slots on top
select pg_temp.patch_fn('app.listing_card(app.listing)'::regprocedure, $o$'condition', l.condition,$o$, $n$'condition', l.condition, 'featured', app.featured_at(l.id, 'category'),$n$);
-- Featured listings come first in the default order of a category or search page (up to the setting's number), then
-- the usual order. A featured listing carries "featured" on its card and the page labels it Sponsored.
select pg_temp.patch_fn('app.api_listing_search(jsonb)'::regprocedure,
  $o$row_number() over (order by case when v_sort = 'price_asc'$o$,
  $n$row_number() over (order by case when v_sort = 'newest' and app.featured_at((m.l).id, 'category') then 0 else 1 end, case when v_sort = 'price_asc'$n$);

-- The promoted slots for a page: the highest bids that can be shown and match the page (category, area, words),
-- never a listing already on the page. Counts one impression for each unless the server says the caller is a bot.
-- p: category, place, q, exclude (listing ids), bot
create function app.api_promo_serve(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_cat text := nullif(p ->> 'category', ''); v_place text := nullif(p ->> 'place', ''); v_q text := nullif(btrim(left(coalesce(p ->> 'q', ''), 80)), '');
  v_rows jsonb; v_bot boolean := coalesce((p ->> 'bot')::boolean, false);
begin
  if not app.setting_bool('sponsored_on') then return '[]'::jsonb; end if;
  with pick as (
    select c.id, c.listing_id from app.promo_campaign c join app.listing l on l.id = c.listing_id
     where c.status = 'active' and l.status = 'published' and (v_cat is null or l.category_id = v_cat) and (v_place is null or l.place_id = v_place)
       and (v_q is null or l.title ilike '%' || replace(replace(v_q, '%', ''), '_', '') || '%' or l.description ilike '%' || replace(replace(v_q, '%', ''), '_', '') || '%')
       and not (l.id::text = any (array(select jsonb_array_elements_text(coalesce(p -> 'exclude', '[]'::jsonb)))))
       and app.promo_can_show(c)
     order by c.bid_cents desc, random() limit greatest(coalesce(app.setting_int('promo_slots'), 2), 0)
  ), counted as (
    insert into app.promo_day as d (campaign_id, day, impressions, bot_hits) select id, app.toronto_today(), case when v_bot then 0 else 1 end, case when v_bot then 1 else 0 end from pick
      on conflict (campaign_id, day) do update set impressions = d.impressions + excluded.impressions, bot_hits = d.bot_hits + excluded.bot_hits returning 1
  )
  select coalesce(jsonb_agg(app.listing_card(l) || jsonb_build_object('promoted', pick.id)), '[]'::jsonb) into v_rows from pick join app.listing l on l.id = pick.listing_id where (select count(*) from counted) >= 0;
  return v_rows;
end $$;

-- A click on a promoted slot. p: campaign, visitor (a salted daily key from the server), bot, account_id (the signed-in
-- member, if any). Charged once per visitor within the window, never for a bot or the lister's own click; the charge
-- is the bid, cut to the room left today and in the budget; a campaign whose balance or budget runs out stops and the
-- lister is told once. Returns the listing's slug for the redirect.
create function app.api_promo_click(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare c app.promo_campaign; v_slug text; v_charge integer := 0; v_bot boolean := coalesce((p ->> 'bot')::boolean, false); v_visitor text := left(coalesce(p ->> 'visitor', ''), 128);
begin
  select * into c from app.promo_campaign where id = app.uuid_of(p, 'campaign') for update;
  if c.id is null then return null; end if;
  select slug into v_slug from app.listing where id = c.listing_id and status = 'published';
  if v_slug is null then return null; end if;
  if v_bot or length(v_visitor) < 8 then
    insert into app.promo_day as d (campaign_id, day, bot_hits) values (c.id, app.toronto_today(), 1) on conflict (campaign_id, day) do update set bot_hits = d.bot_hits + 1;
    return jsonb_build_object('slug', v_slug, 'charged', 0);
  end if;
  if app.uuid_of(p, 'account_id') is distinct from c.account_id and app.promo_can_show(c)
     and not exists (select 1 from app.promo_click k where k.campaign_id = c.id and k.visitor = v_visitor and k.at > now() - make_interval(mins => coalesce(app.setting_int('promo_click_window_minutes'), 30))) then
    v_charge := least(c.bid_cents, c.daily_cap_cents - app.promo_spent_today(c.id), coalesce(c.budget_cents - c.spent_cents, c.bid_cents), app.ad_balance(c.account_id));
  end if;
  insert into app.promo_click (campaign_id, visitor, charged_cents) values (c.id, v_visitor, greatest(v_charge, 0));
  insert into app.promo_day as d (campaign_id, day, clicks, free_clicks, spend_cents) values (c.id, app.toronto_today(), case when v_charge > 0 then 1 else 0 end, case when v_charge > 0 then 0 else 1 end, greatest(v_charge, 0))
    on conflict (campaign_id, day) do update set clicks = d.clicks + excluded.clicks, free_clicks = d.free_clicks + excluded.free_clicks, spend_cents = d.spend_cents + excluded.spend_cents;
  if v_charge > 0 then
    insert into app.ad_ledger (account_id, kind, amount_cents, note) values (c.account_id, 'click', -v_charge, 'Click on promoted listing');
    update app.promo_campaign set spent_cents = spent_cents + v_charge, updated_at = now() where id = c.id returning * into c;
  end if;
  -- out of money: stop showing, tell the lister once (the tick sends the notice)
  if c.budget_cents is not null and c.spent_cents + c.bid_cents > c.budget_cents then
    update app.promo_campaign set status = 'out_of_budget', stopped_reason = 'budget', stop_noticed_at = null, updated_at = now() where id = c.id and status = 'active';
  elsif app.ad_balance(c.account_id) < c.bid_cents then
    update app.promo_campaign set status = 'out_of_budget', stopped_reason = 'balance', stop_noticed_at = null, updated_at = now() where id = c.id and status = 'active';
  end if;
  return jsonb_build_object('slug', v_slug, 'charged', greatest(v_charge, 0));
end $$;

-- ------------------------------------------------------------------ the lister's side
create function app.purchase_json(u app.purchase) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('id', u.id, 'number', u.number, 'kind', u.kind, 'title', u.title, 'amount_cents', u.amount_cents, 'currency', u.currency, 'status', u.status, 'paid_with', u.paid_with, 'created_at', u.created_at, 'paid_at', u.paid_at) $$;
create function app.api_sponsored_mine(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object(
    'on', app.setting_bool('sponsored_on'), 'balance_cents', app.ad_balance(a.id), 'topup_min_cents', app.setting_int('ad_topup_min_cents'),
    'min_cpc_cents', app.setting_int('promo_min_cpc_cents'), 'max_cpc_cents', app.setting_int('promo_max_cpc_cents'), 'min_daily_cents', app.setting_int('promo_min_daily_cents'),
    'packages', (select coalesce(jsonb_agg(to_jsonb(k) order by k.sort), '[]'::jsonb) from app.feature_package k where k.active),
    'listings', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'title', l.title, 'slug', l.slug, 'featured', app.featured_at(l.id), 'home', app.featured_at(l.id, 'home')) order by l.title), '[]'::jsonb)
                   from app.listing l where l.account_id = a.id and l.status = 'published'),
    'features', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'title', l.title, 'placement', f.placement, 'starts_at', f.starts_at, 'ends_at', f.ends_at,
                   'status', case when f.status = 'active' and now() >= f.ends_at then 'ended' else f.status end) order by f.created_at desc), '[]'::jsonb)
                   from app.listing_feature f join app.listing l on l.id = f.listing_id where f.account_id = a.id and f.status <> 'cancelled'),
    'campaigns', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'listing_id', c.listing_id, 'title', l.title, 'bid_cents', c.bid_cents, 'daily_cap_cents', c.daily_cap_cents, 'budget_cents', c.budget_cents,
                   'spent_cents', c.spent_cents, 'status', c.status, 'stopped_reason', c.stopped_reason, 'today_cents', app.promo_spent_today(c.id),
                   'impressions', (select coalesce(sum(impressions), 0) from app.promo_day where campaign_id = c.id and day > app.toronto_today() - 30),
                   'clicks', (select coalesce(sum(clicks), 0) from app.promo_day where campaign_id = c.id and day > app.toronto_today() - 30),
                   'spend_30_cents', (select coalesce(sum(spend_cents), 0) from app.promo_day where campaign_id = c.id and day > app.toronto_today() - 30),
                   'days', (select coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'impressions', d.impressions, 'clicks', d.clicks, 'spend_cents', d.spend_cents) order by d.day desc), '[]'::jsonb)
                              from app.promo_day d where d.campaign_id = c.id and d.day > app.toronto_today() - 30)) order by c.created_at desc), '[]'::jsonb)
                   from app.promo_campaign c join app.listing l on l.id = c.listing_id where c.account_id = a.id and c.status <> 'ended'),
    'ledger', (select coalesce(jsonb_agg(jsonb_build_object('at', g.created_at, 'kind', g.kind, 'amount_cents', g.amount_cents, 'note', g.note) order by g.created_at desc), '[]'::jsonb)
                 from (select * from app.ad_ledger where account_id = a.id and kind <> 'click' order by created_at desc limit 50) g),
    'purchases', (select coalesce(jsonb_agg(app.purchase_json(u) order by u.created_at desc), '[]'::jsonb) from (select * from app.purchase where account_id = a.id and status = 'paid' order by created_at desc limit 50) u))
  from app.account a where a.id = app.uuid_of(p, 'account_id') $$;

-- Start a purchase. p: account_id, kind (ad_topup | featured), amount (top-up, dollars), listing_id and package
-- (featured), pay (card | ad_balance), token_sha256 (card). Featured from the balance is paid at once; a card
-- purchase returns the pay link facts for the server (it creates the card intent).
create function app.api_purchase_begin(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare a app.account; u app.purchase; k app.feature_package; l app.listing; v_amount integer; v_title text; v_detail jsonb := '{}'::jsonb; v_pay text := coalesce(p ->> 'pay', 'card'); v_req uuid;
begin
  select * into a from app.account where id = app.uuid_of(p, 'account_id');
  if a.id is null or a.suspended_at is not null then raise exception 'Sign in to continue.' using errcode = 'P0001'; end if;
  if not app.setting_bool('sponsored_on') and p ->> 'kind' in ('ad_topup', 'featured') then raise exception 'Sponsored listings are switched off right now.' using errcode = 'P0001'; end if;
  if p ->> 'kind' = 'ad_topup' then
    v_amount := round(coalesce(nullif(p ->> 'amount', ''), '0')::numeric * 100)::integer;
    if v_amount < coalesce(app.setting_int('ad_topup_min_cents'), 1000) then raise exception 'The smallest top-up is $%.', to_char(coalesce(app.setting_int('ad_topup_min_cents'), 1000) / 100.0, 'FM9999990.00') using errcode = 'P0001'; end if;
    if v_amount > 500000 then raise exception 'Top up at most $5,000 at a time.' using errcode = 'P0001'; end if;
    v_title := 'Ad balance top-up'; v_pay := 'card';
  elsif p ->> 'kind' = 'featured' then
    select * into k from app.feature_package where id = p ->> 'package' and active;
    if k.id is null then raise exception 'Choose a featured package.' using errcode = 'P0001'; end if;
    select * into l from app.listing where id = app.uuid_of(p, 'listing_id') and account_id = a.id;
    if l.id is null or l.status <> 'published' then raise exception 'Choose one of your live listings.' using errcode = 'P0001'; end if;
    v_amount := k.price_cents; v_title := 'Featured: ' || left(l.title, 120) || ' (' || k.name || ')';
    v_detail := jsonb_build_object('listing_id', l.id, 'package', k.id, 'placement', k.placement, 'days', k.days);
  else raise exception 'That cannot be bought here.' using errcode = 'P0001'; end if;
  if v_pay not in ('card', 'ad_balance') then raise exception 'Choose how to pay.' using errcode = 'P0001'; end if;
  insert into app.purchase (account_id, kind, title, amount_cents, detail) values (a.id, p ->> 'kind', v_title, greatest(v_amount, 1), v_detail) returning * into u;
  if v_amount = 0 or v_pay = 'ad_balance' then
    if v_amount > 0 then insert into app.ad_ledger (account_id, kind, amount_cents, note, purchase_id) values (a.id, 'featured', -v_amount, left(v_title, 200), u.id); end if;
    perform app.purchase_settle(u.id, 'ad_balance', null);
    return jsonb_build_object('paid', true, 'number', u.number);
  end if;
  if coalesce(p ->> 'token_sha256', '') !~ '^[0-9a-f]{64}$' then raise exception 'That did not work. Try again.' using errcode = 'P0001'; end if;
  insert into app.payment_request (token_sha256, reference, party_id, kind, amount_cents, reason, expires_at)
    values (p ->> 'token_sha256', u.number, a.id, 'charge', u.amount_cents, left(u.title, 300), now() + interval '2 hours') returning id into v_req;
  return jsonb_build_object('paid', false, 'payreq_id', v_req, 'reference', u.number, 'amount_cents', u.amount_cents, 'currency', lower(u.currency), 'title', u.title,
    'party', jsonb_build_object('id', a.id, 'email', a.email, 'name', a.name), 'customer_id', (select customer_id from app.payment_customer where party_id = a.id));
end $$;

-- A purchase is paid: its effect happens here, once (the pay page, the webhook and the balance all end here).
create function app.purchase_settle(p_id uuid, p_with text, p_payment uuid) returns void language plpgsql security definer set search_path = app, pg_temp as $$
declare u app.purchase; v_start timestamptz;
begin
  update app.purchase set status = 'paid', paid_at = now(), paid_with = p_with, payment_id = p_payment where id = p_id and status = 'open' returning * into u;
  if u.id is null then return; end if;
  if u.kind = 'ad_topup' then
    insert into app.ad_ledger (account_id, kind, amount_cents, note, purchase_id) values (u.account_id, 'topup', u.amount_cents, 'Top-up ' || u.number, u.id);
    -- money again: campaigns stopped for the balance start again
    update app.promo_campaign set status = 'active', stopped_reason = null, updated_at = now() where account_id = u.account_id and status = 'out_of_budget' and stopped_reason = 'balance';
  elsif u.kind = 'featured' then
    -- a second feature of the same listing starts when the current one ends
    select greatest(now(), coalesce(max(ends_at), now())) into v_start from app.listing_feature where listing_id = (u.detail ->> 'listing_id')::uuid and status = 'active' and ends_at > now();
    insert into app.listing_feature (listing_id, account_id, package_id, placement, starts_at, ends_at, status, purchase_id)
      values ((u.detail ->> 'listing_id')::uuid, u.account_id, u.detail ->> 'package', u.detail ->> 'placement', v_start, v_start + make_interval(days => (u.detail ->> 'days')::integer), 'active', u.id);
    perform app.live_bump(array['listings']);
  end if;
  perform app.act('money', u.title || ' paid (' || u.number || ')', '/staff/sponsored', 'purchase', 'purchase', u.id::text);
end $$;
create function app.purchase_paid() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if new.status = 'paid' and old.status is distinct from 'paid' and new.kind = 'charge' and new.reference like 'AJP-%' then
    perform app.purchase_settle(u.id, 'card', new.payment_id) from app.purchase u where u.number = new.reference;
  end if;
  return new;
end $$;
create trigger payment_request_purchase_paid after update of status on app.payment_request for each row execute function app.purchase_paid();

-- What the pay page shows for a purchase link.
create function app.api_purchase_view(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select app.purchase_json(u) || jsonb_build_object('account_id', u.account_id) from app.payment_request f join app.purchase u on u.number = f.reference where f.token_sha256 = p ->> 'token_sha256' $$;

-- Promoted listing: create or change (p: account_id, listing_id, bid, daily_cap, budget (empty: none)), pause, resume, end.
create function app.api_promo_save(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare l app.listing; c app.promo_campaign; v_bid integer; v_cap integer; v_budget integer; v_what text := coalesce(p ->> 'what', 'save');
begin
  if v_what in ('pause', 'resume', 'end') then
    select * into c from app.promo_campaign where id = app.uuid_of(p, 'id') and account_id = app.uuid_of(p, 'account_id') for update;
    if c.id is null then raise exception 'That promotion was not found.' using errcode = 'P0001'; end if;
    if v_what = 'resume' and app.ad_balance(c.account_id) < c.bid_cents then raise exception 'Top up your ad balance first: it must cover at least one click.' using errcode = 'P0001'; end if;
    if v_what = 'resume' and c.budget_cents is not null and c.spent_cents + c.bid_cents > c.budget_cents then raise exception 'The total budget is used up. Raise it to start again.' using errcode = 'P0001'; end if;
    update app.promo_campaign set status = case v_what when 'pause' then 'paused' when 'resume' then 'active' else 'ended' end, stopped_reason = case when v_what = 'pause' then 'paused' end, updated_at = now() where id = c.id;
    return jsonb_build_object('ok', true);
  end if;
  if not app.setting_bool('sponsored_on') then raise exception 'Sponsored listings are switched off right now.' using errcode = 'P0001'; end if;
  select * into l from app.listing where id = app.uuid_of(p, 'listing_id') and account_id = app.uuid_of(p, 'account_id');
  if l.id is null or l.status <> 'published' then raise exception 'Choose one of your live listings.' using errcode = 'P0001'; end if;
  v_bid := round(nullif(p ->> 'bid', '')::numeric * 100)::integer; v_cap := round(nullif(p ->> 'daily_cap', '')::numeric * 100)::integer; v_budget := round(nullif(btrim(coalesce(p ->> 'budget', '')), '')::numeric * 100)::integer;
  if v_bid is null or v_bid < app.setting_int('promo_min_cpc_cents') or v_bid > app.setting_int('promo_max_cpc_cents') then
    raise exception 'Bid between $% and $% per click.', to_char(app.setting_int('promo_min_cpc_cents') / 100.0, 'FM990.00'), to_char(app.setting_int('promo_max_cpc_cents') / 100.0, 'FM990.00') using errcode = 'P0001'; end if;
  if v_cap is null or v_cap < greatest(app.setting_int('promo_min_daily_cents'), v_bid) then raise exception 'The daily cap must be at least $% and at least one click.', to_char(app.setting_int('promo_min_daily_cents') / 100.0, 'FM990.00') using errcode = 'P0001'; end if;
  if v_budget is not null and v_budget < v_bid then raise exception 'The total budget must cover at least one click.' using errcode = 'P0001'; end if;
  insert into app.promo_campaign (listing_id, account_id, bid_cents, daily_cap_cents, budget_cents) values (l.id, l.account_id, v_bid, v_cap, v_budget)
    on conflict (listing_id) do update set bid_cents = excluded.bid_cents, daily_cap_cents = excluded.daily_cap_cents, budget_cents = excluded.budget_cents,
      status = case when app.promo_campaign.status = 'paused' then 'paused' else 'active' end, stopped_reason = null, updated_at = now()
    returning * into c;
  return jsonb_build_object('ok', true, 'id', c.id, 'showing', app.promo_can_show(c));
exception when invalid_text_representation then raise exception 'Use amounts like 0.50 or 10.' using errcode = 'P0001';
end $$;

-- ------------------------------------------------------------------ the tick: notices once each
create function app.api_tick_sponsored(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v jsonb := '[]'::jsonb; r record;
begin
  for r in update app.purchase u set noticed_at = now() where u.status = 'paid' and u.noticed_at is null and u.kind in ('ad_topup', 'featured') returning u.* loop
    v := v || (select jsonb_build_object('code', case r.kind when 'ad_topup' then 'lister_ad_topup_receipt' else 'lister_featured_receipt' end, 'to', jsonb_build_array(a.email),
      'data', jsonb_build_object('first', app.first_name(a.name), 'number', r.number, 'title', r.title, 'amount_cents', r.amount_cents, 'currency', r.currency, 'paid_with', r.paid_with,
        'balance_cents', app.ad_balance(a.id), 'ends_at', (select max(ends_at) from app.listing_feature where purchase_id = r.id))) from app.account a where a.id = r.account_id);
  end loop;
  for r in update app.listing_feature f set status = 'ended', ended_noticed_at = now() where f.status = 'active' and f.ends_at <= now() returning f.* loop
    v := v || (select jsonb_build_object('code', 'lister_feature_ended', 'to', jsonb_build_array(a.email), 'data', jsonb_build_object('first', app.first_name(a.name), 'title', l.title, 'placement', r.placement))
      from app.account a, app.listing l where a.id = r.account_id and l.id = r.listing_id);
  end loop;
  for r in update app.promo_campaign c set stop_noticed_at = now() where c.status = 'out_of_budget' and c.stop_noticed_at is null returning c.* loop
    v := v || (select jsonb_build_object('code', 'lister_promo_stopped', 'to', jsonb_build_array(a.email), 'data', jsonb_build_object('first', app.first_name(a.name), 'title', l.title, 'reason', r.stopped_reason,
      'balance_cents', app.ad_balance(a.id), 'spent_cents', r.spent_cents)) from app.account a, app.listing l where a.id = r.account_id and l.id = r.listing_id);
  end loop;
  -- campaigns of a listing that is no longer live end; clicks older than 90 days are dropped (the day totals stay)
  update app.promo_campaign c set status = 'ended', updated_at = now() where c.status <> 'ended' and not exists (select 1 from app.listing l where l.id = c.listing_id and l.status in ('published', 'paused'));
  delete from app.promo_click where at < now() - interval '90 days';
  return jsonb_build_object('notices', v);
end $$;

-- ------------------------------------------------------------------ staff: report, packages, credit, stop
create function app.d_sponsored(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object(
    'packages', (select coalesce(jsonb_agg(to_jsonb(k) order by k.sort), '[]'::jsonb) from app.feature_package k),
    'revenue_30_cents', (select coalesce(sum(amount_cents), 0) from app.purchase where status = 'paid' and kind = 'featured' and paid_with <> 'staff' and paid_at > now() - interval '30 days')
                        + (select coalesce(-sum(amount_cents), 0) from app.ad_ledger where kind = 'click' and created_at > now() - interval '30 days'),
    'balances_cents', (select coalesce(sum(amount_cents), 0) from app.ad_ledger),
    'features', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'title', l.title, 'slug', l.slug, 'lister', a.name, 'placement', f.placement, 'starts_at', f.starts_at, 'ends_at', f.ends_at, 'granted', f.granted_by is not null) order by f.ends_at), '[]'::jsonb)
                   from app.listing_feature f join app.listing l on l.id = f.listing_id join app.account a on a.id = f.account_id where f.status = 'active' and f.ends_at > now()),
    'campaigns', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'title', l.title, 'slug', l.slug, 'lister', a.name, 'bid_cents', c.bid_cents, 'daily_cap_cents', c.daily_cap_cents, 'budget_cents', c.budget_cents,
                   'spent_cents', c.spent_cents, 'status', c.status, 'balance_cents', app.ad_balance(c.account_id),
                   'impressions', (select coalesce(sum(impressions), 0) from app.promo_day where campaign_id = c.id and day > app.toronto_today() - 30),
                   'clicks', (select coalesce(sum(clicks), 0) from app.promo_day where campaign_id = c.id and day > app.toronto_today() - 30),
                   'bot_hits', (select coalesce(sum(bot_hits), 0) from app.promo_day where campaign_id = c.id and day > app.toronto_today() - 30)) order by c.updated_at desc), '[]'::jsonb)
                   from app.promo_campaign c join app.listing l on l.id = c.listing_id join app.account a on a.id = c.account_id where c.status <> 'ended')) $$;
create function app.d_feature_package_set(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  perform app.need_role('admin');
  insert into app.feature_package (id, name, placement, days, price_cents, active, sort) values (p ->> 'id', p ->> 'name', p ->> 'placement', (p ->> 'days')::integer, round((p ->> 'price')::numeric * 100)::integer, coalesce((p ->> 'active')::boolean, true), coalesce((p ->> 'sort')::integer, 100))
    on conflict (id) do update set name = excluded.name, placement = excluded.placement, days = excluded.days, price_cents = excluded.price_cents, active = excluded.active;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'sponsored.package', p ->> 'id', p);
  return jsonb_build_object('ok', true);
exception when check_violation or not_null_violation or invalid_text_representation then raise exception 'Give the package a name, a placement, days from 1 to 365 and a price.' using errcode = 'P0001';
end $$;
-- Admin or Finance add ad credit (a goodwill credit or a refund of clicks) to a lister's balance, by email.
create function app.d_ad_credit(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_account uuid; v integer := round(coalesce(nullif(p ->> 'amount', ''), '0')::numeric * 100)::integer;
begin
  perform app.need_role('admin', 'finance');
  select id into v_account from app.account where email = lower(btrim(coalesce(p ->> 'email', '')));
  if v_account is null then raise exception 'No member has that email.' using errcode = 'P0001'; end if;
  if v = 0 or abs(v) > 100000 then raise exception 'Enter an amount up to $1,000.' using errcode = 'P0001'; end if;
  if length(btrim(coalesce(p ->> 'note', ''))) < 3 then raise exception 'Write why.' using errcode = 'P0001'; end if;
  insert into app.ad_ledger (account_id, kind, amount_cents, note, staff_id) values (v_account, case when v > 0 then 'grant' else 'refund' end, v, left(btrim(p ->> 'note'), 200), app.me());
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'sponsored.credit', v_account::text, jsonb_build_object('cents', v));
  return jsonb_build_object('ok', true, 'balance_cents', app.ad_balance(v_account));
exception when invalid_text_representation then raise exception 'Enter an amount like 25 or 25.50.' using errcode = 'P0001';
end $$;
-- Trust and Safety or Admin stop a sponsored placement that breaks the rules (the lister keeps unused credit).
create function app.d_sponsored_stop(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  perform app.need_role('admin', 'trust_safety');
  if p ->> 'what' = 'feature' then update app.listing_feature set status = 'cancelled' where id = app.uuid_of(p, 'id') and status = 'active';
  else update app.promo_campaign set status = 'paused', stopped_reason = 'staff', updated_at = now() where id = app.uuid_of(p, 'id'); end if;
  if not found then raise exception 'That was not found.' using errcode = 'P0001'; end if;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'sponsored.stop', p ->> 'id', jsonb_build_object('what', p ->> 'what'));
  perform app.live_bump(array['listings']);
  return jsonb_build_object('ok', true);
end $$;
-- Admin features a listing for free (a launch push or a make-good), audited.
create function app.d_feature_grant(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare l app.listing; v_days integer := coalesce(nullif(p ->> 'days', '')::integer, 7);
begin
  perform app.need_role('admin', 'marketing');
  select * into l from app.listing where slug = btrim(coalesce(p ->> 'slug', '')) and status = 'published';
  if l.id is null then raise exception 'No live listing has that address.' using errcode = 'P0001'; end if;
  if v_days not between 1 and 90 then raise exception 'Choose 1 to 90 days.' using errcode = 'P0001'; end if;
  insert into app.listing_feature (listing_id, account_id, placement, starts_at, ends_at, status, granted_by) values (l.id, l.account_id, coalesce(nullif(p ->> 'placement', ''), 'category'), now(), now() + make_interval(days => v_days), 'active', app.me());
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'sponsored.grant', l.id::text, jsonb_build_object('days', v_days));
  perform app.live_bump(array['listings']);
  return jsonb_build_object('ok', true);
end $$;
-- the home page rail: listings featured on the home page, newest feature first
create function app.api_featured_home(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(app.listing_card(l) order by f.starts_at desc), '[]'::jsonb) from (select distinct on (listing_id) * from app.listing_feature where status = 'active' and placement = 'home' and now() >= starts_at and now() < ends_at order by listing_id, starts_at desc) f
    join app.listing l on l.id = f.listing_id where l.status = 'published' and app.setting_bool('sponsored_on') $$;

select pg_temp.patch_fn('app.act_as_guard(text, jsonb)'::regprocedure, $o$'pay_begin', 'withdraw',$o$, $n$'pay_begin', 'purchase_begin', 'promo_save', 'withdraw',$n$);

insert into app.api_allow (name) select unnest(array['promo_serve', 'promo_click', 'sponsored_mine', 'purchase_begin', 'purchase_view', 'promo_save', 'tick_sponsored', 'featured_home']);
insert into app.door_allow (call, name) values ('staff_read', 'sponsored'), ('admin_do', 'feature_package_set'), ('staff_do', 'ad_credit'), ('staff_do', 'sponsored_stop'), ('staff_do', 'feature_grant');
select app.posture(array['purchase', 'ad_ledger', 'feature_package', 'listing_feature', 'promo_campaign', 'promo_day', 'promo_click']);
update app.schema_marker set version = 35, applied_at = now();
