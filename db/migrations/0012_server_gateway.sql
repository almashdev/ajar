-- The server gateway. The site's server calls app.api(name, params) for everything a visitor or a customer does
-- (through the database's REST door on the Worker, or the driver on a Node host). Only allow-listed names run; each is
-- a function app.api_<name>(jsonb) that checks its own rules. The server passes the signed-in account id it verified.
create function app.uuid_of(p jsonb, k text) returns uuid language sql immutable as $$
  select case when p ->> k ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then (p ->> k)::uuid end $$;

-- ------------------------------------------------------------------ public reads
create function app.api_site_boot(p jsonb) returns jsonb language sql stable security definer set search_path = app as $$
  select jsonb_build_object(
    'settings', (select jsonb_object_agg(key, value) from app.setting where is_public),
    'categories', (select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'blurb', c.blurb, 'examples', c.examples, 'deposit_cents', c.deposit_cents,
        'count', (select count(*) from app.listing l where l.category_id = c.id and l.status = 'published')) order by c.sort) from app.category c where c.active),
    'places', (select jsonb_agg(jsonb_build_object('id', pl.id, 'name', pl.name, 'gta', pl.gta, 'count', (select count(*) from app.listing l where l.place_id = pl.id and l.status = 'published')) order by pl.gta desc, pl.name) from app.place pl where pl.active),
    'copy', (select coalesce(jsonb_object_agg(key, body), '{}'::jsonb) from app.copy where locale = coalesce(p ->> 'locale', 'en')),
    'sig', (select coalesce(max(version), 0) from app.live_topic where topic = 'listings')) $$;

create function app.listing_card(l app.listing) returns jsonb language sql stable security definer set search_path = app as $$
  select jsonb_build_object('id', l.id, 'slug', l.slug, 'title', l.title, 'price_day_cents', l.price_day_cents, 'price_week_cents', l.price_week_cents, 'category_id', l.category_id,
    'category', (select name from app.category where id = l.category_id), 'place_id', l.place_id, 'place', (select name from app.place where id = l.place_id),
    'condition', l.condition, 'published_at', l.published_at, 'status', l.status,
    'photo', (select jsonb_build_object('key', ph.storage_key, 'alt', ph.alt) from app.listing_photo ph where ph.listing_id = l.id and ph.status = 'ready' order by ph.sort, ph.created_at limit 1)) $$;

create function app.api_listing_search(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = app as $$
declare
  v_cat text := nullif(p ->> 'category', ''); v_place text := nullif(p ->> 'place', ''); v_q text := nullif(btrim(left(coalesce(p ->> 'q', ''), 80)), '');
  v_sort text := coalesce(p ->> 'sort', 'newest'); v_per integer := least(greatest(coalesce((p ->> 'per')::integer, 24), 1), 60); v_page integer := greatest(coalesce((p ->> 'page')::integer, 1), 1);
  v_rows jsonb; v_facts jsonb;
begin
  with m as (
    select l from app.listing l
    where l.status = 'published' and (v_cat is null or l.category_id = v_cat) and (v_place is null or l.place_id = v_place)
      and (v_q is null or l.title ilike '%' || replace(replace(v_q, '%', ''), '_', '') || '%' or l.description ilike '%' || replace(replace(v_q, '%', ''), '_', '') || '%')
  ), o as (
    select m.l, row_number() over (order by case when v_sort = 'price_asc' then (m.l).price_day_cents end asc nulls last, case when v_sort = 'price_desc' then (m.l).price_day_cents end desc nulls last, (m.l).published_at desc, (m.l).id) rn from m
  )
  select (select coalesce(jsonb_agg(app.listing_card(o.l) order by o.rn), '[]'::jsonb) from o where o.rn > (v_page - 1) * v_per and o.rn <= v_page * v_per),
         (select jsonb_build_object('count', count(*), 'min_cents', min((m.l).price_day_cents), 'max_cents', max((m.l).price_day_cents),
            'median_cents', (percentile_cont(0.5) within group (order by (m.l).price_day_cents))::integer, 'newest_at', max((m.l).published_at), 'weekly_count', count(*) filter (where (m.l).price_week_cents is not null),
            'listers', count(distinct (m.l).account_id), 'lastmod', max((m.l).updated_at)) from m)
    into v_rows, v_facts;
  return jsonb_build_object('rows', v_rows, 'facts', v_facts, 'page', v_page, 'per', v_per);
end $$;

create function app.api_listing_get(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = app as $$
declare l app.listing; a app.account; v_viewer uuid := app.uuid_of(p, 'account_id');
begin
  select * into l from app.listing where slug = p ->> 'slug';
  if l.id is null or (l.status <> 'published' and l.account_id is distinct from v_viewer) then return null; end if;
  select * into a from app.account where id = l.account_id;
  return app.listing_card(l) || jsonb_build_object('description', l.description, 'rules', l.rules, 'min_days', l.min_days, 'available_from', l.available_from, 'updated_at', l.updated_at,
    'mine', l.account_id is not distinct from v_viewer, 'deposit_cents', (select deposit_cents from app.category where id = l.category_id),
    'photos', (select coalesce(jsonb_agg(jsonb_build_object('key', storage_key, 'alt', alt) order by sort, created_at), '[]'::jsonb) from app.listing_photo where listing_id = l.id and status = 'ready'),
    'lister', jsonb_build_object('first', app.first_name(a.name), 'since', a.created_at, 'verified', a.email_verified_at is not null, 'bio', app.mask_contact(a.bio),
      'business', case when a.lister_type = 'business' then app.mask_contact(a.lister_answers ->> 'business_name') end,
      'listings', (select count(*) from app.listing x where x.account_id = a.id and x.status = 'published')),
    'booked', (select coalesce(jsonb_agg(jsonb_build_object('from', start_date, 'to', end_date) order by start_date), '[]'::jsonb) from app.rent_request where listing_id = l.id and status = 'confirmed' and end_date >= current_date),
    'related', (select coalesce(jsonb_agg(app.listing_card(x)), '[]'::jsonb) from (select * from app.listing x where x.status = 'published' and x.category_id = l.category_id and x.id <> l.id order by (x.place_id = l.place_id) desc, x.published_at desc limit 4) x));
end $$;

-- Every public page with real inventory, for the sitemap and the index gate (SEO_PAGES quality gate).
create function app.api_seo_pages(p jsonb) returns jsonb language sql stable security definer set search_path = app as $$
  with pub as (select * from app.listing where status = 'published')
  select jsonb_build_object(
    'min', app.setting_int('seo_min_listings'),
    'all', (select jsonb_build_object('count', count(*), 'lastmod', max(updated_at)) from pub),
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('id', category_id, 'count', n, 'lastmod', lm)), '[]'::jsonb) from (select category_id, count(*) n, max(updated_at) lm from pub group by 1) c),
    'places', (select coalesce(jsonb_agg(jsonb_build_object('id', place_id, 'count', n, 'lastmod', lm)), '[]'::jsonb) from (select place_id, count(*) n, max(updated_at) lm from pub group by 1) c),
    'pairs', (select coalesce(jsonb_agg(jsonb_build_object('category', category_id, 'place', place_id, 'count', n, 'lastmod', lm)), '[]'::jsonb) from (select category_id, place_id, count(*) n, max(updated_at) lm from pub group by 1, 2) c),
    'listings', (select coalesce(jsonb_agg(jsonb_build_object('slug', slug, 'lastmod', updated_at, 'title', title,
        'photo', (select storage_key from app.listing_photo ph where ph.listing_id = pub.id and ph.status = 'ready' order by sort, created_at limit 1)) order by published_at desc), '[]'::jsonb) from pub)) $$;

-- May this file be served? Photos of published listings are public; any other photo only to its owner.
create function app.api_media_access(p jsonb) returns jsonb language sql stable security definer set search_path = app as $$
  select jsonb_build_object('ok', exists (select 1 from app.listing_photo ph join app.listing l on l.id = ph.listing_id
    where ph.storage_key = p ->> 'key' and (l.status = 'published' or l.account_id = app.uuid_of(p, 'account_id') or coalesce((p ->> 'staff')::boolean, false))),
    'content_type', (select content_type from app.listing_photo where storage_key = p ->> 'key')) $$;

create function app.api_rate(p jsonb) returns jsonb language sql security definer set search_path = app as $$
  select jsonb_build_object('ok', app.rate_check(p ->> 'key', (p ->> 'max')::integer, p ->> 'window')) $$;

-- ------------------------------------------------------------------ accounts
create function app.account_json(a app.account) returns jsonb language sql stable as $$
  select jsonb_build_object('id', a.id, 'email', a.email, 'name', a.name, 'first', app.first_name(a.name), 'phone', a.phone, 'place_id', a.place_id, 'bio', a.bio, 'verified', a.email_verified_at is not null,
    'lister_status', a.lister_status, 'lister_type', a.lister_type, 'lister_answers', a.lister_answers, 'marketing_email', a.marketing_email, 'suspended', a.suspended_at is not null) $$;

create function app.api_account_register(p jsonb) returns jsonb language sql security definer set search_path = app as $$
  select jsonb_build_object('id', app.account_register(p ->> 'email', p ->> 'password_hash', p ->> 'name')) $$;
create function app.api_account_lookup(p jsonb) returns jsonb language sql stable security definer set search_path = app as $$
  select jsonb_build_object('id', id, 'password_hash', password_hash, 'suspended', suspended_at is not null, 'first', app.first_name(name), 'email', email) from app.account where email = lower(btrim(p ->> 'email')) $$;
create function app.api_session_create(p jsonb) returns jsonb
language plpgsql security definer set search_path = app as $$
begin
  if exists (select 1 from app.account where id = app.uuid_of(p, 'account_id') and suspended_at is not null) then raise exception 'This account is suspended. Contact support.' using errcode = 'P0001'; end if;
  insert into app.account_session (token_hash, account_id, expires_at) values (p ->> 'token_hash', app.uuid_of(p, 'account_id'), now() + make_interval(days => coalesce((p ->> 'days')::integer, 30)));
  update app.account set last_sign_in_at = now() where id = app.uuid_of(p, 'account_id');
  return jsonb_build_object('ok', true);
end $$;
create function app.api_session_get(p jsonb) returns jsonb language sql stable security definer set search_path = app as $$
  select app.account_json(a) from app.account_session s join app.account a on a.id = s.account_id where s.token_hash = p ->> 'token_hash' and s.expires_at > now() and a.suspended_at is null $$;
create function app.api_session_delete(p jsonb) returns jsonb language sql security definer set search_path = app as $$
  with d as (delete from app.account_session where token_hash = p ->> 'token_hash' returning 1) select jsonb_build_object('ok', true, 'n', (select count(*) from d)) $$;
create function app.api_token_create(p jsonb) returns jsonb language sql security definer set search_path = app as $$
  with i as (insert into app.account_token (token_hash, account_id, kind, expires_at) values (p ->> 'token_hash', app.uuid_of(p, 'account_id'), p ->> 'kind', now() + make_interval(mins => coalesce((p ->> 'minutes')::integer, 60))) returning 1)
  select jsonb_build_object('ok', (select count(*) from i) = 1) $$;
create function app.api_token_use(p jsonb) returns jsonb language sql security definer set search_path = app as $$
  select jsonb_build_object('account_id', app.account_token_use(p ->> 'token_hash', p ->> 'kind')) $$;
create function app.api_password_set(p jsonb) returns jsonb language sql security definer set search_path = app as $$
  with u as (update app.account set password_hash = p ->> 'password_hash' where id = app.uuid_of(p, 'account_id') returning id),
       d as (delete from app.account_session where account_id in (select id from u) returning 1)
  select jsonb_build_object('ok', exists (select 1 from u), 'ended', (select count(*) from d)) $$;
create function app.api_profile_update(p jsonb) returns jsonb
language plpgsql security definer set search_path = app as $$
declare a app.account; v_phone text := nullif(btrim(coalesce(p ->> 'phone', '')), '');
begin
  if length(btrim(coalesce(p ->> 'name', ''))) = 0 then raise exception 'Enter your name.' using errcode = 'P0001'; end if;
  if v_phone is not null and not app.is_e164(v_phone) then raise exception 'Enter the mobile number with its country code, for example +1 416 555 0100.' using errcode = 'P0001'; end if;
  update app.account set name = left(btrim(p ->> 'name'), 80), phone = v_phone, place_id = (select id from app.place where id = p ->> 'place_id'), bio = nullif(left(btrim(coalesce(p ->> 'bio', '')), 1000), ''),
    marketing_email = coalesce((p ->> 'marketing_email')::boolean, marketing_email) where id = app.uuid_of(p, 'account_id') returning * into a;
  if a.id is null then raise exception 'Sign in to continue.' using errcode = 'P0001'; end if;
  if not a.marketing_email then perform app.unsubscribe(a.email);
  else delete from app.email_suppression where address = a.email and reason = 'unsubscribe'; end if;
  return app.account_json(a);
end $$;
create function app.api_lister_form(p jsonb) returns jsonb language sql stable security definer set search_path = app as $$
  select jsonb_build_object('fields', (select coalesce(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'help', help, 'kind', kind, 'lister_type', lister_type, 'state', state) order by sort, key), '[]'::jsonb) from app.lister_field where state <> 'hidden'),
    'approval', app.setting_bool('require_lister_approval')) $$;
create function app.api_lister_apply(p jsonb) returns jsonb language sql security definer set search_path = app as $$
  select jsonb_build_object('status', app.lister_apply(app.uuid_of(p, 'account_id'), p ->> 'type', coalesce(p -> 'answers', '{}'::jsonb)), 'staff', (select coalesce(jsonb_agg(email), '[]'::jsonb) from app.staff where active and role in ('admin', 'support'))) $$;

create function app.api_account_home(p jsonb) returns jsonb language sql stable security definer set search_path = app as $$
  select jsonb_build_object(
    'listings', (select coalesce(jsonb_agg(app.listing_card(l) || jsonb_build_object('review_reason', l.review_reason, 'updated_at', l.updated_at) order by l.updated_at desc), '[]'::jsonb) from app.listing l where l.account_id = app.uuid_of(p, 'account_id') and l.status <> 'archived'),
    'received', (select coalesce(jsonb_agg(to_jsonb(v) order by v.created_at desc), '[]'::jsonb) from app.v_request_for_lister v where v.lister_id = app.uuid_of(p, 'account_id')),
    'sent', (select coalesce(jsonb_agg(to_jsonb(v) order by v.created_at desc), '[]'::jsonb) from app.v_request_for_renter v where v.renter_id = app.uuid_of(p, 'account_id'))) $$;

-- ------------------------------------------------------------------ listings (the lister's own)
create function app.api_listing_start(p jsonb) returns jsonb
language plpgsql security definer set search_path = app as $$
declare v uuid; a app.account;
begin
  select * into a from app.account where id = app.uuid_of(p, 'account_id');
  if a.id is null then raise exception 'Sign in to list an item.' using errcode = 'P0001'; end if;
  if a.suspended_at is not null then raise exception 'This account is suspended. Contact support.' using errcode = 'P0001'; end if;
  select id into v from app.listing where account_id = a.id and status = 'draft' and title = '' and not exists (select 1 from app.listing_photo where listing_id = listing.id) order by created_at desc limit 1;
  if v is null then insert into app.listing (account_id, place_id) values (a.id, a.place_id) returning id into v; end if;
  return jsonb_build_object('id', v);
end $$;

create function app.listing_mine_json(l app.listing) returns jsonb language sql stable security definer set search_path = app as $$
  select jsonb_build_object('id', l.id, 'status', l.status, 'review_reason', l.review_reason, 'slug', l.slug, 'title', l.title, 'category_id', l.category_id, 'place_id', l.place_id, 'condition', l.condition,
    'description', l.description, 'rules', l.rules, 'price_day_cents', l.price_day_cents, 'price_week_cents', l.price_week_cents, 'min_days', l.min_days, 'available_from', l.available_from,
    'pickup_address', l.pickup_address, 'pickup_postal', l.pickup_postal, 'updated_at', l.updated_at, 'missing', to_jsonb(app.listing_missing(l.id)),
    'photos', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'key', storage_key, 'alt', alt, 'sort', sort) order by sort, created_at), '[]'::jsonb) from app.listing_photo where listing_id = l.id and status = 'ready')) $$;
create function app.api_listing_mine(p jsonb) returns jsonb language sql stable security definer set search_path = app as $$
  select app.listing_mine_json(l) from app.listing l where l.id = app.uuid_of(p, 'id') and l.account_id = app.uuid_of(p, 'account_id') and l.status <> 'archived' $$;

-- Autosave. Only the keys sent are changed. A live listing that changes goes through the checks again.
create function app.api_listing_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = app as $$
declare l app.listing; f jsonb := coalesce(p -> 'fields', '{}'::jsonb); v_price integer; v_week integer;
begin
  select * into l from app.listing where id = app.uuid_of(p, 'id') and account_id = app.uuid_of(p, 'account_id') for update;
  if l.id is null or l.status in ('archived', 'rejected') then raise exception 'That listing was not found.' using errcode = 'P0001'; end if;
  if f ? 'price_day' then v_price := case when nullif(btrim(f ->> 'price_day'), '') is null then null else round((f ->> 'price_day')::numeric * 100)::integer end;
    if v_price is not null and (v_price < 100 or v_price > 10000000) then raise exception 'The price per day must be at least 1.00.' using errcode = 'P0001'; end if; end if;
  if f ? 'price_week' then v_week := case when nullif(btrim(f ->> 'price_week'), '') is null then null else round((f ->> 'price_week')::numeric * 100)::integer end;
    if v_week is not null and v_week < 100 then raise exception 'The price per week must be at least 1.00.' using errcode = 'P0001'; end if; end if;
  if f ? 'category_id' and nullif(f ->> 'category_id', '') is not null and not exists (select 1 from app.category where id = f ->> 'category_id' and active) then raise exception 'Choose a category from the list.' using errcode = 'P0001'; end if;
  if f ? 'place_id' and nullif(f ->> 'place_id', '') is not null and not exists (select 1 from app.place where id = f ->> 'place_id' and active) then raise exception 'Choose a pickup area from the list.' using errcode = 'P0001'; end if;
  update app.listing set
    title = case when f ? 'title' then left(btrim(f ->> 'title'), 90) else title end,
    category_id = case when f ? 'category_id' then nullif(f ->> 'category_id', '') else category_id end,
    place_id = case when f ? 'place_id' then nullif(f ->> 'place_id', '') else place_id end,
    condition = case when f ? 'condition' then nullif(f ->> 'condition', '') else condition end,
    description = case when f ? 'description' then left(btrim(f ->> 'description'), 4000) else description end,
    rules = case when f ? 'rules' then left(btrim(f ->> 'rules'), 2000) else rules end,
    price_day_cents = case when f ? 'price_day' then v_price else price_day_cents end,
    price_week_cents = case when f ? 'price_week' then v_week else price_week_cents end,
    min_days = case when f ? 'min_days' then least(greatest(coalesce(nullif(f ->> 'min_days', '')::integer, 1), 1), 30) else min_days end,
    available_from = case when f ? 'available_from' then nullif(f ->> 'available_from', '')::date else available_from end,
    pickup_address = case when f ? 'pickup_address' then nullif(left(btrim(f ->> 'pickup_address'), 200), '') else pickup_address end,
    pickup_postal = case when f ? 'pickup_postal' then nullif(left(upper(btrim(f ->> 'pickup_postal')), 12), '') else pickup_postal end
  where id = l.id returning * into l;
  if l.status = 'published' then perform app.listing_submit(l.id, l.account_id); select * into l from app.listing where id = l.id; if l.status = 'published' then perform app.listing_touch_public(l); end if; end if;
  return app.listing_mine_json(l);
exception when invalid_text_representation or numeric_value_out_of_range or datetime_field_overflow or invalid_datetime_format then
  raise exception 'One of the values could not be read. Check the price and the date.' using errcode = 'P0001';
end $$;

create function app.api_photo_add(p jsonb) returns jsonb
language plpgsql security definer set search_path = app as $$
declare l app.listing; n integer; v uuid;
begin
  select * into l from app.listing where id = app.uuid_of(p, 'listing_id') and account_id = app.uuid_of(p, 'account_id') for update;
  if l.id is null or l.status in ('archived', 'rejected') then raise exception 'That listing was not found.' using errcode = 'P0001'; end if;
  select count(*) into n from app.listing_photo where listing_id = l.id;
  if n >= app.setting_int('listing_max_photos') then raise exception 'A listing holds up to % photos. Remove one to add another.', app.setting_int('listing_max_photos') using errcode = 'P0001'; end if;
  insert into app.listing_photo (listing_id, sort, storage_key, content_type, bytes, alt) values (l.id, n, p ->> 'key', p ->> 'content_type', (p ->> 'bytes')::integer, '') returning id into v;
  if l.status = 'photos_needed' then perform app.listing_submit(l.id, l.account_id); end if;
  update app.listing set updated_at = now() where id = l.id;
  return jsonb_build_object('id', v, 'key', p ->> 'key', 'count', n + 1);
end $$;
create function app.api_photo_update(p jsonb) returns jsonb
language plpgsql security definer set search_path = app as $$
declare v_listing uuid;
begin
  update app.listing_photo ph set alt = case when p ? 'alt' then left(btrim(p ->> 'alt'), 160) else alt end, sort = case when p ? 'sort' then (p ->> 'sort')::integer else sort end
  from app.listing l where ph.id = app.uuid_of(p, 'id') and l.id = ph.listing_id and l.account_id = app.uuid_of(p, 'account_id') returning l.id into v_listing;
  if v_listing is null then raise exception 'That photo was not found.' using errcode = 'P0001'; end if;
  update app.listing set updated_at = now() where id = v_listing;
  return jsonb_build_object('ok', true);
end $$;
create function app.api_photo_remove(p jsonb) returns jsonb
language plpgsql security definer set search_path = app as $$
declare v_key text; l app.listing;
begin
  delete from app.listing_photo ph using app.listing x where ph.id = app.uuid_of(p, 'id') and x.id = ph.listing_id and x.account_id = app.uuid_of(p, 'account_id') returning ph.storage_key, x.id into v_key, l.id;
  if v_key is null then raise exception 'That photo was not found.' using errcode = 'P0001'; end if;
  select * into l from app.listing where id = l.id;
  -- a published listing never stays live without a photo
  if l.status = 'published' and not exists (select 1 from app.listing_photo where listing_id = l.id and status = 'ready') then
    update app.listing set status = 'photos_needed' where id = l.id returning * into l; perform app.listing_touch_public(l);
  else update app.listing set updated_at = now() where id = l.id; end if;
  return jsonb_build_object('key', v_key);
end $$;
create function app.api_listing_submit(p jsonb) returns jsonb language sql security definer set search_path = app as $$
  select app.listing_submit(app.uuid_of(p, 'id'), app.uuid_of(p, 'account_id')) || jsonb_build_object(
    'staff', (select coalesce(jsonb_agg(email), '[]'::jsonb) from app.staff where active and role in ('admin', 'support')),
    'title', (select title from app.listing where id = app.uuid_of(p, 'id'))) $$;
create function app.api_listing_pause(p jsonb) returns jsonb
language plpgsql security definer set search_path = app as $$
declare l app.listing;
begin
  if coalesce((p ->> 'archive')::boolean, false) then
    update app.listing set status = 'archived' where id = app.uuid_of(p, 'id') and account_id = app.uuid_of(p, 'account_id') and status <> 'archived' returning * into l;
  elsif coalesce((p ->> 'on')::boolean, true) then
    update app.listing set status = 'paused' where id = app.uuid_of(p, 'id') and account_id = app.uuid_of(p, 'account_id') and status = 'published' returning * into l;
  else
    select * into l from app.listing where id = app.uuid_of(p, 'id') and account_id = app.uuid_of(p, 'account_id') and status = 'paused';
    if l.id is not null then update app.listing set status = 'draft' where id = l.id; return app.listing_submit(l.id, l.account_id); end if;
  end if;
  if l.id is null then raise exception 'That listing was not found.' using errcode = 'P0001'; end if;
  if l.slug is not null then perform app.listing_touch_public(l); end if;
  return jsonb_build_object('status', l.status);
end $$;

-- ------------------------------------------------------------------ rent requests
create function app.staff_emails(variadic p_roles text[]) returns jsonb language sql stable security definer set search_path = app as $$
  select coalesce(jsonb_agg(email), '[]'::jsonb) from app.staff where active and role = any (p_roles) $$;
create function app.api_request_create(p jsonb) returns jsonb language sql security definer set search_path = app as $$
  select app.rent_request_create((select id from app.listing where slug = p ->> 'slug'), app.uuid_of(p, 'account_id'), nullif(p ->> 'start', '')::date, nullif(p ->> 'end', '')::date, p ->> 'message')
    || jsonb_build_object('staff', app.staff_emails('admin', 'support')) $$;
create function app.api_request_view(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = app as $$
declare v jsonb; v_role text; v_me uuid := app.uuid_of(p, 'account_id'); v_id uuid := app.uuid_of(p, 'id');
begin
  select to_jsonb(x), 'lister' into v, v_role from app.v_request_for_lister x where x.id = v_id and x.lister_id = v_me;
  if v is null then select to_jsonb(x), 'renter' into v, v_role from app.v_request_for_renter x where x.id = v_id and x.renter_id = v_me; end if;
  if v is null then return null; end if;
  return jsonb_build_object('role', v_role, 'request', v, 'messages', (select coalesce(jsonb_agg(jsonb_build_object('from', from_role, 'body', body, 'at', at) order by at), '[]'::jsonb) from app.rent_request_message where request_id = v_id and not staff_only));
end $$;
create function app.api_request_answer(p jsonb) returns jsonb language sql security definer set search_path = app as $$
  select app.rent_request_answer(app.uuid_of(p, 'id'), 'lister', app.uuid_of(p, 'account_id'), p ->> 'action', p ->> 'note') || jsonb_build_object('staff', app.staff_emails('admin', 'support')) $$;
create function app.api_request_token_peek(p jsonb) returns jsonb language sql stable security definer set search_path = app as $$
  select to_jsonb(v) - 'lister_id' from app.v_request_for_lister v join app.rent_request q on q.id = v.id where q.answer_token_hash = app.token_hash(p ->> 'token') and q.status in ('new', 'needs_info') $$;
create function app.api_request_answer_token(p jsonb) returns jsonb language sql security definer set search_path = app as $$
  select app.rent_request_answer_by_token(p ->> 'token', p ->> 'action', p ->> 'note') || jsonb_build_object('staff', app.staff_emails('admin', 'support')) $$;
create function app.api_request_reply(p jsonb) returns jsonb language sql security definer set search_path = app as $$
  select app.rent_request_reply(app.uuid_of(p, 'id'), app.uuid_of(p, 'account_id'), p ->> 'body') $$;
create function app.api_request_cancel(p jsonb) returns jsonb language sql security definer set search_path = app as $$
  select app.rent_request_cancel(app.uuid_of(p, 'id'), app.uuid_of(p, 'account_id')) $$;

-- ------------------------------------------------------------------ leads, signals, game
create function app.api_lead_create(p jsonb) returns jsonb language sql security definer set search_path = app as $$
  select app.lead_create(p) || jsonb_build_object('staff', app.staff_emails('admin', 'support', 'marketing')) $$;
create function app.api_track(p jsonb) returns jsonb
language plpgsql security definer set search_path = app as $$
begin
  insert into app.visitor_signal (visitor, kind, path, referrer, utm, detail, brand_id)
  values (left(p ->> 'visitor', 64), left(p ->> 'kind', 40), left(p ->> 'path', 500), nullif(left(coalesce(p ->> 'referrer', ''), 300), ''), coalesce(p -> 'utm', '{}'::jsonb), coalesce(p -> 'detail', '{}'::jsonb), 'ajar');
  return jsonb_build_object('ok', true);
exception when check_violation then return jsonb_build_object('ok', false);
end $$;
create function app.api_game_draw(p jsonb) returns jsonb language sql security definer set search_path = app as $$ select app.game_draw(p ->> 'visitor') $$;
create function app.api_game_claim(p jsonb) returns jsonb language sql security definer set search_path = app as $$
  select app.game_claim(p ->> 'visitor', p ->> 'name', p ->> 'email', nullif(p ->> 'phone', ''), p ->> 'path') $$;
create function app.api_unsubscribe(p jsonb) returns jsonb language sql security definer set search_path = app as $$
  select jsonb_build_object('ok', true) from (select app.unsubscribe(p ->> 'email')) x $$;

-- ------------------------------------------------------------------ email outbox
create function app.api_outbox_enqueue(p jsonb) returns jsonb language sql security definer set search_path = app as $$
  with i as (insert into app.notification_outbox (to_address, subject, html, body_text, category, unsubscribe_url)
    select lower(r ->> 'to'), r ->> 'subject', r ->> 'html', r ->> 'text', coalesce(r ->> 'category', 'transactional'), r ->> 'unsubscribe_url' from jsonb_array_elements(coalesce(p -> 'rows', '[]'::jsonb)) r
    where r ->> 'to' ~ '^[^@\s]+@[^@\s]+$' returning 1)
  select jsonb_build_object('queued', (select count(*) from i)) $$;
create function app.api_outbox_due(p jsonb) returns jsonb language sql stable security definer set search_path = app as $$
  select jsonb_build_object(
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'to', to_address, 'subject', subject, 'html', html, 'text', body_text, 'category', category, 'attempts', attempts, 'unsubscribeUrl', unsubscribe_url)), '[]'::jsonb)
             from (select * from app.notification_outbox where status = 'queued' and send_after <= now() order by send_after limit least(coalesce((p ->> 'limit')::integer, 20), 50)) q),
    'suppressed', (select coalesce(jsonb_agg(address), '[]'::jsonb) from app.email_suppression where address in (select to_address from app.notification_outbox where status = 'queued' and send_after <= now())),
    'ses_today', (select count(*) from app.notification_outbox where provider = 'ses' and sent_at > date_trunc('day', now())),
    'resend_today', (select count(*) from app.notification_outbox where provider = 'resend' and sent_at > date_trunc('day', now())),
    'from_name', app.setting('email_from_name') #>> '{}', 'from_address', app.setting('email_from_address') #>> '{}',
    'ses_cap', app.setting_int('email_ses_daily_cap'), 'resend_cap', app.setting_int('email_resend_daily_cap')) $$;
create function app.api_outbox_result(p jsonb) returns jsonb
language plpgsql security definer set search_path = app as $$
declare r jsonb; n integer := 0;
begin
  for r in select * from jsonb_array_elements(coalesce(p -> 'results', '[]'::jsonb)) loop
    update app.notification_outbox set
      status = case r ->> 'status' when 'sent' then 'sent' when 'suppressed' then 'suppressed' when 'failed' then 'failed' else 'queued' end,
      attempts = attempts + case when r ->> 'status' in ('sent', 'failed', 'retry') then 1 else 0 end,
      provider = coalesce(r ->> 'provider', provider), message_id = coalesce(r ->> 'message_id', message_id), last_error = left(r ->> 'error', 300),
      sent_at = case when r ->> 'status' = 'sent' then now() else sent_at end,
      send_after = case when r ->> 'status' in ('retry', 'later') then now() + make_interval(secs => greatest(coalesce((r ->> 'delay_s')::integer, 60), 30)) else send_after end
    where id = (r ->> 'id')::uuid;
    n := n + 1;
  end loop;
  return jsonb_build_object('written', n);
end $$;

-- ------------------------------------------------------------------ the minute tick
create function app.api_tick(p jsonb) returns jsonb
language plpgsql security definer set search_path = app as $$
declare v_notices jsonb := '[]'::jsonb; r record; v_staff jsonb := app.staff_emails('admin', 'support');
begin
  delete from app.sso_jti where expires_at < now();
  delete from app.account_session where expires_at < now();
  delete from app.account_token where expires_at < now() - interval '7 days';
  perform app.rate_limit_purge();
  -- photos stuck in processing fail after 10 minutes so the lister can upload again
  update app.listing_photo set status = 'failed' where status = 'processing' and created_at < now() - interval '10 minutes';
  -- a request the first day of which has passed without an answer expires
  for r in update app.rent_request set status = 'expired', answer_token_hash = null where status in ('new', 'needs_info') and start_date < (now() at time zone 'America/Toronto')::date returning id, number loop
    update app.todo set done_at = now() where subject = 'request:' || r.id and done_at is null;
  end loop;
  -- requests waiting on the lister longer than the setting: staff step in
  for r in update app.rent_request q set waiting_alerted_at = now() where q.status = 'new' and q.waiting_alerted_at is null and q.created_at < now() - make_interval(hours => app.setting_int('request_expiry_hours'))
           returning q.id, q.number, (select title from app.listing where id = q.listing_id) as title loop
    insert into app.alert (staff_id, code, tier, title, body, url, grp) select s.id, 'request_waiting', 'normal', 'Rent request ' || r.number || ' is waiting for an answer', 'The lister has not answered. Call or answer for them.', '/staff/requests/' || r.id, 'requests'
      from app.staff s where s.active and s.role in ('admin', 'support');
    v_notices := v_notices || jsonb_build_object('code', 'staff_request_waiting', 'to', v_staff, 'data', jsonb_build_object('number', r.number, 'id', r.id, 'title', r.title));
  end loop;
  -- leads nobody took
  for r in update app.lead l set alerted_at = now() where l.status = 'new' and l.owner_id is null and l.alerted_at is null and (l.hold_until is null or l.hold_until < now())
             and l.created_at < now() - make_interval(mins => app.setting_int('lead_unassigned_minutes')) returning l.id loop
    insert into app.alert (staff_id, code, tier, title, body, url, grp) select s.id, 'lead_unassigned', 'urgent', 'A new lead has no owner', 'Take it or assign it.', '/staff/leads/' || r.id, 'leads'
      from app.staff s where s.active and s.role in ('admin', 'support', 'marketing');
  end loop;
  perform app.live_bump(array['alerts']);
  return jsonb_build_object('notices', v_notices);
end $$;
create function app.api_indexnow_due(p jsonb) returns jsonb language sql stable security definer set search_path = app as $$
  select jsonb_build_object('rows', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'path', path)), '[]'::jsonb) from (select id, path from app.indexnow_queue where sent_at is null order by queued_at limit 500) q)) $$;
create function app.api_indexnow_done(p jsonb) returns jsonb language sql security definer set search_path = app as $$
  with u as (update app.indexnow_queue set sent_at = now(), outcome = left(p ->> 'outcome', 60) where id in (select (x #>> '{}')::bigint from jsonb_array_elements(p -> 'ids') x) returning 1)
  select jsonb_build_object('n', (select count(*) from u)) $$;

-- ------------------------------------------------------------------ the gateway
create function app.api(p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = app as $$
declare v jsonb;
begin
  if p_name is null or not (p_name = any (array[
    'site_boot', 'listing_search', 'listing_get', 'seo_pages', 'media_access', 'rate',
    'account_register', 'account_lookup', 'session_create', 'session_get', 'session_delete', 'token_create', 'token_use', 'password_set', 'profile_update', 'lister_form', 'lister_apply', 'account_home',
    'listing_start', 'listing_mine', 'listing_save', 'photo_add', 'photo_update', 'photo_remove', 'listing_submit', 'listing_pause',
    'request_create', 'request_view', 'request_answer', 'request_token_peek', 'request_answer_token', 'request_reply', 'request_cancel',
    'lead_create', 'track', 'game_draw', 'game_claim', 'unsubscribe',
    'outbox_enqueue', 'outbox_due', 'outbox_result', 'tick', 'indexnow_due', 'indexnow_done',
    'staff_signin', 'staff_gate', 'jti', 'health',
    'int_changes', 'int_todos', 'int_alerts', 'int_activity', 'int_leads', 'int_lead', 'int_orders', 'int_order', 'int_money', 'int_customers_changes', 'int_customer', 'int_staff', 'int_staff_sync', 'int_revoke', 'int_action'
  ])) then raise exception 'That action is not available.' using errcode = '42883'; end if;
  execute format('select app.%I($1)', 'api_' || p_name) using coalesce(p, '{}'::jsonb) into v;
  return v;
end $$;
update app.schema_marker set version = 12, applied_at = now();
