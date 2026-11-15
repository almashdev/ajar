-- Marketplace parity, part 3: the master catalog and new-item requests (YP-24), requests for a quote (YP-25), seasonal,
-- weekday and lead-time price rules with a cap and a floor (YP-26, covered rows Lead-time pricing and Price limits),
-- compare up to four listings (YP-27), and collections, the home page slider and recommendations (YP-28). New builds
-- of YORENT_PARITY; written here (no source row covers them), see docs/changes.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

insert into app.setting (key, value, label, grp, is_public) values
  ('rfq_expiry_days', '7', 'Quote requests: days a request stays open for replies', 'quotes', false),
  ('rfq_max_listers', '25', 'Quote requests: the most listers one request goes to', 'quotes', false),
  ('rfq_open_max', '5', 'Quote requests: the most open requests one renter may have', 'quotes', false),
  ('price_cap_percent', '100', 'Price rules: the most a day price may rise on a day, in percent', 'pricing', false),
  ('price_floor_percent', '-50', 'Price rules: the most a day price may fall on a day, in percent', 'pricing', false),
  ('compare_max', '4', 'Compare: the most listings side by side', 'search', true);

-- ------------------------------------------------------------------ YP-24 master catalog
create table app.catalog_item (
  id               uuid primary key default gen_random_uuid(),
  category_id      text not null references app.category (id),
  name             text not null check (length(name) between 3 and 90),
  specs            text not null default '' check (length(specs) <= 4000),
  price_low_cents  integer check (price_low_cents is null or price_low_cents between 100 and 10000000),
  price_high_cents integer check (price_high_cents is null or price_high_cents between 100 and 10000000),
  status           text not null default 'active' check (status in ('active', 'requested', 'declined', 'retired')),
  requested_by     uuid references app.account (id) on delete set null,
  request_note     text check (request_note is null or length(request_note) <= 1000),
  decision_note    text check (decision_note is null or length(decision_note) <= 1000),
  decided_at       timestamptz,
  created_at       timestamptz not null default now(),
  check (price_low_cents is null or price_high_cents is null or price_low_cents <= price_high_cents)
);
create index catalog_item_category on app.catalog_item (category_id, status);
create index catalog_item_requested_by on app.catalog_item (requested_by);
create table app.catalog_photo (
  id           uuid primary key default gen_random_uuid(),
  item_id      uuid not null references app.catalog_item (id) on delete cascade,
  storage_key  text not null unique,
  content_type text not null,
  bytes        integer not null,
  sort         integer not null default 0,
  created_at   timestamptz not null default now()
);
create index catalog_photo_item on app.catalog_photo (item_id, sort);
alter table app.listing add column catalog_item_id uuid references app.catalog_item (id) on delete set null;
create index listing_catalog_item on app.listing (catalog_item_id);
insert into app.catalog_item (category_id, name, specs, price_low_cents, price_high_cents) values
  ('tools', 'Cordless drill driver, 18 volt', E'18 volt cordless drill driver with two batteries and a charger.\nKeyless chuck, two speeds, clutch for screws.\nComes with a case and a starter set of bits.', 1500, 3000),
  ('tools', 'Pressure washer, electric', E'Electric pressure washer for decks, driveways and siding.\nAbout 2000 PSI with a 7 metre hose and three nozzles.\nNeeds an outdoor outlet and a garden hose.', 3500, 6000),
  ('outdoor-camping', 'Four person dome tent', E'Dome tent that sleeps four, with a rain fly and a footprint.\nPoles, pegs and guy lines in a carry bag.\nSets up in about 15 minutes.', 2500, 4500),
  ('party-events', 'Folding table, 6 foot', E'Six foot folding table that seats six to eight.\nPlastic top, steel legs, folds in half to carry.', 800, 1500),
  ('cameras-electronics', 'Portable projector with screen', E'Portable projector for movie nights, with a 100 inch screen.\nHDMI input, built in speaker, remote.\nBring your own laptop or streaming stick.', 3000, 5500);

create function app.catalog_json(c app.catalog_item) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('id', c.id, 'category_id', c.category_id, 'category', (select name from app.category where id = c.category_id), 'name', c.name, 'specs', c.specs,
    'price_low_cents', c.price_low_cents, 'price_high_cents', c.price_high_cents, 'status', c.status, 'created_at', c.created_at, 'decision_note', c.decision_note, 'request_note', c.request_note,
    'photos', (select coalesce(jsonb_agg(jsonb_build_object('id', ph.id, 'key', ph.storage_key) order by ph.sort, ph.created_at), '[]'::jsonb) from app.catalog_photo ph where ph.item_id = c.id),
    'listings', (select count(*) from app.listing l where l.catalog_item_id = c.id and l.status = 'published')) $$;
create function app.api_catalog_browse(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object(
    'items', (select coalesce(jsonb_agg(app.catalog_json(c) order by c.name), '[]'::jsonb) from app.catalog_item c where c.status = 'active'
       and (nullif(p ->> 'category_id', '') is null or c.category_id = p ->> 'category_id')
       and (nullif(btrim(coalesce(p ->> 'q', '')), '') is null or c.name ilike '%' || btrim(p ->> 'q') || '%' or c.specs ilike '%' || btrim(p ->> 'q') || '%')),
    'mine', (select coalesce(jsonb_agg(app.catalog_json(c) order by c.created_at desc), '[]'::jsonb) from app.catalog_item c where c.requested_by = app.uuid_of(p, 'account_id')),
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by sort), '[]'::jsonb) from app.category where active)) $$;
create function app.api_catalog_request(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare a app.account; c app.catalog_item; v_low integer; v_high integer;
begin
  select * into a from app.account where id = app.uuid_of(p, 'account_id');
  if a.id is null or a.lister_status <> 'approved' then raise exception 'New catalog items are asked for by approved listers.' using errcode = 'P0001'; end if;
  if (select count(*) from app.catalog_item where requested_by = a.id and status = 'requested') >= 10 then raise exception 'You have 10 requests waiting. We answer those first.' using errcode = 'P0001'; end if;
  if length(btrim(coalesce(p ->> 'name', ''))) < 3 then raise exception 'Name the item (at least 3 characters).' using errcode = 'P0001'; end if;
  if not exists (select 1 from app.category where id = p ->> 'category_id' and active) then raise exception 'Choose a category.' using errcode = 'P0001'; end if;
  if exists (select 1 from app.catalog_item where lower(name) = lower(btrim(p ->> 'name')) and status in ('active', 'requested')) then raise exception 'That item is in the catalog already, or someone asked for it. Search the catalog for it.' using errcode = 'P0001'; end if;
  begin v_low := round(nullif(p ->> 'price_low', '')::numeric * 100)::integer; v_high := round(nullif(p ->> 'price_high', '')::numeric * 100)::integer; exception when others then raise exception 'Write the prices as numbers, like 25.' using errcode = 'P0001'; end;
  insert into app.catalog_item (category_id, name, specs, price_low_cents, price_high_cents, status, requested_by, request_note)
    values (p ->> 'category_id', btrim(p ->> 'name'), left(btrim(coalesce(p ->> 'specs', '')), 4000), v_low, v_high, 'requested', a.id, nullif(left(btrim(coalesce(p ->> 'note', '')), 1000), '')) returning * into c;
  insert into app.todo (title, priority, source, kind, role, url, subject) values ('Catalog request: ' || c.name, 3, 'catalog', 'catalog_request', 'marketing', '/staff/catalog', 'catalog:' || c.id);
  perform app.act('listing', 'A lister asked for a new catalog item: ' || c.name, '/staff/catalog', 'requested', 'catalog_item', c.id::text);
  return jsonb_build_object('id', c.id, 'notices', jsonb_build_array(jsonb_build_object('code', 'staff_catalog_request', 'to', app.staff_emails('admin', 'marketing'),
    'data', jsonb_build_object('name', c.name, 'category', (select name from app.category where id = c.category_id), 'note', coalesce(c.request_note, '')))));
exception when check_violation then raise exception 'Check the prices: from 1 dollar, the low price at most the high price.' using errcode = 'P0001';
end $$;
-- a listing started from a master item: name, category, specs and the low price are filled in; the server copies the stock photos
create function app.api_catalog_use(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare c app.catalog_item; v uuid;
begin
  select * into c from app.catalog_item where id = app.uuid_of(p, 'item_id') and status = 'active';
  if c.id is null then raise exception 'That catalog item was not found.' using errcode = 'P0001'; end if;
  v := (app.api_listing_start(p) ->> 'id')::uuid;
  update app.listing set title = c.name, category_id = c.category_id, description = c.specs, price_day_cents = coalesce(price_day_cents, c.price_low_cents), catalog_item_id = c.id, updated_at = now() where id = v;
  return jsonb_build_object('id', v, 'photos', (select coalesce(jsonb_agg(jsonb_build_object('key', ph.storage_key, 'content_type', ph.content_type) order by ph.sort, ph.created_at), '[]'::jsonb) from app.catalog_photo ph where ph.item_id = c.id));
end $$;
create function app.d_catalog(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object(
    'requests', (select coalesce(jsonb_agg(app.catalog_json(c) || jsonb_build_object('by', (select app.first_name(name) from app.account where id = c.requested_by)) order by c.created_at), '[]'::jsonb) from app.catalog_item c where c.status = 'requested'),
    'items', (select coalesce(jsonb_agg(app.catalog_json(c) order by c.category_id, c.name), '[]'::jsonb) from app.catalog_item c where c.status in ('active', 'retired')),
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by sort), '[]'::jsonb) from app.category where active)) $$;
create function app.d_catalog_save(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare c app.catalog_item; v_low integer; v_high integer;
begin
  perform app.need_role('admin', 'marketing');
  begin v_low := round(nullif(p ->> 'price_low', '')::numeric * 100)::integer; v_high := round(nullif(p ->> 'price_high', '')::numeric * 100)::integer; exception when others then raise exception 'Write the prices as numbers, like 25.' using errcode = 'P0001'; end;
  if app.uuid_of(p, 'id') is null then
    insert into app.catalog_item (category_id, name, specs, price_low_cents, price_high_cents) values (p ->> 'category_id', btrim(coalesce(p ->> 'name', '')), left(btrim(coalesce(p ->> 'specs', '')), 4000), v_low, v_high) returning * into c;
  else
    update app.catalog_item set name = coalesce(nullif(btrim(p ->> 'name'), ''), name), specs = coalesce(left(btrim(p ->> 'specs'), 4000), specs), price_low_cents = v_low, price_high_cents = v_high,
        status = case when p ->> 'status' in ('active', 'retired') and status in ('active', 'retired') then p ->> 'status' else status end
     where id = app.uuid_of(p, 'id') and status in ('active', 'retired') returning * into c;
    if c.id is null then raise exception 'That catalog item was not found.' using errcode = 'P0001'; end if;
  end if;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'catalog.save', c.id::text, jsonb_build_object('name', c.name, 'status', c.status));
  return jsonb_build_object('id', c.id);
exception
  when check_violation then raise exception 'Name it (3 to 90 characters) and check the prices: from 1 dollar, the low price at most the high price.' using errcode = 'P0001';
  when foreign_key_violation then raise exception 'Choose a category.' using errcode = 'P0001';
end $$;
create function app.d_catalog_decide(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare c app.catalog_item; a app.account; v_yes boolean := coalesce((p ->> 'approve')::boolean, false);
begin
  perform app.need_role('admin', 'marketing');
  if not v_yes and length(btrim(coalesce(p ->> 'note', ''))) < 10 then raise exception 'Write the reason the lister will read (at least 10 characters).' using errcode = 'P0001'; end if;
  update app.catalog_item set status = case when v_yes then 'active' else 'declined' end, decided_at = now(), decision_note = nullif(left(btrim(coalesce(p ->> 'note', '')), 1000), ''),
      name = case when v_yes then coalesce(nullif(btrim(p ->> 'name'), ''), name) else name end
   where id = app.uuid_of(p, 'id') and status = 'requested' returning * into c;
  if c.id is null then raise exception 'That request is already answered.' using errcode = 'P0001'; end if;
  update app.todo set done_at = now() where subject = 'catalog:' || c.id and done_at is null;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'catalog.' || c.status, c.id::text, jsonb_build_object('name', c.name));
  select * into a from app.account where id = c.requested_by;
  return jsonb_build_object('ok', true, 'notices', case when a.id is null then '[]'::jsonb else jsonb_build_array(jsonb_build_object('code', 'lister_catalog_decided', 'to', jsonb_build_array(a.email),
    'data', jsonb_build_object('first', app.first_name(a.name), 'name', c.name, 'approved', v_yes, 'reason', coalesce(c.decision_note, ''), 'item_id', c.id))) end);
end $$;
create function app.d_catalog_photo_add(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  perform app.need_role('admin', 'marketing');
  if not exists (select 1 from app.catalog_item where id = app.uuid_of(p, 'item_id') and status in ('active', 'requested')) then raise exception 'That catalog item was not found.' using errcode = 'P0001'; end if;
  if (select count(*) from app.catalog_photo where item_id = app.uuid_of(p, 'item_id')) >= 8 then raise exception 'Eight stock photos is the most for one item.' using errcode = 'P0001'; end if;
  if coalesce(p ->> 'key', '') !~ '^catalog/[a-f0-9]{32}/[a-f0-9]{32}\.(jpg|png)$' then raise exception 'That photo was not saved. Try again.' using errcode = 'P0001'; end if;
  insert into app.catalog_photo (item_id, storage_key, content_type, bytes, sort) values (app.uuid_of(p, 'item_id'), p ->> 'key', p ->> 'content_type', (p ->> 'bytes')::integer,
    (select coalesce(max(sort), 0) + 1 from app.catalog_photo where item_id = app.uuid_of(p, 'item_id')));
  return jsonb_build_object('ok', true);
end $$;
create function app.d_catalog_photo_remove(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_key text;
begin
  perform app.need_role('admin', 'marketing');
  delete from app.catalog_photo where id = app.uuid_of(p, 'id') returning storage_key into v_key;
  return jsonb_build_object('key', v_key);
end $$;
-- stock photos are public while their item is in the catalog; the media route also learns the catalog and handover folders
select pg_temp.patch_fn('app.api_media_access(jsonb)'::regprocedure,
  $o$       from app.handover_photo ph join app.handover h on h.id = ph.handover_id join app.rent_request q on q.id = h.request_id where ph.storage_key = p ->> 'key'), '{}'::jsonb) $o$,
  $n$       from app.handover_photo ph join app.handover h on h.id = ph.handover_id join app.rent_request q on q.id = h.request_id where ph.storage_key = p ->> 'key'), '{}'::jsonb)
  || coalesce((select jsonb_build_object('ok', c.status = 'active' or coalesce((p ->> 'staff')::boolean, false), 'content_type', ph.content_type)
       from app.catalog_photo ph join app.catalog_item c on c.id = ph.item_id where ph.storage_key = p ->> 'key'), '{}'::jsonb) $n$);

-- ------------------------------------------------------------------ YP-25 requests for a quote
create sequence app.quote_request_number start 1001;
create table app.quote_request (
  id          uuid primary key default gen_random_uuid(),
  number      text not null unique default ('Q-' || nextval('app.quote_request_number')),
  renter_id   uuid not null references app.account (id) on delete cascade,
  category_id text not null references app.category (id),
  place_id    text,
  title       text not null check (length(title) between 5 and 90),
  details     text not null check (length(details) between 20 and 2000),
  quantity    integer not null default 1 check (quantity between 1 and 500),
  start_date  date not null,
  end_date    date not null check (end_date >= start_date),
  delivery    boolean not null default false,
  status      text not null default 'open' check (status in ('open', 'accepted', 'closed', 'expired')),
  expires_at  timestamptz not null,
  request_id  uuid references app.rent_request (id) on delete set null,
  created_at  timestamptz not null default now()
);
create index quote_request_renter on app.quote_request (renter_id, created_at desc);
create index quote_request_open on app.quote_request (expires_at) where status = 'open';
create index quote_request_rental on app.quote_request (request_id);
create index quote_request_category on app.quote_request (category_id);
create table app.quote_invite (
  quote_request_id uuid not null references app.quote_request (id) on delete cascade,
  lister_id        uuid not null references app.account (id) on delete cascade,
  primary key (quote_request_id, lister_id)
);
create index quote_invite_lister on app.quote_invite (lister_id);
create table app.quote_reply (
  id               uuid primary key default gen_random_uuid(),
  quote_request_id uuid not null references app.quote_request (id) on delete cascade,
  lister_id        uuid not null references app.account (id) on delete cascade,
  listing_id       uuid not null references app.listing (id) on delete cascade,
  price_cents      integer not null check (price_cents between 100 and 50000000),
  note             text not null default '' check (length(note) <= 2000),
  status           text not null default 'sent' check (status in ('sent', 'accepted', 'declined', 'expired')),
  created_at       timestamptz not null default now(),
  unique (quote_request_id, lister_id)
);
create index quote_reply_lister on app.quote_reply (lister_id);
create index quote_reply_listing on app.quote_reply (listing_id);

create function app.api_rfq_create(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare a app.account; q app.quote_request; v_start date; v_end date; v_qty integer; v_to jsonb; v_today date := (now() at time zone 'America/Toronto')::date;
begin
  select * into a from app.account where id = app.uuid_of(p, 'account_id');
  if a.id is null then raise exception 'Sign in to ask for quotes.' using errcode = 'P0001'; end if;
  if a.suspended_at is not null then raise exception 'This account is suspended. Contact support.' using errcode = 'P0001'; end if;
  if a.email_verified_at is null then raise exception 'Confirm your email first. Check your inbox for the email from us.' using errcode = 'P0001'; end if;
  if (select count(*) from app.quote_request where renter_id = a.id and status = 'open') >= app.setting_int('rfq_open_max') then raise exception 'You have % open quote requests. Accept or close one first.', app.setting_int('rfq_open_max') using errcode = 'P0001'; end if;
  if not exists (select 1 from app.category where id = p ->> 'category_id' and active) then raise exception 'Choose a category.' using errcode = 'P0001'; end if;
  begin v_start := (p ->> 'start')::date; v_end := coalesce(nullif(p ->> 'end', '')::date, v_start); v_qty := coalesce(nullif(p ->> 'quantity', '')::integer, 1);
  exception when others then raise exception 'Check the dates and the quantity.' using errcode = 'P0001'; end;
  if v_start is null or v_start < v_today then raise exception 'Choose a first day from today on.' using errcode = 'P0001'; end if;
  if v_end < v_start then raise exception 'The last day must be on or after the first day.' using errcode = 'P0001'; end if;
  if v_end - v_start + 1 > app.setting_int('request_max_days') then raise exception 'A request can cover up to % days.', app.setting_int('request_max_days') using errcode = 'P0001'; end if;
  if length(btrim(coalesce(p ->> 'title', ''))) < 5 then raise exception 'Say what you need in a few words (at least 5 characters).' using errcode = 'P0001'; end if;
  if length(btrim(coalesce(p ->> 'details', ''))) < 20 then raise exception 'Describe what you need: how many, what for, any must-haves (at least 20 characters).' using errcode = 'P0001'; end if;
  insert into app.quote_request (renter_id, category_id, place_id, title, details, quantity, start_date, end_date, delivery, expires_at)
    values (a.id, p ->> 'category_id', nullif(p ->> 'place_id', ''), left(btrim(p ->> 'title'), 90), left(app.mask_contact(btrim(p ->> 'details')), 2000), v_qty, v_start, v_end,
            coalesce((p ->> 'delivery')::boolean, false), now() + make_interval(days => app.setting_int('rfq_expiry_days'))) returning * into q;
  -- the listers with a live listing in the category, those in the same area first
  insert into app.quote_invite (quote_request_id, lister_id)
    select q.id, x.account_id from (select l.account_id, bool_or(l.place_id = q.place_id) near, max(l.published_at) last from app.listing l join app.account o on o.id = l.account_id
       where l.status = 'published' and l.category_id = q.category_id and l.account_id <> a.id and o.suspended_at is null and o.deleted_at is null group by l.account_id) x
     order by x.near desc, x.last desc limit app.setting_int('rfq_max_listers');
  select coalesce(jsonb_agg(o.email), '[]'::jsonb) into v_to from app.quote_invite i join app.account o on o.id = i.lister_id where i.quote_request_id = q.id;
  perform app.act('request', 'Quote request ' || q.number || ' went to ' || jsonb_array_length(v_to) || ' listers', '/staff/quotes', 'created', 'quote_request', q.id::text);
  return jsonb_build_object('id', q.id, 'number', q.number, 'listers', jsonb_array_length(v_to), 'notices', jsonb_build_array(
    jsonb_build_object('code', 'renter_rfq_sent', 'to', jsonb_build_array(a.email), 'data', jsonb_build_object('first', app.first_name(a.name), 'title', q.title, 'number', q.number, 'id', q.id, 'listers', jsonb_array_length(v_to), 'expires_at', q.expires_at)))
    || case when jsonb_array_length(v_to) > 0 then jsonb_build_array(jsonb_build_object('code', 'lister_rfq_new', 'to', v_to, 'data', jsonb_build_object('title', q.title, 'number', q.number, 'id', q.id, 'quantity', q.quantity,
         'start_date', q.start_date, 'end_date', q.end_date, 'delivery', q.delivery, 'expires_at', q.expires_at))) else '[]'::jsonb end);
end $$;
create function app.rfq_reply_json(r app.quote_reply) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('id', r.id, 'price_cents', r.price_cents, 'note', r.note, 'status', r.status, 'created_at', r.created_at,
    'listing', (select app.listing_card(l) from app.listing l where l.id = r.listing_id),
    'lister', (select coalesce(s.name, app.first_name(o.name)) from app.account o left join app.shop s on s.account_id = o.id where o.id = r.lister_id),
    'rating', (select jsonb_build_object('count', count(*), 'average', round(avg(w.rating), 1)) from app.review w where w.lister_id = r.lister_id and w.status = 'published')) $$;
create function app.api_rfq_mine(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('quotes', (select coalesce(jsonb_agg(to_jsonb(q) - 'renter_id' || jsonb_build_object('category', (select name from app.category where id = q.category_id),
      'invited', (select count(*) from app.quote_invite i where i.quote_request_id = q.id),
      'replies', (select coalesce(jsonb_agg(app.rfq_reply_json(r) order by r.price_cents), '[]'::jsonb) from app.quote_reply r where r.quote_request_id = q.id)) order by q.created_at desc), '[]'::jsonb)
      from app.quote_request q where q.renter_id = app.uuid_of(p, 'account_id')),
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by sort), '[]'::jsonb) from app.category where active),
    'places', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name), '[]'::jsonb) from app.place where gta)) $$;
create function app.api_rfq_inbox(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('quotes', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'number', q.number, 'title', q.title, 'details', q.details, 'quantity', q.quantity, 'start_date', q.start_date, 'end_date', q.end_date,
      'delivery', q.delivery, 'status', q.status, 'expires_at', q.expires_at, 'created_at', q.created_at, 'category', (select name from app.category where id = q.category_id), 'place', (select name from app.place where id = q.place_id),
      'mine', (select jsonb_build_object('id', r.id, 'price_cents', r.price_cents, 'note', r.note, 'status', r.status, 'listing_id', r.listing_id) from app.quote_reply r where r.quote_request_id = q.id and r.lister_id = i.lister_id)) order by (q.status = 'open') desc, q.created_at desc), '[]'::jsonb)
      from app.quote_invite i join app.quote_request q on q.id = i.quote_request_id where i.lister_id = app.uuid_of(p, 'account_id') and q.created_at > now() - interval '90 days'),
    'listings', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'title', l.title, 'category_id', l.category_id, 'units', l.units) order by l.title), '[]'::jsonb) from app.listing l where l.account_id = app.uuid_of(p, 'account_id') and l.status = 'published')) $$;
create function app.api_rfq_reply(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare q app.quote_request; r app.quote_reply; a app.account; l app.listing; v_price integer;
begin
  select q0.* into q from app.quote_request q0 join app.quote_invite i on i.quote_request_id = q0.id and i.lister_id = app.uuid_of(p, 'account_id') where q0.id = app.uuid_of(p, 'id');
  if q.id is null then raise exception 'That quote request was not found.' using errcode = 'P0001'; end if;
  if q.status <> 'open' or q.expires_at < now() then raise exception 'This quote request is closed.' using errcode = 'P0001'; end if;
  select * into l from app.listing where id = app.uuid_of(p, 'listing_id') and account_id = app.uuid_of(p, 'account_id') and status = 'published';
  if l.id is null then raise exception 'Choose one of your live listings for this quote.' using errcode = 'P0001'; end if;
  begin v_price := round((p ->> 'price')::numeric * 100)::integer; exception when others then v_price := null; end;
  if v_price is null or v_price < 100 then raise exception 'Write your price for the whole rental, at least 1 dollar.' using errcode = 'P0001'; end if;
  insert into app.quote_reply (quote_request_id, lister_id, listing_id, price_cents, note) values (q.id, l.account_id, l.id, v_price, left(app.mask_contact(btrim(coalesce(p ->> 'note', ''))), 2000))
    on conflict (quote_request_id, lister_id) do update set listing_id = excluded.listing_id, price_cents = excluded.price_cents, note = excluded.note, created_at = now() where app.quote_reply.status = 'sent'
    returning * into r;
  if r.id is null then raise exception 'Your quote was already answered.' using errcode = 'P0001'; end if;
  select * into a from app.account where id = q.renter_id;
  return jsonb_build_object('id', r.id, 'notices', jsonb_build_array(jsonb_build_object('code', 'renter_rfq_reply', 'to', jsonb_build_array(a.email),
    'data', jsonb_build_object('first', app.first_name(a.name), 'title', q.title, 'number', q.number, 'id', q.id, 'item', l.title, 'amount_cents', v_price, 'currency', coalesce(app.setting('currency') #>> '{}', 'CAD')))));
end $$;
-- the renter accepts one reply: it becomes a rental at the quoted price, accepted by the lister, waiting for the renter to sign and pay
create function app.api_rfq_accept(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare q app.quote_request; r app.quote_reply; l app.listing; o app.account; v jsonb; qt jsonb; v_req app.rent_request;
begin
  select * into q from app.quote_request where id = app.uuid_of(p, 'id') and renter_id = app.uuid_of(p, 'account_id') for update;
  if q.id is null then raise exception 'That quote request was not found.' using errcode = 'P0001'; end if;
  if q.status <> 'open' or q.expires_at < now() then raise exception 'This quote request is closed.' using errcode = 'P0001'; end if;
  select * into r from app.quote_reply where id = app.uuid_of(p, 'reply_id') and quote_request_id = q.id and status = 'sent';
  if r.id is null then raise exception 'That quote was not found.' using errcode = 'P0001'; end if;
  select * into l from app.listing where id = r.listing_id;
  v := app.rental_create(jsonb_build_object('slug', l.slug, 'account_id', q.renter_id, 'start', q.start_date, 'end', q.end_date, 'units', least(q.quantity, l.units),
    'message', 'Booked from quote request ' || q.number || ': ' || q.title));
  select * into v_req from app.rent_request where id = (v ->> 'id')::uuid;
  qt := app.quote(l, v_req.start_date, v_req.end_date, v_req.units, null, r.price_cents);
  perform app.rental_price_set(v_req.id, qt);
  update app.rent_request set status = 'accepted', answered_at = now(), answered_by = 'lister', answer_token_hash = null, payment_mode = 'payment_by_link' where id = v_req.id;
  update app.todo set title = 'Quote ' || q.number || ' became rental ' || v_req.number || ': waiting for the renter to pay', priority = 3 where subject = 'request:' || v_req.id and done_at is null;
  update app.quote_request set status = 'accepted', request_id = v_req.id where id = q.id;
  update app.quote_reply set status = case when id = r.id then 'accepted' else 'declined' end where quote_request_id = q.id and status = 'sent';
  select * into o from app.account where id = r.lister_id;
  return jsonb_build_object('request_id', v_req.id, 'notices', jsonb_build_array(
    jsonb_build_object('code', 'rent_request_accepted', 'to', jsonb_build_array(v ->> 'renter_email'), 'data', v - 'token' || qt || jsonb_build_object('id', v_req.id)),
    jsonb_build_object('code', 'lister_rfq_accepted', 'to', jsonb_build_array(o.email), 'data', jsonb_build_object('first', app.first_name(o.name), 'title', l.title, 'number', v_req.number, 'id', v_req.id, 'quote', q.number,
      'start_date', v_req.start_date, 'end_date', v_req.end_date) || qt))
    || coalesce((select jsonb_agg(jsonb_build_object('code', 'lister_rfq_closed', 'to', jsonb_build_array(x.email), 'data', jsonb_build_object('first', app.first_name(x.name), 'title', q.title, 'number', q.number, 'chosen', true)))
         from app.quote_reply y join app.account x on x.id = y.lister_id where y.quote_request_id = q.id and y.status = 'declined'), '[]'::jsonb));
end $$;
create function app.api_rfq_close(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare q app.quote_request;
begin
  update app.quote_request set status = 'closed' where id = app.uuid_of(p, 'id') and renter_id = app.uuid_of(p, 'account_id') and status = 'open' returning * into q;
  if q.id is null then raise exception 'This quote request is already closed.' using errcode = 'P0001'; end if;
  update app.quote_reply set status = 'declined' where quote_request_id = q.id and status = 'sent';
  return jsonb_build_object('ok', true, 'notices', coalesce((select jsonb_agg(jsonb_build_object('code', 'lister_rfq_closed', 'to', jsonb_build_array(x.email), 'data', jsonb_build_object('first', app.first_name(x.name), 'title', q.title, 'number', q.number, 'chosen', false)))
    from app.quote_reply y join app.account x on x.id = y.lister_id where y.quote_request_id = q.id), '[]'::jsonb));
end $$;
create function app.d_quotes(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(x order by x ->> 'created_at' desc), '[]'::jsonb) from (select jsonb_build_object('id', q.id, 'number', q.number, 'title', q.title, 'status', q.status, 'quantity', q.quantity, 'start_date', q.start_date, 'end_date', q.end_date,
      'category', (select name from app.category where id = q.category_id), 'created_at', q.created_at, 'expires_at', q.expires_at, 'invited', (select count(*) from app.quote_invite i where i.quote_request_id = q.id),
      'replies', (select count(*) from app.quote_reply r where r.quote_request_id = q.id), 'low_cents', (select min(price_cents) from app.quote_reply r where r.quote_request_id = q.id),
      'request_id', q.request_id) x from app.quote_request q where q.created_at > now() - interval '120 days' order by q.created_at desc limit 200) y $$;

-- ------------------------------------------------------------------ YP-26 price rules: seasons, weekdays and booking lead time, within a cap and a floor
create table app.price_rule (
  id            uuid primary key default gen_random_uuid(),
  account_id    uuid references app.account (id) on delete cascade,
  category_id   text references app.category (id) on delete cascade,
  listing_id    uuid references app.listing (id) on delete cascade,
  name          text not null check (length(name) between 2 and 60),
  kind          text not null check (kind in ('season', 'weekday', 'lead')),
  start_date    date,
  end_date      date,
  weekdays      integer[] check (weekdays is null or weekdays <@ array[0, 1, 2, 3, 4, 5, 6]),
  lead_min_days integer check (lead_min_days is null or lead_min_days between 0 and 730),
  lead_max_days integer check (lead_max_days is null or lead_max_days between 0 and 730),
  percent       integer not null check (percent between -90 and 300 and percent <> 0),
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  check (kind <> 'season' or (start_date is not null and end_date is not null and end_date >= start_date)),
  check (kind <> 'weekday' or cardinality(weekdays) between 1 and 7),
  check (kind <> 'lead' or (lead_min_days is not null and lead_max_days is not null and lead_max_days >= lead_min_days)),
  check (listing_id is null or account_id is not null)
);
create index price_rule_account on app.price_rule (account_id);
create index price_rule_category on app.price_rule (category_id);
create index price_rule_listing on app.price_rule (listing_id);
-- the percent for one day: the most specific season or weekday rule (the listing's, the lister's for the category, the
-- lister's for all, the team's for the category, the team's for all), plus the most specific lead-time rule, held
-- between the floor and the cap
create function app.price_pct(l app.listing, p_day date, p_today date) returns integer language sql stable security definer set search_path = app, pg_temp as $$
  select greatest(app.setting_int('price_floor_percent'), least(app.setting_int('price_cap_percent'),
    coalesce((select r.percent from app.price_rule r where r.active and r.kind in ('season', 'weekday')
        and (r.listing_id = l.id or (r.listing_id is null and r.account_id = l.account_id and (r.category_id is null or r.category_id = l.category_id)) or (r.account_id is null and (r.category_id is null or r.category_id = l.category_id)))
        and ((r.kind = 'season' and p_day between r.start_date and r.end_date) or (r.kind = 'weekday' and extract(dow from p_day)::integer = any (r.weekdays)))
      order by (r.listing_id is not null) desc, (r.account_id is not null) desc, (r.category_id is not null) desc, (r.kind = 'season') desc, r.created_at desc limit 1), 0)
  + coalesce((select r.percent from app.price_rule r where r.active and r.kind = 'lead'
        and (r.listing_id = l.id or (r.listing_id is null and r.account_id = l.account_id and (r.category_id is null or r.category_id = l.category_id)) or (r.account_id is null and (r.category_id is null or r.category_id = l.category_id)))
        and (p_day - p_today) between r.lead_min_days and r.lead_max_days
      order by (r.listing_id is not null) desc, (r.account_id is not null) desc, (r.category_id is not null) desc, r.created_at desc limit 1), 0))) $$;
select pg_temp.patch_fn('app.quote(app.listing,date,date,integer,numeric,integer)'::regprocedure,
  $o$  v_units integer := greatest(coalesce(p_units, 1), 1);$o$, $n$  v_units integer := greatest(coalesce(p_units, 1), 1); v_adj integer := 0;$n$);
select pg_temp.patch_fn('app.quote(app.listing,date,date,integer,numeric,integer)'::regprocedure,
  $o$  v_sub := coalesce(p_subtotal_override, v_unit * v_units);$o$,
  $n$  -- price rules (YP-26): the average percent of the charged days moves the day-priced rental
  if p_hours is null and p_subtotal_override is null then
    select coalesce(round(avg(app.price_pct(l, d::date, (now() at time zone 'America/Toronto')::date))), 0) into v_adj
      from generate_series(p_start, p_end, interval '1 day') d where not (app.setting_bool('skip_closed_days') and app.is_closed(l, d::date));
    v_unit := v_unit + round(v_unit * v_adj / 100.0)::integer;
  end if;
  v_sub := coalesce(p_subtotal_override, v_unit * v_units);$n$);
select pg_temp.patch_fn('app.quote(app.listing,date,date,integer,numeric,integer)'::regprocedure,
  $o$'units', v_units, 'subtotal_cents', v_sub,$o$, $n$'units', v_units, 'price_adjust_percent', v_adj, 'subtotal_cents', v_sub,$n$);
create function app.price_rule_from(p jsonb, p_account uuid) returns app.price_rule language plpgsql stable security definer set search_path = app, pg_temp as $$
declare r app.price_rule; v_days integer[];
begin
  r.id := coalesce(app.uuid_of(p, 'id'), gen_random_uuid()); r.account_id := p_account; r.name := btrim(coalesce(p ->> 'name', '')); r.kind := p ->> 'kind';
  r.category_id := nullif(p ->> 'category_id', ''); r.listing_id := app.uuid_of(p, 'listing_id'); r.active := true; r.created_at := now();
  begin
    r.percent := (p ->> 'percent')::integer;
    r.start_date := nullif(p ->> 'start_date', '')::date; r.end_date := nullif(p ->> 'end_date', '')::date;
    r.lead_min_days := nullif(p ->> 'lead_min_days', '')::integer; r.lead_max_days := nullif(p ->> 'lead_max_days', '')::integer;
    select array_agg(distinct x::integer order by x::integer) into v_days from regexp_split_to_table(coalesce(p ->> 'weekdays', ''), '[ ,]+') x where x ~ '^[0-6]$';
  exception when others then raise exception 'Check the percent, the dates and the days: numbers only.' using errcode = 'P0001'; end;
  r.weekdays := v_days;
  if length(r.name) < 2 then raise exception 'Name the rule, like Summer weekends.' using errcode = 'P0001'; end if;
  if r.percent is null or r.percent = 0 or r.percent not between -90 and 300 then raise exception 'Write a percent between -90 and 300, not 0. A minus is a discount.' using errcode = 'P0001'; end if;
  if r.kind = 'season' and (r.start_date is null or r.end_date is null or r.end_date < r.start_date) then raise exception 'A season needs a first and a last day.' using errcode = 'P0001'; end if;
  if r.kind = 'weekday' and coalesce(cardinality(r.weekdays), 0) = 0 then raise exception 'Tick at least one day of the week.' using errcode = 'P0001'; end if;
  if r.kind = 'lead' and (r.lead_min_days is null or r.lead_max_days is null or r.lead_max_days < r.lead_min_days) then raise exception 'Write how many days ahead, from and to, like 0 to 2 for last minute.' using errcode = 'P0001'; end if;
  if r.kind not in ('season', 'weekday', 'lead') then raise exception 'Choose the kind of rule.' using errcode = 'P0001'; end if;
  if r.kind <> 'season' then r.start_date := null; r.end_date := null; end if;
  if r.kind <> 'weekday' then r.weekdays := null; end if;
  if r.kind <> 'lead' then r.lead_min_days := null; r.lead_max_days := null; end if;
  return r;
end $$;
create function app.price_rule_json(r app.price_rule) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select to_jsonb(r) || jsonb_build_object('category', (select name from app.category where id = r.category_id), 'listing', (select title from app.listing where id = r.listing_id)) $$;
create function app.api_price_rules_mine(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('mine', (select coalesce(jsonb_agg(app.price_rule_json(r) order by r.created_at desc), '[]'::jsonb) from app.price_rule r where r.account_id = app.uuid_of(p, 'account_id') and r.active),
    'team', (select coalesce(jsonb_agg(app.price_rule_json(r) order by r.created_at desc), '[]'::jsonb) from app.price_rule r where r.account_id is null and r.active
       and (r.category_id is null or r.category_id in (select category_id from app.listing where account_id = app.uuid_of(p, 'account_id') and status <> 'archived'))),
    'listings', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'title', l.title) order by l.title), '[]'::jsonb) from app.listing l where l.account_id = app.uuid_of(p, 'account_id') and l.status <> 'archived' and l.title <> ''),
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by sort), '[]'::jsonb) from app.category where active),
    'cap', app.setting_int('price_cap_percent'), 'floor', app.setting_int('price_floor_percent')) $$;
create function app.api_price_rule_save(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare r app.price_rule; v_me uuid := app.uuid_of(p, 'account_id');
begin
  if coalesce((p ->> 'remove')::boolean, false) then
    update app.price_rule set active = false where id = app.uuid_of(p, 'id') and account_id = v_me;
    return jsonb_build_object('ok', true);
  end if;
  if not exists (select 1 from app.account where id = v_me and lister_status = 'approved') then raise exception 'Price rules are for approved listers.' using errcode = 'P0001'; end if;
  if app.uuid_of(p, 'listing_id') is not null and not exists (select 1 from app.listing where id = app.uuid_of(p, 'listing_id') and account_id = v_me) then raise exception 'That listing was not found.' using errcode = 'P0001'; end if;
  if (select count(*) from app.price_rule where account_id = v_me and active) >= 50 then raise exception 'Fifty rules is the most. Remove one you no longer use.' using errcode = 'P0001'; end if;
  r := app.price_rule_from(p, v_me);
  delete from app.price_rule where id = r.id and account_id = v_me;
  insert into app.price_rule select r.*;
  return jsonb_build_object('id', r.id);
end $$;
create function app.d_price_rules(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('team', (select coalesce(jsonb_agg(app.price_rule_json(r) order by r.created_at desc), '[]'::jsonb) from app.price_rule r where r.account_id is null and r.active),
    'listers', (select count(*) from app.price_rule where account_id is not null and active),
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by sort), '[]'::jsonb) from app.category where active),
    'cap', app.setting_int('price_cap_percent'), 'floor', app.setting_int('price_floor_percent')) $$;
create function app.d_price_rule_save(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare r app.price_rule; v_to jsonb;
begin
  perform app.need_role('admin', 'marketing');
  if coalesce((p ->> 'remove')::boolean, false) then
    update app.price_rule set active = false where id = app.uuid_of(p, 'id') and account_id is null;
    insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'price_rule.remove', p ->> 'id', '{}'::jsonb);
    return jsonb_build_object('ok', true);
  end if;
  r := app.price_rule_from(p - 'listing_id', null);
  delete from app.price_rule where id = r.id and account_id is null;
  insert into app.price_rule select r.*;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'price_rule.save', r.id::text, jsonb_build_object('name', r.name, 'kind', r.kind, 'percent', r.percent, 'category_id', r.category_id));
  -- listers whose live listings it changes are told (email and an update)
  select coalesce(jsonb_agg(distinct o.email), '[]'::jsonb) into v_to from app.listing l join app.account o on o.id = l.account_id
   where l.status = 'published' and (r.category_id is null or l.category_id = r.category_id) and o.deleted_at is null;
  return jsonb_build_object('id', r.id, 'notices', case when jsonb_array_length(v_to) > 0 then jsonb_build_array(jsonb_build_object('code', 'lister_price_rule_team', 'to', v_to,
    'data', jsonb_build_object('name', r.name, 'percent', r.percent, 'kind', r.kind, 'category', coalesce((select name from app.category where id = r.category_id), 'every category'),
      'start_date', r.start_date, 'end_date', r.end_date))) else '[]'::jsonb end);
end $$;

-- ------------------------------------------------------------------ YP-27 compare up to four
create function app.api_compare(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare v_slugs text[]; v_max integer := coalesce(app.setting_int('compare_max'), 4);
begin
  select array_agg(s order by n) into v_slugs from (select s, min(n) n from jsonb_array_elements_text(coalesce(p -> 'slugs', '[]'::jsonb)) with ordinality x(s, n) where s ~ '^[a-z0-9-]{3,120}$' group by s) y;
  if coalesce(cardinality(v_slugs), 0) > v_max then raise exception 'Compare up to % listings. Take one out first.', v_max using errcode = 'P0001'; end if;
  return (select coalesce(jsonb_agg(app.listing_card(l) || jsonb_build_object('deposit_cents', coalesce(c.deposit_cents, 0) * 1, 'min_days', l.min_days, 'units', l.units, 'rent_mode', l.rent_mode, 'price_hour_cents', l.price_hour_cents,
      'instant_book', l.instant_book, 'rating', (select jsonb_build_object('count', count(*), 'average', round(avg(w.rating), 1)) from app.review w where w.listing_id = l.id and w.status = 'published'),
      'attributes', (select coalesce(jsonb_object_agg(a.label, v.value), '{}'::jsonb) from app.listing_attribute v join app.category_attribute a on a.id = v.attribute_id where v.listing_id = l.id))
      order by array_position(v_slugs, l.slug)), '[]'::jsonb)
    from app.listing l left join app.category c on c.id = l.category_id where l.slug = any (v_slugs) and l.status = 'published');
end $$;

-- ------------------------------------------------------------------ YP-28 collections, the home slider and recommendations
create table app.collection (
  id              uuid primary key default gen_random_uuid(),
  slug            text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{2,79}$'),
  title           text not null check (length(title) between 3 and 70),
  blurb           text not null default '' check (length(blurb) <= 600),
  seo_title       text check (seo_title is null or length(seo_title) between 20 and 60),
  seo_description text check (seo_description is null or length(seo_description) between 70 and 160),
  status          text not null default 'draft' check (status in ('draft', 'live')),
  sort            integer not null default 100,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create table app.collection_item (
  collection_id uuid not null references app.collection (id) on delete cascade,
  listing_id    uuid not null references app.listing (id) on delete cascade,
  sort          integer not null default 0,
  added_at      timestamptz not null default now(),
  primary key (collection_id, listing_id)
);
create index collection_item_listing on app.collection_item (listing_id);
create table app.home_slide (
  id            uuid primary key default gen_random_uuid(),
  collection_id uuid references app.collection (id) on delete cascade,
  title         text not null check (length(title) between 3 and 70),
  body          text not null default '' check (length(body) <= 200),
  link_path     text check (link_path is null or link_path ~ '^/[a-z0-9/_-]*$'),
  sort          integer not null default 100,
  active        boolean not null default true,
  starts_on     date,
  ends_on       date,
  created_at    timestamptz not null default now(),
  check (collection_id is not null or link_path is not null)
);
create index home_slide_collection on app.home_slide (collection_id);
create table app.listing_reco (
  listing_id uuid not null references app.listing (id) on delete cascade,
  reco_id    uuid not null references app.listing (id) on delete cascade,
  sort       integer not null default 0,
  primary key (listing_id, reco_id),
  check (listing_id <> reco_id)
);
create index listing_reco_reco on app.listing_reco (reco_id);

create function app.api_collections(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('slug', c.slug, 'title', c.title, 'blurb', c.blurb, 'count', x.n, 'lastmod', greatest(c.updated_at, x.last),
      'photo', (select app.listing_card(l) -> 'photo' from app.collection_item i join app.listing l on l.id = i.listing_id where i.collection_id = c.id and l.status = 'published' order by i.sort, i.added_at limit 1)) order by c.sort, c.title), '[]'::jsonb)
    from app.collection c cross join lateral (select count(*) n, max(l.updated_at) last from app.collection_item i join app.listing l on l.id = i.listing_id where i.collection_id = c.id and l.status = 'published') x
   where c.status = 'live' and x.n > 0 $$;
create function app.api_collection_get(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select to_jsonb(c) - 'id' - 'status' - 'sort' || jsonb_build_object('listings', (select coalesce(jsonb_agg(app.listing_card(l) order by i.sort, i.added_at), '[]'::jsonb)
      from app.collection_item i join app.listing l on l.id = i.listing_id where i.collection_id = c.id and l.status = 'published'))
    from app.collection c where c.slug = p ->> 'slug' and c.status = 'live' $$;
create function app.api_home_slides(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'title', s.title, 'body', s.body, 'href', coalesce(s.link_path, '/collections/' || c.slug),
      'photo', (select app.listing_card(l) -> 'photo' from app.collection_item i join app.listing l on l.id = i.listing_id where i.collection_id = s.collection_id and l.status = 'published' order by i.sort, i.added_at limit 1)) order by s.sort, s.created_at), '[]'::jsonb)
    from app.home_slide s left join app.collection c on c.id = s.collection_id
   where s.active and (s.starts_on is null or s.starts_on <= (now() at time zone 'America/Toronto')::date) and (s.ends_on is null or s.ends_on >= (now() at time zone 'America/Toronto')::date)
     and (s.collection_id is null or (c.status = 'live' and exists (select 1 from app.collection_item i join app.listing l on l.id = i.listing_id where i.collection_id = c.id and l.status = 'published'))) $$;
create function app.api_listing_recos(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(app.listing_card(r) order by x.sort), '[]'::jsonb) from app.listing l join app.listing_reco x on x.listing_id = l.id join app.listing r on r.id = x.reco_id
   where l.slug = p ->> 'slug' and r.status = 'published' $$;
-- one listing per line, as its address on the site or its slug
create function app.slugs_from(p_text text) returns text[] language sql immutable as $$
  select coalesce(array_agg(s order by n), '{}') from (select min(n) n, s from (select n, lower(regexp_replace(btrim(t), '^.*/listing/', '')) s from unnest(string_to_array(coalesce(p_text, ''), E'\n')) with ordinality x(t, n)) y where s <> '' group by s) z $$;
create function app.d_collections(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('collections', (select coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object('slugs', (select coalesce(jsonb_agg(l.slug order by i.sort, i.added_at), '[]'::jsonb) from app.collection_item i join app.listing l on l.id = i.listing_id where i.collection_id = c.id),
        'live_count', (select count(*) from app.collection_item i join app.listing l on l.id = i.listing_id where i.collection_id = c.id and l.status = 'published')) order by c.sort, c.title), '[]'::jsonb) from app.collection c),
    'slides', (select coalesce(jsonb_agg(to_jsonb(s) order by s.sort, s.created_at), '[]'::jsonb) from app.home_slide s),
    'recos', (select coalesce(jsonb_agg(jsonb_build_object('slug', l.slug, 'title', l.title, 'recos', (select jsonb_agg(r.slug order by x.sort) from app.listing_reco x join app.listing r on r.id = x.reco_id where x.listing_id = l.id)) order by l.title), '[]'::jsonb)
       from app.listing l where exists (select 1 from app.listing_reco x where x.listing_id = l.id))) $$;
create function app.d_collection_save(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare c app.collection; v_slugs text[] := app.slugs_from(p ->> 'listings'); v_bad text; v_to jsonb;
begin
  perform app.need_role('admin', 'marketing');
  if coalesce((p ->> 'remove')::boolean, false) then
    delete from app.collection where id = app.uuid_of(p, 'id') returning * into c;
    insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'collection.remove', p ->> 'id', jsonb_build_object('title', c.title));
    return jsonb_build_object('ok', true);
  end if;
  select s into v_bad from unnest(v_slugs) s where not exists (select 1 from app.listing where slug = s) limit 1;
  if v_bad is not null then raise exception 'No listing has the address %. Paste each listing''s address, one per line.', v_bad using errcode = 'P0001'; end if;
  if app.uuid_of(p, 'id') is null then
    insert into app.collection (slug, title, blurb, seo_title, seo_description, status, sort)
      values (coalesce(nullif(app.slugify(p ->> 'slug'), ''), app.slugify(p ->> 'title')), btrim(coalesce(p ->> 'title', '')), btrim(coalesce(p ->> 'blurb', '')), nullif(btrim(coalesce(p ->> 'seo_title', '')), ''),
              nullif(btrim(coalesce(p ->> 'seo_description', '')), ''), coalesce(nullif(p ->> 'status', ''), 'draft'), coalesce(nullif(p ->> 'sort', '')::integer, 100)) returning * into c;
  else
    update app.collection set title = btrim(coalesce(p ->> 'title', title)), blurb = btrim(coalesce(p ->> 'blurb', blurb)), seo_title = nullif(btrim(coalesce(p ->> 'seo_title', '')), ''),
        seo_description = nullif(btrim(coalesce(p ->> 'seo_description', '')), ''), status = coalesce(nullif(p ->> 'status', ''), status), sort = coalesce(nullif(p ->> 'sort', '')::integer, sort), updated_at = now()
     where id = app.uuid_of(p, 'id') returning * into c;
    if c.id is null then raise exception 'That collection was not found.' using errcode = 'P0001'; end if;
  end if;
  -- the listers of listings newly in a live collection are told
  select coalesce(jsonb_agg(jsonb_build_object('code', 'lister_in_collection', 'to', jsonb_build_array(o.email), 'data', jsonb_build_object('first', app.first_name(o.name), 'title', l.title, 'collection', c.title, 'slug', c.slug))), '[]'::jsonb) into v_to
    from app.listing l join app.account o on o.id = l.account_id
   where c.status = 'live' and l.slug = any (v_slugs) and l.status = 'published' and not exists (select 1 from app.collection_item i where i.collection_id = c.id and i.listing_id = l.id);
  delete from app.collection_item i using app.listing l where i.collection_id = c.id and l.id = i.listing_id and not (l.slug = any (v_slugs));
  insert into app.collection_item (collection_id, listing_id, sort) select c.id, l.id, array_position(v_slugs, l.slug) from app.listing l where l.slug = any (v_slugs)
    on conflict (collection_id, listing_id) do update set sort = excluded.sort;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'collection.save', c.id::text, jsonb_build_object('title', c.title, 'status', c.status, 'listings', cardinality(v_slugs)));
  return jsonb_build_object('id', c.id, 'slug', c.slug, 'notices', v_to);
exception
  when unique_violation then raise exception 'Another collection has that address. Change the title or the address.' using errcode = 'P0001';
  when check_violation then raise exception 'Check the collection: a title of 3 to 70 characters, a search title of 20 to 60, a search description of 70 to 160.' using errcode = 'P0001';
end $$;
create function app.d_slide_save(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v uuid;
begin
  perform app.need_role('admin', 'marketing');
  if coalesce((p ->> 'remove')::boolean, false) then delete from app.home_slide where id = app.uuid_of(p, 'id'); return jsonb_build_object('ok', true); end if;
  if app.uuid_of(p, 'id') is not null then delete from app.home_slide where id = app.uuid_of(p, 'id'); end if;
  insert into app.home_slide (id, collection_id, title, body, link_path, sort, active, starts_on, ends_on)
    values (coalesce(app.uuid_of(p, 'id'), gen_random_uuid()), app.uuid_of(p, 'collection_id'), btrim(coalesce(p ->> 'title', '')), btrim(coalesce(p ->> 'body', '')), nullif(btrim(coalesce(p ->> 'link_path', '')), ''),
            coalesce(nullif(p ->> 'sort', '')::integer, 100), coalesce((p ->> 'active')::boolean, true), nullif(p ->> 'starts_on', '')::date, nullif(p ->> 'ends_on', '')::date) returning id into v;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'slide.save', v::text, jsonb_build_object('title', p ->> 'title'));
  return jsonb_build_object('id', v);
exception
  when check_violation then raise exception 'A slide needs a title of 3 to 70 characters and a collection or a page address that starts with /.' using errcode = 'P0001';
  when invalid_datetime_format or invalid_text_representation then raise exception 'Check the dates and the order number.' using errcode = 'P0001';
end $$;
create function app.d_reco_save(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare l app.listing; v_slugs text[] := app.slugs_from(p ->> 'recos'); v_bad text;
begin
  perform app.need_role('admin', 'marketing');
  select * into l from app.listing where slug = (app.slugs_from(p ->> 'listing'))[1];
  if l.id is null then raise exception 'No listing has that address.' using errcode = 'P0001'; end if;
  select s into v_bad from unnest(v_slugs) s where not exists (select 1 from app.listing where slug = s) or s = l.slug limit 1;
  if v_bad is not null then raise exception 'Check %: it is not a listing address, or it is the same listing.', v_bad using errcode = 'P0001'; end if;
  if cardinality(v_slugs) > 8 then raise exception 'Eight suggestions is the most for one listing.' using errcode = 'P0001'; end if;
  delete from app.listing_reco where listing_id = l.id;
  insert into app.listing_reco (listing_id, reco_id, sort) select l.id, x.id, array_position(v_slugs, x.slug) from app.listing x where x.slug = any (v_slugs);
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'reco.save', l.id::text, jsonb_build_object('recos', cardinality(v_slugs)));
  return jsonb_build_object('ok', true);
end $$;

-- ------------------------------------------------------------------ the trust tick gains quote expiry
select pg_temp.patch_fn('app.api_tick_trust(jsonb)'::regprocedure, $o$  return jsonb_build_object('notices', v);$o$, $n$  -- quote requests past their days close; the renter hears how many replies came in
  with gone as (update app.quote_request q set status = 'expired' where q.status = 'open' and q.expires_at < now() returning q.*)
  select v || coalesce(jsonb_agg(jsonb_build_object('code', 'renter_rfq_expired', 'to', jsonb_build_array(a.email), 'data', jsonb_build_object('first', app.first_name(a.name), 'title', g.title, 'number', g.number, 'id', g.id,
      'replies', (select count(*) from app.quote_reply r where r.quote_request_id = g.id)))), '[]'::jsonb)
    into v from gone g join app.account a on a.id = g.renter_id;
  update app.quote_reply r set status = 'expired' from app.quote_request q where q.id = r.quote_request_id and q.status = 'expired' and r.status = 'sent';
  return jsonb_build_object('notices', v);$n$);

insert into app.api_allow (name) values ('catalog_browse'), ('catalog_request'), ('catalog_use'), ('rfq_create'), ('rfq_mine'), ('rfq_inbox'), ('rfq_reply'), ('rfq_accept'), ('rfq_close'),
  ('price_rules_mine'), ('price_rule_save'), ('compare'), ('collections'), ('collection_get'), ('home_slides'), ('listing_recos');
insert into app.door_allow (call, name) values ('staff_read', 'catalog'), ('staff_do', 'catalog_save'), ('staff_do', 'catalog_decide'), ('staff_do', 'catalog_photo_add'), ('staff_do', 'catalog_photo_remove'),
  ('staff_read', 'quotes'), ('staff_read', 'price_rules'), ('staff_do', 'price_rule_save'), ('staff_read', 'collections'), ('staff_do', 'collection_save'), ('staff_do', 'slide_save'), ('staff_do', 'reco_save');
insert into app.door_area (name, area) values ('catalog', 'listings'), ('catalog_save', 'listings'), ('catalog_decide', 'listings'), ('catalog_photo_add', 'listings'), ('catalog_photo_remove', 'listings'),
  ('quotes', 'rentals'), ('price_rules', 'settings'), ('price_rule_save', 'settings'), ('collections', 'content'), ('collection_save', 'content'), ('slide_save', 'content'), ('reco_save', 'content');
select app.posture(array['catalog_item', 'catalog_photo', 'quote_request', 'quote_invite', 'quote_reply', 'price_rule', 'collection', 'collection_item', 'home_slide', 'listing_reco']);
update app.schema_marker set version = 43, applied_at = now();
