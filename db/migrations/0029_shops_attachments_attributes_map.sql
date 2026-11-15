-- R2 marketplace pages: the lister's shop page (YP-05), files on a listing (YP-11), attributes and filters per category
-- (YP-12), search with a map and distance (YP-13) and an Admin acting as a lister, audited (YP-16). All new builds
-- (YORENT_PARITY); no exact address ever leaves the database on a public read.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare
  d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then
    raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120);
  end if;
  execute replace(d, p_old, p_new);
end $$;

insert into app.setting (key, value, label, grp, is_public) values
  ('single_vendor_handle', '""', 'Single-vendor store: the shop handle the home page opens (empty: the whole marketplace)', 'shops', true),
  ('listing_max_files', '5', 'Files a listing can carry (manuals, guides, size charts)', 'listings', true),
  ('maps_daily_cap', '5000', 'Map loads a day on the search page; above it the page shows the list only', 'maps', false),
  ('map_tiles_url', '"https://tile.openstreetmap.org/{z}/{x}/{y}.png"', 'Map pictures for the search page (an https address with {z}, {x} and {y}); change it to a paid tile service as traffic grows', 'maps', true),
  ('act_as_minutes', '30', 'Minutes an Admin may act as a member before signing in again', 'security', false);

-- ------------------------------------------------------------------ the shop page (YP-05)
create table app.shop (
  account_id  uuid primary key references app.account (id) on delete cascade,
  handle      text not null unique check (handle ~ '^[a-z0-9][a-z0-9-]{2,39}$'),
  name        text not null check (length(btrim(name)) between 2 and 80),
  bio         text not null default '' check (length(bio) <= 1500),
  place_id    text references app.place (id),
  logo_key    text check (logo_key is null or logo_key ~ '^shop/[a-z0-9/_.-]+$'),
  banner_key  text check (banner_key is null or banner_key ~ '^shop/[a-z0-9/_.-]+$'),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index shop_place on app.shop (place_id);
create trigger shop_touch before update on app.shop for each row execute function app.touch_updated();
create function app.shop_handle_for(a app.account) returns text language sql stable security definer set search_path = app, pg_temp as $$
  select h from (select left(trim(both '-' from regexp_replace(lower(coalesce(nullif(a.lister_answers ->> 'business_name', ''), app.first_name(a.name))), '[^a-z0-9]+', '-', 'g')), 30) as b) x,
    lateral (select case when length(x.b) >= 3 and not exists (select 1 from app.shop where handle = x.b) then x.b else coalesce(nullif(x.b, ''), 'shop') || '-' || substr(replace(a.id::text, '-', ''), 1, 6) end as h) y $$;
-- Median minutes from a request to the lister's first answer, over the last 90 days (null under 3 answers).
create function app.response_minutes(p_lister uuid) returns integer language sql stable security definer set search_path = app, pg_temp as $$
  select case when count(*) >= 3 then (percentile_cont(0.5) within group (order by extract(epoch from answered_at - created_at) / 60.0))::integer end
    from app.rent_request where lister_id = p_lister and answered_at is not null and answered_by in ('lister', 'instant') and created_at > now() - interval '90 days' $$;
-- The public shop: what the page shows. Never a phone, an email or an address; the area is the place's centre.
create function app.api_shop_get(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('handle', s.handle, 'name', app.mask_contact(s.name), 'bio', app.mask_contact(s.bio), 'logo', s.logo_key, 'banner', s.banner_key, 'updated_at', greatest(s.updated_at, (select max(updated_at) from app.listing where account_id = s.account_id and status = 'published')),
    'since', a.created_at, 'verified', a.email_verified_at is not null, 'first', app.first_name(a.name), 'response_minutes', app.response_minutes(a.id), 'rating', app.rating_of(null, a.id),
    'area', (select jsonb_build_object('id', pl.id, 'name', pl.name, 'lat', round(pl.lat, 2), 'lng', round(pl.lng, 2)) from app.place pl where pl.id = coalesce(s.place_id, (select place_id from app.listing where account_id = a.id and status = 'published' group by place_id order by count(*) desc limit 1))),
    'listings', (select coalesce(jsonb_agg(app.listing_card(l) order by l.published_at desc), '[]'::jsonb) from app.listing l where l.account_id = a.id and l.status = 'published'),
    'reviews', app.reviews_json(null, a.id, 10))
  from app.shop s join app.account a on a.id = s.account_id
  where s.handle = lower(p ->> 'handle') and a.suspended_at is null and a.lister_status = 'approved'
    and exists (select 1 from app.listing l where l.account_id = a.id and l.status = 'published') $$;
create function app.api_shop_mine(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce((select jsonb_build_object('handle', s.handle, 'name', s.name, 'bio', s.bio, 'place_id', s.place_id, 'logo', s.logo_key, 'banner', s.banner_key, 'exists', true) from app.shop s where s.account_id = a.id),
      jsonb_build_object('handle', app.shop_handle_for(a), 'name', coalesce(nullif(a.lister_answers ->> 'business_name', ''), app.first_name(a.name) || '''s rentals'), 'bio', coalesce(a.bio, ''), 'place_id', null, 'exists', false))
    || jsonb_build_object('live', exists (select 1 from app.listing l where l.account_id = a.id and l.status = 'published'), 'approved', a.lister_status = 'approved')
  from app.account a where a.id = app.uuid_of(p, 'account_id') $$;
create function app.api_shop_save(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare a app.account; v_handle text := lower(btrim(coalesce(p ->> 'handle', ''))); v_name text := btrim(coalesce(p ->> 'name', '')); v_bio text := btrim(coalesce(p ->> 'bio', '')); v_place text := nullif(p ->> 'place_id', '');
begin
  select * into a from app.account where id = app.uuid_of(p, 'account_id');
  if a.id is null or a.lister_status <> 'approved' then raise exception 'Your shop opens once your lister profile is approved.' using errcode = 'P0001'; end if;
  if v_handle !~ '^[a-z0-9][a-z0-9-]{2,39}$' then raise exception 'The shop address takes 3 to 40 letters, numbers or dashes.' using errcode = 'P0001'; end if;
  if v_handle in ('new', 'edit', 'admin', 'staff', 'ajar', 'search', 'account', 'api') then raise exception 'That shop address is taken. Choose another.' using errcode = 'P0001'; end if;
  if exists (select 1 from app.shop where handle = v_handle and account_id <> a.id) then raise exception 'That shop address is taken. Choose another.' using errcode = 'P0001'; end if;
  if length(v_name) < 2 then raise exception 'Give your shop a name.' using errcode = 'P0001'; end if;
  if app.has_contact(v_name) or app.has_contact(v_bio) then raise exception 'Keep phone numbers, emails and web addresses out of your shop. Renters reach you through Ajar.' using errcode = 'P0001'; end if;
  if v_place is not null and not exists (select 1 from app.place where id = v_place) then raise exception 'Choose your area from the list.' using errcode = 'P0001'; end if;
  insert into app.shop (account_id, handle, name, bio, place_id) values (a.id, v_handle, left(v_name, 80), left(v_bio, 1500), v_place)
    on conflict (account_id) do update set handle = excluded.handle, name = excluded.name, bio = excluded.bio, place_id = excluded.place_id;
  if (p ->> 'logo_key') is not null then update app.shop set logo_key = nullif(p ->> 'logo_key', '') where account_id = a.id; end if;
  if (p ->> 'banner_key') is not null then update app.shop set banner_key = nullif(p ->> 'banner_key', '') where account_id = a.id; end if;
  insert into app.indexnow_queue (path) values ('/shop/' || v_handle);
  return jsonb_build_object('handle', v_handle);
end $$;
-- Shops in the sitemap: approved listers with a live listing.
create function app.api_shop_pages(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('handle', s.handle, 'lastmod', greatest(s.updated_at, x.lm)) order by s.handle), '[]'::jsonb)
    from app.shop s join app.account a on a.id = s.account_id join lateral (select max(updated_at) lm from app.listing where account_id = s.account_id and status = 'published') x on x.lm is not null
   where a.suspended_at is null and a.lister_status = 'approved' $$;

-- ------------------------------------------------------------------ files on a listing (YP-11)
create table app.listing_attachment (
  id           uuid primary key default gen_random_uuid(),
  listing_id   uuid not null references app.listing (id) on delete cascade,
  storage_key  text not null unique check (storage_key ~ '^attach/[a-z0-9/_.-]+$'),
  label        text not null check (length(btrim(label)) between 1 and 80),
  content_type text not null check (content_type in ('application/pdf', 'image/jpeg', 'image/png')),
  bytes        integer not null check (bytes between 1 and 15728640),
  created_at   timestamptz not null default now()
);
create index listing_attachment_listing on app.listing_attachment (listing_id, created_at);
create function app.api_attachment_add(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare l app.listing; v uuid; v_label text := btrim(left(coalesce(p ->> 'label', ''), 80));
begin
  select * into l from app.listing where id = app.uuid_of(p, 'listing_id') and account_id = app.uuid_of(p, 'account_id') and status not in ('archived', 'rejected') for update;
  if l.id is null then raise exception 'That listing was not found.' using errcode = 'P0001'; end if;
  if (select count(*) from app.listing_attachment where listing_id = l.id) >= app.setting_int('listing_max_files') then raise exception 'A listing holds up to % files. Remove one to add another.', app.setting_int('listing_max_files') using errcode = 'P0001'; end if;
  if v_label = '' then v_label := 'Manual'; end if;
  if app.has_contact(v_label) then raise exception 'Keep contact details out of the file name.' using errcode = 'P0001'; end if;
  insert into app.listing_attachment (listing_id, storage_key, label, content_type, bytes) values (l.id, p ->> 'key', v_label, p ->> 'content_type', (p ->> 'bytes')::integer) returning id into v;
  update app.listing set updated_at = now() where id = l.id;
  return jsonb_build_object('id', v, 'key', p ->> 'key', 'label', v_label);
end $$;
create function app.api_attachment_remove(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_key text;
begin
  delete from app.listing_attachment x using app.listing l where x.id = app.uuid_of(p, 'id') and l.id = x.listing_id and l.account_id = app.uuid_of(p, 'account_id') returning x.storage_key into v_key;
  if v_key is null then raise exception 'That file was not found.' using errcode = 'P0001'; end if;
  return jsonb_build_object('key', v_key);
end $$;
-- Files are served after a check: a live listing's files and a live shop's pictures to everyone, the rest to the owner and staff.
select pg_temp.patch_fn('app.api_media_access(jsonb)'::regprocedure,
  $o$    'content_type', (select content_type from app.listing_photo where storage_key = p ->> 'key'))$o$,
  $n$    'content_type', (select content_type from app.listing_photo where storage_key = p ->> 'key'))
  || coalesce((select jsonb_build_object('ok', l.status = 'published' or l.account_id = app.uuid_of(p, 'account_id') or coalesce((p ->> 'staff')::boolean, false), 'content_type', x.content_type,
       'filename', regexp_replace(x.label, '[^A-Za-z0-9 ._-]+', '', 'g') || case x.content_type when 'application/pdf' then '.pdf' when 'image/png' then '.png' else '.jpg' end, 'download', true)
       from app.listing_attachment x join app.listing l on l.id = x.listing_id where x.storage_key = p ->> 'key'), '{}'::jsonb)
  || coalesce((select jsonb_build_object('ok', exists (select 1 from app.listing l where l.account_id = s.account_id and l.status = 'published') or s.account_id = app.uuid_of(p, 'account_id') or coalesce((p ->> 'staff')::boolean, false),
       'content_type', case when p ->> 'key' like '%.png' then 'image/png' else 'image/jpeg' end)
       from app.shop s where p ->> 'key' in (s.logo_key, s.banner_key)), '{}'::jsonb)$n$);
create function app.attachments_json(p_listing uuid) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'key', storage_key, 'label', label, 'type', content_type, 'bytes', bytes) order by created_at), '[]'::jsonb) from app.listing_attachment where listing_id = p_listing $$;

-- ------------------------------------------------------------------ attributes and filters per category (YP-12)
create table app.category_attribute (
  id          uuid primary key default gen_random_uuid(),
  category_id text not null references app.category (id) on delete cascade,
  key         text not null check (key ~ '^[a-z][a-z0-9_]{1,29}$'),
  label       text not null check (length(btrim(label)) between 2 and 60),
  kind        text not null check (kind in ('text', 'number', 'choice', 'yes_no')),
  choices     text[] not null default '{}' check (cardinality(choices) <= 40),
  required    boolean not null default false,
  is_filter   boolean not null default false,
  sort        integer not null default 100,
  active      boolean not null default true,
  unique (category_id, key),
  check (kind <> 'choice' or cardinality(choices) >= 2)
);
create table app.listing_attribute (
  listing_id   uuid not null references app.listing (id) on delete cascade,
  attribute_id uuid not null references app.category_attribute (id) on delete cascade,
  value        text not null check (length(value) between 1 and 120),
  primary key (listing_id, attribute_id)
);
create index listing_attribute_attr on app.listing_attribute (attribute_id, value);
create function app.attributes_json(p_category text, p_listing uuid default null) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'key', c.key, 'label', c.label, 'kind', c.kind, 'choices', to_jsonb(c.choices), 'required', c.required, 'is_filter', c.is_filter,
      'value', (select value from app.listing_attribute where listing_id = p_listing and attribute_id = c.id)) order by c.sort, c.label), '[]'::jsonb)
    from app.category_attribute c where c.category_id = p_category and c.active $$;
-- The value a lister typed, checked against the attribute's kind.
create function app.attribute_value(c app.category_attribute, v text) returns text language plpgsql immutable as $$
declare t text := btrim(coalesce(v, ''));
begin
  if t = '' then return null; end if;
  if c.kind = 'number' then
    if t !~ '^-?[0-9]+(\.[0-9]+)?$' then raise exception '% takes a number.', c.label using errcode = 'P0001'; end if;
  elsif c.kind = 'choice' then
    if not (t = any (c.choices)) then raise exception 'Choose % from the list.', lower(c.label) using errcode = 'P0001'; end if;
  elsif c.kind = 'yes_no' then
    if t not in ('yes', 'no') then raise exception 'Answer % with yes or no.', lower(c.label) using errcode = 'P0001'; end if;
  end if;
  return left(t, 120);
end $$;
create function app.api_attributes_save(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare l app.listing; c app.category_attribute; v text;
begin
  select * into l from app.listing where id = app.uuid_of(p, 'id') and account_id = app.uuid_of(p, 'account_id') and status not in ('archived', 'rejected') for update;
  if l.id is null then raise exception 'That listing was not found.' using errcode = 'P0001'; end if;
  for c in select * from app.category_attribute where category_id = l.category_id and active loop
    v := app.attribute_value(c, coalesce(p -> 'values', '{}'::jsonb) ->> c.key);
    if v is null then delete from app.listing_attribute where listing_id = l.id and attribute_id = c.id;
    else insert into app.listing_attribute (listing_id, attribute_id, value) values (l.id, c.id, v) on conflict (listing_id, attribute_id) do update set value = excluded.value; end if;
  end loop;
  delete from app.listing_attribute x where x.listing_id = l.id and not exists (select 1 from app.category_attribute ca where ca.id = x.attribute_id and ca.category_id = l.category_id);
  update app.listing set updated_at = now() where id = l.id;
  if l.status = 'published' then perform app.listing_touch_public(l); end if;
  return app.listing_mine_json(l);
end $$;
-- A listing must fill its category's required attributes before it can go live.
select pg_temp.patch_fn('app.listing_missing(uuid)'::regprocedure, $o$  return m;
end$o$, $n$  m := m || coalesce((select array_agg(c.label order by c.sort, c.label) from app.category_attribute c where c.category_id = l.category_id and c.active and c.required
    and not exists (select 1 from app.listing_attribute x where x.listing_id = l.id and x.attribute_id = c.id)), '{}');
  return m;
end$n$);
select pg_temp.patch_fn('app.listing_mine_json(app.listing)'::regprocedure, $o$'commission_bps', app.commission_bps_for(l.account_id, l.category_id),$o$,
  $n$'commission_bps', app.commission_bps_for(l.account_id, l.category_id), 'attributes', app.attributes_json(l.category_id, l.id), 'files', app.attachments_json(l.id),$n$);
-- The public listing shows its attributes and files.
select pg_temp.patch_fn('app.api_listing_get(jsonb)'::regprocedure, $o$'terms', app.mask_contact(l.terms),$o$,
  $n$'terms', app.mask_contact(l.terms), 'files', app.attachments_json(l.id), 'shop', (select handle from app.shop where account_id = l.account_id),
    'attributes', (select coalesce(jsonb_agg(jsonb_build_object('label', c.label, 'value', x.value) order by c.sort, c.label), '[]'::jsonb) from app.listing_attribute x join app.category_attribute c on c.id = x.attribute_id where x.listing_id = l.id and c.active),$n$);
-- Search filters by attribute; a category page gets its filter attributes with counts.
select pg_temp.patch_fn('app.api_listing_search(jsonb)'::regprocedure, $o$  v_rows jsonb; v_facts jsonb;$o$, $n$  v_rows jsonb; v_facts jsonb; v_attrs jsonb := case when jsonb_typeof(p -> 'attrs') = 'object' and p -> 'attrs' <> '{}'::jsonb then p -> 'attrs' end; v_filters jsonb := '[]'::jsonb;$n$);
select pg_temp.patch_fn('app.api_listing_search(jsonb)'::regprocedure, $o$or l.description ilike '%' || replace(replace(v_q, '%', ''), '_', '') || '%')
  ), o as ($o$, $n$or l.description ilike '%' || replace(replace(v_q, '%', ''), '_', '') || '%')
      and (v_attrs is null or not exists (select 1 from jsonb_each_text(v_attrs) f where not exists (select 1 from app.listing_attribute la join app.category_attribute ca on ca.id = la.attribute_id
        where la.listing_id = l.id and ca.key = f.key and ca.category_id = l.category_id and la.value = f.value)))
  ), o as ($n$);
select pg_temp.patch_fn('app.api_listing_search(jsonb)'::regprocedure, $o$  return jsonb_build_object('rows', v_rows, 'facts', v_facts, 'page', v_page, 'per', v_per);$o$,
  $n$  if v_cat is not null then
    select coalesce(jsonb_agg(jsonb_build_object('key', c.key, 'label', c.label, 'kind', c.kind, 'values', (select coalesce(jsonb_agg(jsonb_build_object('value', z.value, 'count', z.n) order by z.value), '[]'::jsonb)
        from (select x.value, count(*) n from app.listing_attribute x join app.listing l on l.id = x.listing_id where x.attribute_id = c.id and l.status = 'published' and (v_place is null or l.place_id = v_place) group by x.value) z)) order by c.sort, c.label), '[]'::jsonb)
      into v_filters from app.category_attribute c where c.category_id = v_cat and c.active and c.is_filter;
  end if;
  return jsonb_build_object('rows', v_rows, 'facts', v_facts, 'page', v_page, 'per', v_per, 'filters', v_filters);$n$);
-- Admin: the attributes of a category.
create function app.d_attributes(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('categories', (select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by sort) from app.category),
    'attributes', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'category_id', c.category_id, 'key', c.key, 'label', c.label, 'kind', c.kind, 'choices', to_jsonb(c.choices), 'required', c.required, 'is_filter', c.is_filter, 'sort', c.sort, 'active', c.active,
      'used', (select count(*) from app.listing_attribute x where x.attribute_id = c.id)) order by c.category_id, c.sort, c.label), '[]'::jsonb) from app.category_attribute c)) $$;
create function app.d_attribute_set(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_id uuid := app.uuid_of(p, 'id'); v_label text := btrim(coalesce(p ->> 'label', '')); v_key text; v_choices text[];
begin
  if coalesce((p ->> 'remove')::boolean, false) then update app.category_attribute set active = false where id = v_id; return jsonb_build_object('ok', true); end if;
  v_key := coalesce(nullif(p ->> 'key', ''), left(trim(both '_' from regexp_replace(lower(v_label), '[^a-z0-9]+', '_', 'g')), 30));
  select coalesce(array_agg(btrim(c)) filter (where btrim(c) <> ''), '{}') into v_choices from unnest(string_to_array(coalesce(p ->> 'choices', ''), ',')) c;
  if v_id is null then
    insert into app.category_attribute (category_id, key, label, kind, choices, required, is_filter, sort)
      values (p ->> 'category_id', v_key, v_label, coalesce(p ->> 'kind', 'text'), v_choices, coalesce((p ->> 'required')::boolean, false), coalesce((p ->> 'is_filter')::boolean, false), coalesce(nullif(p ->> 'sort', '')::integer, 100))
      returning id into v_id;
  else
    update app.category_attribute set label = v_label, kind = coalesce(p ->> 'kind', kind), choices = v_choices, required = coalesce((p ->> 'required')::boolean, false), is_filter = coalesce((p ->> 'is_filter')::boolean, false),
      sort = coalesce(nullif(p ->> 'sort', '')::integer, sort), active = true where id = v_id;
  end if;
  return jsonb_build_object('id', v_id);
exception
  when check_violation then raise exception 'Check the attribute: a label of 2 to 60 characters, and at least two choices for a list.' using errcode = 'P0001';
  when unique_violation then raise exception 'This category already has an attribute with that name.' using errcode = 'P0001';
  when foreign_key_violation then raise exception 'Choose a category.' using errcode = 'P0001';
end $$;

-- ------------------------------------------------------------------ search with a map and distance (YP-13)
create table app.map_load (day date primary key, n integer not null default 0);
create function app.km_between(a_lat numeric, a_lng numeric, b_lat numeric, b_lng numeric) returns numeric language sql immutable as $$
  select (6371 * 2 * asin(sqrt(power(sin(radians(b_lat - a_lat) / 2), 2) + cos(radians(a_lat)) * cos(radians(b_lat)) * power(sin(radians(b_lng - a_lng) / 2), 2))))::numeric $$;
-- p: category, q, bounds {s, w, n, e}, near (a place id) or lat and lng (the browser's location, rounded), sort (distance or newest).
-- Each row carries the area's centre (the place), never the pickup address.
create function app.api_map_search(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare v_cat text := nullif(p ->> 'category', ''); v_q text := nullif(btrim(left(coalesce(p ->> 'q', ''), 80)), ''); b jsonb := p -> 'bounds'; v_lat numeric; v_lng numeric; v_near text;
begin
  if nullif(p ->> 'near', '') is not null then select id, lat, lng into v_near, v_lat, v_lng from app.place where id = p ->> 'near' and lat is not null; end if;
  if v_lat is null and (p ->> 'lat') ~ '^-?[0-9.]+$' and (p ->> 'lng') ~ '^-?[0-9.]+$' then v_lat := round((p ->> 'lat')::numeric, 2); v_lng := round((p ->> 'lng')::numeric, 2); end if;
  return jsonb_build_object('near', case when v_lat is not null then jsonb_build_object('place', v_near, 'lat', v_lat, 'lng', v_lng) end,
    'rows', (select coalesce(jsonb_agg(x.j order by case when p ->> 'sort' = 'distance' and v_lat is not null then x.km end nulls last, x.published_at desc), '[]'::jsonb) from (
      select app.listing_card(l) || jsonb_build_object('area', jsonb_build_object('lat', round(pl.lat, 2), 'lng', round(pl.lng, 2), 'name', pl.name),
          'km', case when v_lat is not null then round(app.km_between(v_lat, v_lng, pl.lat, pl.lng), 1) end) as j,
        case when v_lat is not null then app.km_between(v_lat, v_lng, pl.lat, pl.lng) end as km, l.published_at
      from app.listing l join app.place pl on pl.id = l.place_id and pl.lat is not null
     where l.status = 'published' and (v_cat is null or l.category_id = v_cat)
       and (v_q is null or l.title ilike '%' || replace(replace(v_q, '%', ''), '_', '') || '%' or l.description ilike '%' || replace(replace(v_q, '%', ''), '_', '') || '%')
       and (jsonb_typeof(b) is distinct from 'object' or (pl.lat between (b ->> 's')::numeric and (b ->> 'n')::numeric and pl.lng between (b ->> 'w')::numeric and (b ->> 'e')::numeric))
     limit 200) x));
exception when invalid_text_representation then raise exception 'The map area could not be read.' using errcode = 'P0001';
end $$;
-- One map load counted; false once the day's cap is reached (the page then shows the list only).
create function app.api_map_load(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v integer; d date := (now() at time zone 'America/Toronto')::date;
begin
  insert into app.map_load (day, n) values (d, 1) on conflict (day) do update set n = app.map_load.n + 1 where app.map_load.n < coalesce(app.setting_int('maps_daily_cap'), 5000) returning n into v;
  return jsonb_build_object('ok', v is not null);
end $$;

-- ------------------------------------------------------------------ an Admin acts as a member (YP-16)
-- Only an Admin, for a short window, with a banner on every page. Every call made in that window is in the audit log
-- with the Admin as the actor and the member as the subject. Money, payout and password settings are refused.
create table app.act_as (
  id          uuid primary key default gen_random_uuid(),
  staff_id    uuid not null references app.staff (id) on delete cascade,
  account_id  uuid not null references app.account (id) on delete cascade,
  token_hash  text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  reason      text not null check (length(reason) between 3 and 300),
  started_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  ended_at    timestamptz
);
create index act_as_staff on app.act_as (staff_id, started_at desc);
create index act_as_account on app.act_as (account_id, started_at desc);
create function app.d_act_as_start(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare a app.account; v_id uuid; v_reason text := btrim(left(coalesce(p ->> 'reason', ''), 300));
begin
  perform app.need_role('admin');
  select * into a from app.account where id = app.uuid_of(p, 'account_id');
  if a.id is null then raise exception 'That member was not found.' using errcode = 'P0001'; end if;
  if length(v_reason) < 3 then raise exception 'Write why you are opening this account (for example: help with the first listing).' using errcode = 'P0001'; end if;
  if coalesce(p ->> 'token_hash', '') !~ '^[0-9a-f]{64}$' then raise exception 'That did not work. Try again.' using errcode = 'P0001'; end if;
  update app.act_as set ended_at = now() where staff_id = app.me() and ended_at is null;
  insert into app.act_as (staff_id, account_id, token_hash, reason, expires_at) values (app.me(), a.id, p ->> 'token_hash', v_reason, now() + make_interval(mins => coalesce(app.setting_int('act_as_minutes'), 30))) returning id into v_id;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'act_as.start', a.id::text, jsonb_build_object('reason', v_reason, 'session', v_id));
  return jsonb_build_object('id', v_id, 'minutes', coalesce(app.setting_int('act_as_minutes'), 30));
end $$;
create function app.api_act_as_get(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('staff_id', x.staff_id, 'staff_name', s.name, 'expires_at', x.expires_at, 'account', app.account_json(a))
    from app.act_as x join app.staff s on s.id = x.staff_id and s.active and (s.role = 'admin' or s.owner) join app.account a on a.id = x.account_id
   where x.token_hash = p ->> 'token_hash' and x.staff_id = app.uuid_of(p, 'staff_id') and x.ended_at is null and x.expires_at > now() $$;
create function app.api_act_as_end(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  with u as (update app.act_as set ended_at = now() where token_hash = p ->> 'token_hash' and ended_at is null returning staff_id, account_id),
  l as (insert into app.audit_log (actor, action, subject) select staff_id::text, 'act_as.end', account_id::text from u returning 1)
  select jsonb_build_object('ok', exists (select 1 from l)) $$;
-- The gateway: a call that carries _act_as runs only inside a live window of that Admin on that member, is audited,
-- and money, payout and password names are refused.
create function app.act_as_guard(p_name text, p jsonb) returns void language plpgsql security definer set search_path = app, pg_temp as $$
declare x app.act_as;
begin
  select * into x from app.act_as where staff_id = app.uuid_of(p, '_act_as') and account_id = app.uuid_of(p, 'account_id') and ended_at is null and expires_at > now()
    and exists (select 1 from app.staff s where s.id = staff_id and s.active and (s.role = 'admin' or s.owner));
  if x.id is null then raise exception 'Acting as this member has ended. Open the account again from the staff portal.' using errcode = '42501'; end if;
  if p_name = any (array['pay_begin', 'withdraw', 'password_set', 'session_create', 'session_delete', 'token_create', 'rental_cancel', 'request_offer_answer', 'review_create', 'review_reply', 'account_deletion_request', 'account_deletion_withdraw', 'push_register', 'push_unregister', 'push_set_topics', 'terms_begin']) then
    raise exception 'Payments, payouts and passwords are read-only while you act as a member.' using errcode = '42501';
  end if;
  insert into app.audit_log (actor, action, subject, detail) values (x.staff_id::text, 'act_as.' || p_name, x.account_id::text, jsonb_build_object('keys', (select coalesce(jsonb_agg(k), '[]') from jsonb_object_keys(p - '_act_as') k), 'session', x.id));
end $$;
select pg_temp.patch_fn('app.api(text, jsonb)'::regprocedure, $o$  execute format('select app.%I($1)', 'api_' || p_name) using coalesce(p, '{}'::jsonb) into v;$o$,
  $n$  if p ? '_act_as' then perform app.act_as_guard(p_name, p); p := p - '_act_as'; end if;
  execute format('select app.%I($1)', 'api_' || p_name) using coalesce(p, '{}'::jsonb) into v;$n$);
-- Staff: who acted as whom, newest first.
create function app.d_act_as_log(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'staff', s.name, 'account_id', a.id, 'member', a.name, 'reason', x.reason, 'started_at', x.started_at, 'ended_at', x.ended_at, 'expires_at', x.expires_at,
      'calls', (select count(*) from app.audit_log g where g.actor = x.staff_id::text and g.subject = x.account_id::text and g.action like 'act\_as.%' and g.action not in ('act_as.start', 'act_as.end') and g.at between x.started_at and coalesce(x.ended_at, x.expires_at))) order by x.started_at desc), '[]'::jsonb)
    from (select * from app.act_as where app.uuid_of(p, 'account_id') is null or account_id = app.uuid_of(p, 'account_id') order by started_at desc limit 50) x join app.staff s on s.id = x.staff_id join app.account a on a.id = x.account_id $$;

insert into app.api_allow (name) select unnest(array['shop_get', 'shop_mine', 'shop_save', 'shop_pages', 'attachment_add', 'attachment_remove', 'attributes_save', 'map_search', 'map_load', 'act_as_get', 'act_as_end']);
insert into app.door_allow (call, name) values ('admin_read', 'attributes'), ('admin_do', 'attribute_set'), ('admin_do', 'act_as_start'), ('admin_read', 'act_as_log');
select app.posture(array['shop', 'listing_attachment', 'category_attribute', 'listing_attribute', 'map_load', 'act_as']);
update app.schema_marker set version = 29, applied_at = now();
