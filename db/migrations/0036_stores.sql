-- White-label stores for rental business owners (owner, 2026-11-15). A lister turns their shop page into their own
-- store: their name, logo and colour, free on <handle>.ajar.rent, or on their own domain with a monthly plan (paid by
-- card through the kit payments, renewed from the card on file). Their own domain is served (and given a certificate
-- by Caddy on-demand TLS through /internal/tls-allowed) only once its DNS is verified and while the plan is paid;
-- cancelling or a renewal that fails past the grace days puts the store back on its subdomain. A store shows only the
-- lister's own items and never names Ajar. Monthly plans (this one, and the lister plans of YP-23) share one table.
-- New build; follows the white-label patterns of the platform's other businesses (partner sites, print shop stores).

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

insert into app.setting (key, value, label, grp, is_public) values
  ('stores_on', 'true', 'Listers may open their own store on a subdomain', 'stores', true),
  ('store_root', '"ajar.rent"', 'The domain stores live under as <name>.<root>', 'stores', false),
  ('store_cname_target', '"stores.ajar.rent"', 'Where a store owner points their own domain (CNAME)', 'stores', true),
  ('store_domain_price_cents', '1500', 'Monthly price of a store on its own domain (cents)', 'stores', true),
  ('plan_grace_days', '7', 'Days a monthly plan keeps working after a renewal fails', 'plans', true),
  ('plan_retry_hours', '24', 'Hours between tries of a failed renewal', 'plans', false);

alter table app.shop
  add column store_on boolean not null default false,
  add column color text not null default '#1F5F4A' check (color ~ '^#[0-9a-fA-F]{6}$'),
  add column tagline text check (tagline is null or length(tagline) <= 160),
  add column custom_domain text unique check (custom_domain is null or custom_domain ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$'),
  add column domain_status text not null default 'none' check (domain_status in ('none', 'pending', 'verified', 'failed')),
  add column domain_token text check (domain_token is null or domain_token ~ '^[0-9a-f]{32}$'),
  add column domain_checked_at timestamptz,
  add column domain_verified_at timestamptz;

-- ------------------------------------------------------------------ monthly plans (stores on their own domain, lister plans)
create table app.subscription (
  id          uuid primary key default gen_random_uuid(),
  account_id  uuid not null references app.account (id) on delete cascade,
  product     text not null check (product ~ '^[a-z][a-z0-9_]{1,39}$'),
  price_cents integer not null check (price_cents >= 0),
  status      text not null default 'active' check (status in ('active', 'past_due', 'ended')),
  period_end  timestamptz not null,
  cancel_at_period_end boolean not null default false,
  failed_at   timestamptz,
  tried_at    timestamptz,
  attempts    integer not null default 0,
  granted_by  uuid references app.staff (id),
  created_at  timestamptz not null default now(),
  ended_at    timestamptz,
  noticed     text
);
create unique index subscription_one_live on app.subscription (account_id, (split_part(product, '_', 1))) where status <> 'ended';
create index subscription_due on app.subscription (period_end) where status <> 'ended';
create index subscription_granted_by on app.subscription (granted_by);
-- Is a plan live for this account (active, or past due within the grace days)?
create function app.plan_live(p_account uuid, p_product text) returns boolean language sql stable security definer set search_path = app, pg_temp as $$
  select exists (select 1 from app.subscription s where s.account_id = p_account and s.product = p_product and s.status <> 'ended'
    and (s.status = 'active' or s.failed_at > now() - make_interval(days => coalesce(app.setting_int('plan_grace_days'), 7)))) $$;

-- purchases: a plan's first month (and each renewal) is a purchase; paying it starts or extends the plan
select pg_temp.patch_fn('app.purchase_settle(uuid, text, uuid)'::regprocedure, $o$  perform app.act('money', u.title$o$,
  $n$  if u.kind in ('store_plan', 'lister_plan') then perform app.plan_paid(u); end if;
  perform app.act('money', u.title$n$);
create function app.plan_paid(u app.purchase) returns void language plpgsql security definer set search_path = app, pg_temp as $$
declare s app.subscription;
begin
  select * into s from app.subscription where account_id = u.account_id and product = u.detail ->> 'product' and status <> 'ended' for update;
  if s.id is null then
    -- a different plan of the same family (Plus to Pro) ends now and the new one starts
    update app.subscription set status = 'ended', ended_at = now() where account_id = u.account_id and split_part(product, '_', 1) = split_part(u.detail ->> 'product', '_', 1) and status <> 'ended';
    insert into app.subscription (account_id, product, price_cents, period_end) values (u.account_id, u.detail ->> 'product', u.amount_cents, now() + interval '1 month');
  else
    update app.subscription set status = 'active', period_end = greatest(period_end, now()) + interval '1 month', failed_at = null, attempts = 0, price_cents = u.amount_cents where id = s.id;
  end if;
  perform app.live_bump(array['stores']);
end $$;

-- ------------------------------------------------------------------ the store
create function app.store_origin(s app.shop) returns text language sql stable security definer set search_path = app, pg_temp as $$
  select 'https://' || case when s.custom_domain is not null and s.domain_status = 'verified' and app.plan_live(s.account_id, 'store_domain') then s.custom_domain
                            else s.handle || '.' || coalesce(app.setting('store_root') #>> '{}', 'ajar.rent') end $$;
-- The live store a host name is, or null: <handle>.<root> for any open store, a custom domain only when verified and paid.
create function app.store_for_host(p_host text) returns app.shop language sql stable security definer set search_path = app, pg_temp as $$
  select s.* from app.shop s join app.account a on a.id = s.account_id
   where s.store_on and app.setting_bool('stores_on') and a.suspended_at is null and a.lister_status = 'approved'
     and (s.handle || '.' || coalesce(app.setting('store_root') #>> '{}', 'ajar.rent') = lower(p_host)
          or (s.custom_domain = lower(p_host) and s.domain_status = 'verified' and app.plan_live(s.account_id, 'store_domain')))
   limit 1 $$;
-- What a store page needs for its frame (never an email, a phone or an address of the lister).
create function app.api_store_site(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select case when s.account_id is null then null else jsonb_build_object('handle', s.handle, 'name', app.mask_contact(s.name), 'tagline', app.mask_contact(coalesce(s.tagline, '')), 'bio', app.mask_contact(s.bio),
    'color', s.color, 'logo', s.logo_key, 'banner', s.banner_key, 'origin', app.store_origin(s), 'lister_id', s.account_id, 'updated_at', s.updated_at) end
  from app.store_for_host(p ->> 'host') s $$;
-- Caddy asks before it gets a certificate: only the host of a live store.
create function app.api_store_tls_allowed(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('ok', (app.store_for_host(p ->> 'host')).account_id is not null) $$;
-- Is this listing one of the store's own (a store shows nothing else)?
create function app.api_store_listing_ok(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('ok', exists (select 1 from app.listing l where l.slug = p ->> 'slug' and l.account_id = (app.store_for_host(p ->> 'host')).account_id)) $$;
-- Which store (if any) a rental belongs to: emails about it go out in the store's brand.
alter table app.rent_request add column store_id uuid references app.shop (account_id) on delete set null;
create index rent_request_store on app.rent_request (store_id);
create function app.api_request_store_set(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare s app.shop := app.store_for_host(p ->> 'host');
begin
  update app.rent_request set store_id = s.account_id where id = app.uuid_of(p, 'id') and renter_id = app.uuid_of(p, 'account_id') and lister_id = s.account_id and s.account_id is not null;
  return jsonb_build_object('ok', found);
end $$;
create function app.api_email_brand(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('name', app.mask_contact(s.name), 'color', s.color, 'origin', app.store_origin(s), 'logo', s.logo_key)
    from app.rent_request q join app.shop s on s.account_id = q.store_id where q.id = app.uuid_of(p, 'request_id') and s.store_on $$;
-- The renter's rentals in one store (the store's own account page).
create function app.api_store_my_rentals(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'number', q.number, 'status', q.status, 'title', l.title, 'start_date', q.start_date, 'end_date', q.end_date) order by q.created_at desc), '[]'::jsonb)
    from app.rent_request q join app.listing l on l.id = q.listing_id where q.renter_id = app.uuid_of(p, 'account_id') and q.lister_id = (app.store_for_host(p ->> 'host')).account_id $$;

-- The lister's store settings. p: account_id, store_on, tagline, color, custom_domain (empty: none).
create function app.api_store_mine(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('on', app.setting_bool('stores_on'), 'approved', a.lister_status = 'approved', 'price_cents', app.setting_int('store_domain_price_cents'), 'cname_target', app.setting('store_cname_target') #>> '{}',
    'root', coalesce(app.setting('store_root') #>> '{}', 'ajar.rent'), 'grace_days', app.setting_int('plan_grace_days'),
    'shop', (select jsonb_build_object('handle', s.handle, 'name', s.name, 'store_on', s.store_on, 'color', s.color, 'tagline', s.tagline, 'custom_domain', s.custom_domain, 'domain_status', s.domain_status,
               'domain_token', s.domain_token, 'domain_checked_at', s.domain_checked_at, 'origin', app.store_origin(s)) from app.shop s where s.account_id = a.id),
    'plan', (select jsonb_build_object('id', x.id, 'status', x.status, 'period_end', x.period_end, 'cancel_at_period_end', x.cancel_at_period_end, 'price_cents', x.price_cents, 'failed_at', x.failed_at, 'live', app.plan_live(a.id, 'store_domain'))
               from app.subscription x where x.account_id = a.id and x.product = 'store_domain' and x.status <> 'ended'),
    'card', (select jsonb_build_object('brand', c.card_brand, 'last4', c.card_last4) from app.payment_customer c where c.party_id = a.id and c.method_id is not null))
  from app.account a where a.id = app.uuid_of(p, 'account_id') $$;
create function app.api_store_save(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare a app.account; s app.shop; v_domain text := lower(nullif(btrim(coalesce(p ->> 'custom_domain', '')), ''));
begin
  select * into a from app.account where id = app.uuid_of(p, 'account_id');
  if a.id is null or a.lister_status <> 'approved' then raise exception 'Your store opens once your lister profile is approved.' using errcode = 'P0001'; end if;
  if not app.setting_bool('stores_on') then raise exception 'Stores are switched off right now.' using errcode = 'P0001'; end if;
  select * into s from app.shop where account_id = a.id for update;
  if s.account_id is null then raise exception 'Set up your shop page first: your store uses its name, logo and address.' using errcode = 'P0001'; end if;
  if coalesce(p ->> 'color', s.color) !~ '^#[0-9a-fA-F]{6}$' then raise exception 'Choose a colour like #1f5f4a.' using errcode = 'P0001'; end if;
  v_domain := regexp_replace(regexp_replace(coalesce(v_domain, ''), '^https?://', ''), '/.*$', '');
  v_domain := nullif(v_domain, '');
  if v_domain is not null and (v_domain !~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$' or v_domain like '%ajar.rent' or v_domain like '%ajar%') then
    raise exception 'Enter your domain like rentals.example.com.' using errcode = 'P0001'; end if;
  update app.shop set store_on = coalesce((p ->> 'store_on')::boolean, store_on), color = coalesce(p ->> 'color', color),
      tagline = case when p ? 'tagline' then nullif(left(btrim(p ->> 'tagline'), 160), '') else tagline end,
      domain_status = case when v_domain is distinct from custom_domain then case when v_domain is null then 'none' else 'pending' end else domain_status end,
      domain_token = case when v_domain is distinct from custom_domain then case when v_domain is null then null else replace(gen_random_uuid()::text, '-', '') end else domain_token end,
      domain_verified_at = case when v_domain is distinct from custom_domain then null else domain_verified_at end,
      domain_checked_at = case when v_domain is distinct from custom_domain then null else domain_checked_at end,
      custom_domain = v_domain
    where account_id = a.id returning * into s;
  insert into app.audit_log (actor, action, subject, detail) values ('account:' || a.id, 'store.save', a.id::text, jsonb_build_object('store_on', s.store_on, 'domain', s.custom_domain));
  perform app.live_bump(array['stores']);
  return jsonb_build_object('ok', true, 'origin', app.store_origin(s));
exception when unique_violation then raise exception 'That domain is already used by another store.' using errcode = 'P0001';
end $$;

-- Start a monthly plan (p: account_id, product, token_sha256): the first month is a purchase paid by card.
select pg_temp.patch_fn('app.api_purchase_begin(jsonb)'::regprocedure, $o$  else raise exception 'That cannot be bought here.' using errcode = 'P0001'; end if;$o$,
  $n$  elsif p ->> 'kind' = 'store_plan' then
    if a.lister_status <> 'approved' or not exists (select 1 from app.shop where account_id = a.id and store_on) then raise exception 'Open your store first.' using errcode = 'P0001'; end if;
    if app.plan_live(a.id, 'store_domain') and not exists (select 1 from app.subscription where account_id = a.id and product = 'store_domain' and status = 'past_due') then raise exception 'Your own-domain plan is already on.' using errcode = 'P0001'; end if;
    v_amount := app.setting_int('store_domain_price_cents'); v_title := 'Store on your own domain, one month'; v_pay := 'card';
    v_detail := jsonb_build_object('product', 'store_domain');
  else raise exception 'That cannot be bought here.' using errcode = 'P0001'; end if;$n$);

-- Cancel (at the end of the paid month) or undo the cancel. p: account_id, product, undo
create function app.api_plan_cancel(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  update app.subscription set cancel_at_period_end = not coalesce((p ->> 'undo')::boolean, false)
   where account_id = app.uuid_of(p, 'account_id') and product = p ->> 'product' and status <> 'ended';
  if not found then raise exception 'There is no plan to change.' using errcode = 'P0001'; end if;
  return jsonb_build_object('ok', true);
end $$;

-- The tick: plans to renew from the card on file, plans that end (cancelled, or past the grace days), and the notices.
create function app.api_plans_due(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v jsonb := '[]'::jsonb; r record; v_due jsonb;
begin
  -- end: cancelled at the end of the month, or failed past the grace days
  for r in update app.subscription s set status = 'ended', ended_at = now(), noticed = 'ended'
            where s.status <> 'ended' and ((s.cancel_at_period_end and s.period_end <= now()) or (s.status = 'past_due' and s.failed_at < now() - make_interval(days => coalesce(app.setting_int('plan_grace_days'), 7))))
            returning s.* loop
    v := v || (select jsonb_build_object('code', 'lister_plan_ended', 'to', jsonb_build_array(a.email), 'data', jsonb_build_object('first', app.first_name(a.name), 'product', r.product, 'cancelled', r.cancel_at_period_end,
      'origin', (select app.store_origin(s) from app.shop s where s.account_id = a.id))) from app.account a where a.id = r.account_id);
  end loop;
  perform app.live_bump(array['stores']) where jsonb_array_length(v) > 0;
  -- renew: due now, not cancelled, with a card on file, not tried within the retry hours
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'account_id', s.account_id, 'product', s.product, 'amount_cents', s.price_cents, 'customer_id', c.customer_id, 'method_id', c.method_id)), '[]'::jsonb) into v_due
    from app.subscription s left join app.payment_customer c on c.party_id = s.account_id
   where s.status <> 'ended' and not s.cancel_at_period_end and s.period_end <= now() + interval '1 hour' and s.granted_by is null and s.price_cents > 0
     and (s.tried_at is null or s.tried_at < now() - make_interval(hours => coalesce(app.setting_int('plan_retry_hours'), 24)));
  update app.subscription set tried_at = now() where id in (select (x ->> 'id')::uuid from jsonb_array_elements(v_due) x);
  return jsonb_build_object('notices', v, 'due', v_due);
end $$;
-- A renewal's outcome. p: id, ok, payment_id, error. A paid renewal is a purchase (on the statement); a failed one
-- makes the plan past due (it keeps working for the grace days) and the lister is told once.
create function app.api_plan_renewed(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare s app.subscription; u app.purchase; a app.account;
begin
  select * into s from app.subscription where id = app.uuid_of(p, 'id') for update;
  select * into a from app.account where id = s.account_id;
  if coalesce((p ->> 'ok')::boolean, false) then
    insert into app.purchase (account_id, kind, title, amount_cents, detail, status, noticed_at) values (s.account_id, case when s.product = 'store_domain' then 'store_plan' else 'lister_plan' end,
      case when s.product = 'store_domain' then 'Store on your own domain, one month' else 'Lister plan, one month' end, s.price_cents, jsonb_build_object('product', s.product, 'renewal', true), 'open', now()) returning * into u;
    perform app.purchase_settle(u.id, 'card_on_file', app.uuid_of(p, 'payment_id'));
    return jsonb_build_object('notice', jsonb_build_object('code', 'lister_plan_renewed', 'to', jsonb_build_array(a.email), 'data', jsonb_build_object('first', app.first_name(a.name), 'product', s.product, 'amount_cents', s.price_cents,
      'number', u.number, 'period_end', (select period_end from app.subscription where id = s.id))));
  end if;
  update app.subscription set status = 'past_due', failed_at = coalesce(failed_at, now()), attempts = attempts + 1 where id = s.id;
  if s.attempts > 0 then return jsonb_build_object('notice', null); end if;
  return jsonb_build_object('notice', jsonb_build_object('code', 'lister_plan_payment_failed', 'to', jsonb_build_array(a.email), 'data', jsonb_build_object('first', app.first_name(a.name), 'product', s.product,
    'amount_cents', s.price_cents, 'grace_days', app.setting_int('plan_grace_days'), 'error', left(coalesce(p ->> 'error', 'The card was declined.'), 200))));
end $$;

-- Domains: the tick reads DNS (a TXT record _ajar-verify.<domain> holding the token) and reports here.
create function app.api_store_domains_due(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('account_id', account_id, 'domain', custom_domain, 'token', domain_token)), '[]'::jsonb)
    from (select * from app.shop where store_on and custom_domain is not null and domain_status in ('pending', 'failed') and (domain_checked_at is null or domain_checked_at < now() - interval '5 minutes')
          order by domain_checked_at nulls first limit 20) s $$;
create function app.api_store_domain_result(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare s app.shop; a app.account;
begin
  update app.shop set domain_checked_at = now(), domain_status = case when (p ->> 'ok')::boolean then 'verified' when domain_status = 'pending' and created_at > now() - interval '3 days' then 'pending' else 'failed' end,
      domain_verified_at = case when (p ->> 'ok')::boolean then now() end
   where account_id = app.uuid_of(p, 'account_id') and custom_domain = lower(p ->> 'domain') returning * into s;
  if s.account_id is null or not (p ->> 'ok')::boolean then return jsonb_build_object('notice', null); end if;
  select * into a from app.account where id = s.account_id;
  perform app.live_bump(array['stores']);
  return jsonb_build_object('notice', jsonb_build_object('code', 'lister_store_domain_ready', 'to', jsonb_build_array(a.email), 'data', jsonb_build_object('first', app.first_name(a.name), 'domain', s.custom_domain,
    'live', app.plan_live(s.account_id, 'store_domain'))));
end $$;

-- Staff: every store with its host, domain state and plan; Admin can switch a store off.
create function app.d_stores(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('account_id', s.account_id, 'handle', s.handle, 'name', s.name, 'lister', a.name, 'email', a.email, 'origin', app.store_origin(s), 'custom_domain', s.custom_domain, 'domain_status', s.domain_status,
    'plan', (select jsonb_build_object('status', x.status, 'period_end', x.period_end, 'cancel', x.cancel_at_period_end, 'granted', x.granted_by is not null) from app.subscription x where x.account_id = s.account_id and x.product = 'store_domain' and x.status <> 'ended'),
    'rentals', (select count(*) from app.rent_request q where q.store_id = s.account_id)) order by s.updated_at desc), '[]'::jsonb)
  from app.shop s join app.account a on a.id = s.account_id where s.store_on $$;
create function app.d_store_set(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  perform app.need_role('admin', 'trust_safety');
  update app.shop set store_on = coalesce((p ->> 'on')::boolean, false) where account_id = app.uuid_of(p, 'account_id');
  if not found then raise exception 'That store was not found.' using errcode = 'P0001'; end if;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'store.switch', p ->> 'account_id', jsonb_build_object('on', p ->> 'on'));
  perform app.live_bump(array['stores']);
  return jsonb_build_object('ok', true);
end $$;
-- Admin grants a plan by hand with an end date (a launch partner, a make-good), audited. p: email, product, until
create function app.d_plan_grant(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_account uuid; v_until timestamptz;
begin
  perform app.need_role('admin');
  select id into v_account from app.account where email = lower(btrim(coalesce(p ->> 'email', ''))) and lister_status = 'approved';
  if v_account is null then raise exception 'No approved lister has that email.' using errcode = 'P0001'; end if;
  v_until := (p ->> 'until')::date + interval '1 day';
  if v_until is null or v_until < now() + interval '1 day' or v_until > now() + interval '2 years' then raise exception 'Choose an end date within two years.' using errcode = 'P0001'; end if;
  if coalesce(p ->> 'product', '') <> 'store_domain' then raise exception 'Choose a plan.' using errcode = 'P0001'; end if;
  update app.subscription set status = 'ended', ended_at = now() where account_id = v_account and split_part(product, '_', 1) = split_part(p ->> 'product', '_', 1) and status <> 'ended';
  insert into app.subscription (account_id, product, price_cents, period_end, cancel_at_period_end, granted_by) values (v_account, p ->> 'product', 0, v_until, true, app.me());
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'plan.grant', v_account::text, jsonb_build_object('product', p ->> 'product', 'until', v_until));
  perform app.live_bump(array['stores']);
  return jsonb_build_object('ok', true);
exception when invalid_datetime_format or datetime_field_overflow then raise exception 'Choose an end date within two years.' using errcode = 'P0001';
end $$;

-- the first month of a plan gets its receipt like the other purchases
select pg_temp.patch_fn('app.api_tick_sponsored(jsonb)'::regprocedure, $o$and u.kind in ('ad_topup', 'featured') returning u.* loop$o$, $n$returning u.* loop$n$);
select pg_temp.patch_fn('app.api_tick_sponsored(jsonb)'::regprocedure, $o$case r.kind when 'ad_topup' then 'lister_ad_topup_receipt' else 'lister_featured_receipt' end$o$,
  $n$case r.kind when 'ad_topup' then 'lister_ad_topup_receipt' when 'featured' then 'lister_featured_receipt' else 'lister_plan_receipt' end$n$);
select pg_temp.patch_fn('app.api_tick_sponsored(jsonb)'::regprocedure, $o$'ends_at', (select max(ends_at) from app.listing_feature where purchase_id = r.id)))$o$,
  $n$'ends_at', (select max(ends_at) from app.listing_feature where purchase_id = r.id), 'product', r.detail ->> 'product',
        'period_end', (select max(period_end) from app.subscription x where x.account_id = r.account_id and x.product = r.detail ->> 'product'), 'origin', (select app.store_origin(s) from app.shop s where s.account_id = r.account_id)))$n$);

-- ------------------------------------------------------------------ store emails go out under the store's name
alter table app.notification_outbox add column from_name text check (from_name is null or length(from_name) <= 80);
select pg_temp.patch_fn('app.api_notify(jsonb)'::regprocedure,
  $o$insert into app.notification_outbox (to_address, subject, html, body_text, category, unsubscribe_url)
      values (lower(r ->> 'to'), r ->> 'subject', r ->> 'html', r ->> 'text', coalesce(r ->> 'category', 'transactional'), r ->> 'unsubscribe_url');$o$,
  $n$insert into app.notification_outbox (to_address, subject, html, body_text, category, unsubscribe_url, from_name)
      values (lower(r ->> 'to'), r ->> 'subject', r ->> 'html', r ->> 'text', coalesce(r ->> 'category', 'transactional'), r ->> 'unsubscribe_url', nullif(left(regexp_replace(coalesce(r ->> 'from_name', ''), '[<>"@,;]', '', 'g'), 80), ''));$n$);
select pg_temp.patch_fn('app.api_outbox_due(jsonb)'::regprocedure, $o$'attempts', attempts, 'unsubscribeUrl', unsubscribe_url)$o$, $n$'attempts', attempts, 'unsubscribeUrl', unsubscribe_url, 'fromName', from_name)$n$);

-- ------------------------------------------------------------------ rental terms that never name Ajar on a store
-- Version 3 says the same as version 2 with the platform's name as values: Ajar on Ajar, the store's booking site on a
-- store (owner rule: a store never shows Ajar). Signed rentals keep their version.
insert into app.agreement_version (kind, version, title, body, body_sha256)
select 'rental_terms', (select max(version) + 1 from app.agreement_version where kind = 'rental_terms'), 'Rental terms', b, app.sha256_hex(b) from (select $t$# Rental terms

## Who this rental is between

This rental is a contract between the renter and the lister. The lister owns the item and rents it out. {{platform_role}}

## The rental

- Rental: {{number}}
- Item: {{item}}
- Renter: {{renter_name}}
- Lister: {{lister_first}}
- When: {{when}}
- Paid on {{platform}}: {{total}}
- Deposit hold: {{deposit}}

## What the renter agrees to

- Use the item with care, for its normal purpose, yourself or with people you supervise.
- Return it on time, clean, and in the condition you got it, with every part and accessory.
- Tell the lister at once, through the rental messages on {{platform}}, about any damage, loss or problem.
- You are responsible for loss of the item and for damage beyond normal wear while you have it.
- Pay only on {{platform}}. Never pay a lister outside {{platform}}.

## What the lister agrees to

- Hand over the item as the listing describes and shows it, safe and working.
- Keep the pickup and return times you agree, or tell the renter through {{platform}} in good time.
- You are responsible for the item being yours to rent, safe and as described, and for any insurance you want for it.

## The deposit hold

When a deposit hold is shown above, it is placed on the renter's card the morning of pickup. It is a hold, not a charge. It is released after the return, unless the lister makes a claim for damage, a late return or a loss and {{platform_team}} approves it after hearing both sides.

## Cancellations

- Cancelled by the renter {{cancel_hours}} hours or more before the pickup day: a full refund.
- Cancelled by the renter later than that: a refund of {{late_refund}} percent of the rental price. The service fee is kept.
- After pickup: no refund for the time left.
- Cancelled by the lister, or by {{platform}} under {{platform_terms}}: a full refund.

## The lister's own terms

{{lister_terms}}

## Which terms apply

The lister's terms add to these terms. Where they say something different, these terms and {{platform_terms}} apply. Disagreements are handled as {{platform_terms}} describe.$t$ as b) x;
select pg_temp.patch_fn('app.rental_terms_fields(app.rent_request)'::regprocedure, $o$'lister_terms', coalesce($o$,
  $n$'platform', case when q.store_id is null then 'Ajar' else 'this store''s booking site' end,
    'platform_team', case when q.store_id is null then 'Ajar''s team' else 'the booking site''s team' end,
    'platform_terms', case when q.store_id is null then 'the Ajar terms of use' else 'the store''s rental terms page' end,
    'platform_role', case when q.store_id is null then 'Ajar is the marketplace: it provides the website, the payments and these terms, and it is not a party to the rental. Ajar does not own, store, inspect, deliver or insure the item.'
      else 'The booking site of this store provides the website, the payments and these terms, and it is not a party to the rental. It does not own, store, inspect, deliver or insure the item.' end,
    'lister_terms', coalesce($n$);

select pg_temp.patch_fn('app.act_as_guard(text, jsonb)'::regprocedure, $o$'pay_begin', 'purchase_begin',$o$, $n$'pay_begin', 'purchase_begin', 'plan_cancel',$n$);
insert into app.api_allow (name) select unnest(array['store_site', 'store_tls_allowed', 'store_listing_ok', 'request_store_set', 'email_brand', 'store_my_rentals', 'store_mine', 'store_save', 'plan_cancel', 'plans_due', 'plan_renewed', 'store_domains_due', 'store_domain_result']);
insert into app.door_allow (call, name) values ('staff_read', 'stores'), ('staff_do', 'store_set'), ('admin_do', 'plan_grant');
select app.posture(array['subscription']);
update app.schema_marker set version = 36, applied_at = now();
