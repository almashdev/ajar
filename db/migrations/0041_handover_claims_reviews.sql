-- Trust and safety at the handover: inspection checklists per category (YP-20), a code and QR label per unit (YP-21),
-- pickup and return checks by both sides with photos (Handover, Condition reports, Self check-in), claims from the
-- return window with a capture from the deposit hold (Damage and claims, Deposit guard, Extra charges after the
-- rental), late returns (Late-return chase, Returns and overdue) and two-way reviews published after both sides
-- answer or 14 days (Reviews requests). New builds and covered rows of YORENT_PARITY; written here (the source
-- handover is built for one kind of item), see docs/changes.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

insert into app.setting (key, value, label, grp, is_public) values
  ('late_grace_hours', '2', 'Late returns: hours after the end before the first reminder', 'returns', false),
  ('late_final_hours', '24', 'Late returns: hours after the end before the final notice and a to do', 'returns', false),
  ('late_fee_percent', '100', 'Late returns: suggested claim per late day, as a percent of the day price', 'returns', false),
  ('claim_finance_limit_cents', '50000', 'Claims: the most Finance captures alone (cents); above it an Admin does', 'returns', false),
  ('review_blind_days', '14', 'Reviews: days after the rental closes before a one-sided review is published', 'reviews', false);

-- ------------------------------------------------------------------ YP-20 checklists
create table app.checklist (
  id          uuid primary key default gen_random_uuid(),
  category_id text references app.category (id) on delete cascade,
  account_id  uuid references app.account (id) on delete cascade,
  name        text not null check (length(name) between 2 and 60),
  items       jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 40),
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);
create index checklist_category on app.checklist (category_id);
create index checklist_account on app.checklist (account_id);
alter table app.listing add column checklist_id uuid references app.checklist (id) on delete set null;
create index listing_checklist on app.listing (checklist_id);
insert into app.checklist (name, items) values ('Every item', '[{"label": "Clean and dry", "photo": false}, {"label": "All parts and accessories are there", "photo": false}, {"label": "It works as it should", "photo": false}, {"label": "No new marks or damage", "photo": true}, {"label": "Photo of the whole item", "photo": true}]');
insert into app.checklist (category_id, name, items) values
  ('outdoor-camping', 'Tent', '[{"label": "Inner tent and fly, no tears", "photo": true}, {"label": "Poles: all there, none bent", "photo": false}, {"label": "Pegs and guy lines counted", "photo": false}, {"label": "Dry and clean, no mould", "photo": false}, {"label": "Carry bag", "photo": false}]'),
  ('tools', 'Power tool', '[{"label": "Starts and runs", "photo": false}, {"label": "Batteries and charger", "photo": false}, {"label": "Blade or bit in good shape", "photo": true}, {"label": "Case and accessories", "photo": false}, {"label": "Photo of the whole tool", "photo": true}]');
-- the listing's checklist: its own choice, else the lister's for the category, else the team's for the category, else the general one
create function app.checklist_for(p_listing uuid) returns app.checklist language sql stable security definer set search_path = app, pg_temp as $$
  select c.* from app.listing l, app.checklist c
   where l.id = p_listing and c.active and (c.id = l.checklist_id or (c.account_id = l.account_id and c.category_id = l.category_id) or (c.account_id is null and (c.category_id = l.category_id or c.category_id is null)))
   order by (c.id = l.checklist_id) desc, (c.account_id is not null) desc, (c.category_id is not null) desc, c.created_at limit 1 $$;
-- one item per line; a line ending in "(photo)" needs a photo
create function app.checklist_items(p_text text) returns jsonb language sql immutable as $$
  select coalesce(jsonb_agg(jsonb_build_object('label', left(btrim(regexp_replace(t, '\(photo\)\s*$', '', 'i')), 100), 'photo', t ~* '\(photo\)\s*$') order by n), '[]'::jsonb)
    from unnest(string_to_array(coalesce(p_text, ''), E'\n')) with ordinality x(t, n) where btrim(regexp_replace(t, '\(photo\)\s*$', '', 'i')) <> '' $$;
create function app.api_checklist_mine(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('mine', (select coalesce(jsonb_agg(to_jsonb(c) order by c.created_at desc), '[]'::jsonb) from app.checklist c where c.account_id = app.uuid_of(p, 'account_id') and c.active),
    'team', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'category_id', c.category_id, 'items', c.items) order by c.name), '[]'::jsonb) from app.checklist c where c.account_id is null and c.active),
    'listings', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'title', l.title, 'checklist_id', l.checklist_id, 'uses', (app.checklist_for(l.id)).name) order by l.title), '[]'::jsonb) from app.listing l where l.account_id = app.uuid_of(p, 'account_id') and l.status <> 'archived'),
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by sort), '[]'::jsonb) from app.category where active)) $$;
create function app.api_checklist_save(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_items jsonb := app.checklist_items(p ->> 'items'); v_id uuid;
begin
  if not exists (select 1 from app.account where id = app.uuid_of(p, 'account_id') and lister_status = 'approved') then raise exception 'Checklists are for approved listers.' using errcode = 'P0001'; end if;
  if coalesce((p ->> 'remove')::boolean, false) then
    update app.checklist set active = false where id = app.uuid_of(p, 'id') and account_id = app.uuid_of(p, 'account_id');
    return jsonb_build_object('ok', true);
  end if;
  if jsonb_array_length(v_items) = 0 then raise exception 'Write at least one item, one per line.' using errcode = 'P0001'; end if;
  if jsonb_array_length(v_items) > 40 then raise exception 'Keep it to 40 items.' using errcode = 'P0001'; end if;
  if length(btrim(coalesce(p ->> 'name', ''))) < 2 then raise exception 'Give the checklist a name.' using errcode = 'P0001'; end if;
  if app.uuid_of(p, 'id') is not null then
    update app.checklist set name = btrim(p ->> 'name'), items = v_items, category_id = nullif(p ->> 'category_id', '') where id = app.uuid_of(p, 'id') and account_id = app.uuid_of(p, 'account_id') returning id into v_id;
  else
    insert into app.checklist (account_id, category_id, name, items) values (app.uuid_of(p, 'account_id'), nullif(p ->> 'category_id', ''), btrim(p ->> 'name'), v_items) returning id into v_id;
  end if;
  if v_id is null then raise exception 'That checklist was not found.' using errcode = 'P0001'; end if;
  return jsonb_build_object('id', v_id);
end $$;
create function app.api_listing_checklist_set(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if app.uuid_of(p, 'checklist_id') is not null and not exists (select 1 from app.checklist where id = app.uuid_of(p, 'checklist_id') and active and (account_id is null or account_id = app.uuid_of(p, 'account_id'))) then
    raise exception 'Choose one of your checklists or one of the team''s.' using errcode = 'P0001'; end if;
  update app.listing set checklist_id = app.uuid_of(p, 'checklist_id') where id = app.uuid_of(p, 'listing_id') and account_id = app.uuid_of(p, 'account_id');
  if not found then raise exception 'That listing was not found.' using errcode = 'P0001'; end if;
  return jsonb_build_object('ok', true);
end $$;
create function app.d_checklists(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('team', (select coalesce(jsonb_agg(to_jsonb(c) order by c.category_id nulls first, c.name), '[]'::jsonb) from app.checklist c where c.account_id is null and c.active),
    'listers', (select count(*) from app.checklist where account_id is not null and active),
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by sort), '[]'::jsonb) from app.category where active)) $$;
create function app.d_checklist_save(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_items jsonb := app.checklist_items(p ->> 'items'); v_id uuid;
begin
  perform app.need_role('admin', 'trust_safety');
  if coalesce((p ->> 'remove')::boolean, false) then
    if (select category_id is null from app.checklist where id = app.uuid_of(p, 'id')) then raise exception 'The general checklist stays; change its items instead.' using errcode = 'P0001'; end if;
    update app.checklist set active = false where id = app.uuid_of(p, 'id') and account_id is null; return jsonb_build_object('ok', true);
  end if;
  if jsonb_array_length(v_items) = 0 or length(btrim(coalesce(p ->> 'name', ''))) < 2 then raise exception 'Give it a name and at least one item, one per line.' using errcode = 'P0001'; end if;
  if app.uuid_of(p, 'id') is not null then
    update app.checklist set name = btrim(p ->> 'name'), items = v_items where id = app.uuid_of(p, 'id') and account_id is null returning id into v_id;
  else
    insert into app.checklist (category_id, name, items) values (nullif(p ->> 'category_id', ''), btrim(p ->> 'name'), v_items) returning id into v_id;
  end if;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'checklist.save', v_id::text, jsonb_build_object('name', p ->> 'name'));
  return jsonb_build_object('id', v_id);
end $$;

-- ------------------------------------------------------------------ YP-21 a code per unit
create table app.listing_unit (
  id         uuid primary key default gen_random_uuid(),
  listing_id uuid not null references app.listing (id) on delete cascade,
  n          integer not null check (n between 1 and 1000),
  code       text not null unique check (code ~ '^[A-Z2-9]{8}$'),
  unique (listing_id, n)
);
create function app.units_sync(p_listing uuid) returns void language plpgsql security definer set search_path = app, pg_temp as $$
declare v_units integer := coalesce((select units from app.listing where id = p_listing), 1); i integer; v_code text;
begin
  for i in 1 .. greatest(v_units, 1) loop
    continue when exists (select 1 from app.listing_unit where listing_id = p_listing and n = i);
    loop
      v_code := (select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + floor(random() * 32)::integer, 1), '') from generate_series(1, 8));
      exit when not exists (select 1 from app.listing_unit where code = v_code);
    end loop;
    insert into app.listing_unit (listing_id, n, code) values (p_listing, i, v_code);
  end loop;
end $$;
create function app.units_sync_trigger() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
begin perform app.units_sync(new.id); return new; end $$;
create trigger listing_units after insert or update of units on app.listing for each row execute function app.units_sync_trigger();
select app.units_sync(id) from app.listing;
create function app.api_units_mine(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('listing_id', l.id, 'title', l.title, 'n', u.n, 'code', u.code, 'units', l.units) order by l.title, u.n), '[]'::jsonb)
    from app.listing l join app.listing_unit u on u.listing_id = l.id and u.n <= greatest(l.units, 1)
   where l.account_id = app.uuid_of(p, 'account_id') and l.status <> 'archived' and (app.uuid_of(p, 'listing_id') is null or l.id = app.uuid_of(p, 'listing_id')) $$;
-- a scanned label: the pickup or return of that unit's rental today, for its lister or its renter only
create function app.api_unit_open(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare u app.listing_unit; l app.listing; q app.rent_request; v_me uuid := app.uuid_of(p, 'account_id'); v_today date := (now() at time zone 'America/Toronto')::date;
begin
  select * into u from app.listing_unit where code = upper(btrim(coalesce(p ->> 'code', '')));
  if u.id is null then raise exception 'That code was not found. Check the letters on the label.' using errcode = 'P0001'; end if;
  select * into l from app.listing where id = u.listing_id;
  select * into q from app.rent_request r where r.listing_id = l.id and r.status in ('confirmed', 'active') and (l.account_id = v_me or r.renter_id = v_me)
   order by (r.status = 'active') desc, abs(r.start_date - v_today) limit 1;
  if q.id is null and l.account_id <> v_me then raise exception 'This label belongs to another lister''s item.' using errcode = 'P0001'; end if;
  if q.id is null then raise exception 'There is no pickup or return of this item to check right now.' using errcode = 'P0001'; end if;
  return jsonb_build_object('request_id', q.id, 'stage', case q.status when 'confirmed' then 'pickup' else 'return' end, 'unit', u.n);
end $$;

-- ------------------------------------------------------------------ handovers: pickup and return checks by both sides
create table app.handover (
  id           uuid primary key default gen_random_uuid(),
  request_id   uuid not null references app.rent_request (id) on delete cascade,
  stage        text not null check (stage in ('pickup', 'return')),
  by_role      text not null check (by_role in ('lister', 'renter')),
  unit_n       integer,
  checklist_name text not null,
  items        jsonb not null,
  results      jsonb not null default '{}'::jsonb,
  completed_at timestamptz,
  created_at   timestamptz not null default now(),
  unique (request_id, stage, by_role)
);
create table app.handover_photo (
  id          uuid primary key default gen_random_uuid(),
  handover_id uuid not null references app.handover (id) on delete cascade,
  item        integer not null check (item between 0 and 39),
  storage_key text not null unique,
  content_type text not null,
  bytes       integer not null,
  created_at  timestamptz not null default now()
);
create index handover_photo_handover on app.handover_photo (handover_id);
create function app.handover_role(p_request uuid, p_account uuid) returns text language sql stable security definer set search_path = app, pg_temp as $$
  select case when lister_id = p_account then 'lister' when renter_id = p_account then 'renter' end from app.rent_request where id = p_request $$;
create function app.handover_json(h app.handover) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('id', h.id, 'stage', h.stage, 'by_role', h.by_role, 'unit', h.unit_n, 'checklist', h.checklist_name, 'items', h.items, 'results', h.results, 'completed_at', h.completed_at,
    'photos', (select coalesce(jsonb_agg(jsonb_build_object('item', ph.item, 'key', ph.storage_key) order by ph.created_at), '[]'::jsonb) from app.handover_photo ph where ph.handover_id = h.id)) $$;
-- the open handover for this person, made from the listing's checklist the first time
create function app.handover_open(p_request uuid, p_account uuid, p_stage text, p_unit integer default null) returns app.handover language plpgsql security definer set search_path = app, pg_temp as $$
declare h app.handover; q app.rent_request; c app.checklist; v_role text := app.handover_role(p_request, p_account);
begin
  select * into q from app.rent_request where id = p_request;
  if v_role is null then raise exception 'That rental was not found.' using errcode = 'P0001'; end if;
  if p_stage not in ('pickup', 'return') then raise exception 'Choose the pickup or the return.' using errcode = 'P0001'; end if;
  select * into h from app.handover where request_id = p_request and stage = p_stage and by_role = v_role;
  if h.id is not null then return h; end if;
  if p_stage = 'pickup' and q.status not in ('confirmed', 'active') then raise exception 'The pickup check opens once the rental is paid and confirmed.' using errcode = 'P0001'; end if;
  if p_stage = 'return' and q.status not in ('active', 'returned') then raise exception 'The return check opens once the item is out.' using errcode = 'P0001'; end if;
  c := app.checklist_for(q.listing_id);
  insert into app.handover (request_id, stage, by_role, unit_n, checklist_name, items) values (p_request, p_stage, v_role, p_unit, c.name, c.items) returning * into h;
  return h;
end $$;
create function app.api_handover_get(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare h app.handover := app.handover_open(app.uuid_of(p, 'id'), app.uuid_of(p, 'account_id'), p ->> 'stage', nullif(p ->> 'unit', '')::integer); q app.rent_request;
begin
  select * into q from app.rent_request where id = h.request_id;
  return jsonb_build_object('mine', app.handover_json(h), 'number', q.number, 'status', q.status, 'title', (select title from app.listing where id = q.listing_id),
    'other', (select app.handover_json(o) from app.handover o where o.request_id = h.request_id and o.stage = h.stage and o.by_role <> h.by_role and o.completed_at is not null),
    'pickup', case when h.stage = 'return' then (select app.handover_json(o) from app.handover o where o.request_id = h.request_id and o.stage = 'pickup' and o.completed_at is not null order by (o.by_role = h.by_role) desc limit 1) end);
end $$;
create function app.api_handover_save(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare h app.handover := app.handover_open(app.uuid_of(p, 'id'), app.uuid_of(p, 'account_id'), p ->> 'stage'); v jsonb := '{}'::jsonb; i integer;
begin
  if h.completed_at is not null then raise exception 'This check is complete and cannot change.' using errcode = 'P0001'; end if;
  for i in 0 .. jsonb_array_length(h.items) - 1 loop
    if p -> 'results' ? i::text then v := v || jsonb_build_object(i::text, jsonb_build_object('ok', (p -> 'results' -> i::text ->> 'ok')::boolean, 'note', left(app.mask_contact(btrim(coalesce(p -> 'results' -> i::text ->> 'note', ''))), 300))); end if;
  end loop;
  update app.handover set results = v where id = h.id;
  return jsonb_build_object('ok', true);
exception when invalid_text_representation then raise exception 'Mark each item as fine or not fine.' using errcode = 'P0001';
end $$;
create function app.api_handover_photo_add(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare h app.handover := app.handover_open(app.uuid_of(p, 'id'), app.uuid_of(p, 'account_id'), p ->> 'stage'); v_item integer := coalesce(nullif(p ->> 'item', '')::integer, 0);
begin
  if h.completed_at is not null then raise exception 'This check is complete. Photos can no longer be added.' using errcode = 'P0001'; end if;
  if v_item < 0 or v_item >= jsonb_array_length(h.items) then raise exception 'Choose an item on the checklist.' using errcode = 'P0001'; end if;
  if (select count(*) from app.handover_photo where handover_id = h.id) >= 60 then raise exception 'That is the most photos for one check.' using errcode = 'P0001'; end if;
  insert into app.handover_photo (handover_id, item, storage_key, content_type, bytes) values (h.id, v_item, p ->> 'key', p ->> 'content_type', (p ->> 'bytes')::integer);
  return jsonb_build_object('item', v_item);
end $$;
-- complete: every item answered and every photo the checklist asks for; the lister's check also moves the rental on
create function app.api_handover_complete(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare h app.handover := app.handover_open(app.uuid_of(p, 'id'), app.uuid_of(p, 'account_id'), p ->> 'stage'); q app.rent_request; pk app.handover; l app.listing; o app.account; r app.account;
  v_missing text[] := '{}'; v_find jsonb := '[]'::jsonb; i integer; v_mark jsonb; v_notices jsonb := '[]'::jsonb;
begin
  if h.completed_at is not null then raise exception 'This check is already complete.' using errcode = 'P0001'; end if;
  for i in 0 .. jsonb_array_length(h.items) - 1 loop
    if not (h.results ? i::text) or h.results -> i::text -> 'ok' is null or jsonb_typeof(h.results -> i::text -> 'ok') <> 'boolean' then v_missing := v_missing || (h.items -> i ->> 'label');
    elsif (h.items -> i ->> 'photo')::boolean and not exists (select 1 from app.handover_photo where handover_id = h.id and item = i) then v_missing := v_missing || ('A photo for: ' || (h.items -> i ->> 'label'));
    end if;
  end loop;
  if cardinality(v_missing) > 0 then raise exception 'Still to do: %.', array_to_string(v_missing, '; ') using errcode = 'P0001'; end if;
  update app.handover set completed_at = now() where id = h.id returning * into h;
  select * into q from app.rent_request where id = h.request_id;
  if h.by_role = 'lister' and h.stage = 'pickup' and q.status = 'confirmed' then v_mark := app.rental_mark(q.id, 'lister', q.lister_id, 'picked_up'); end if;
  if h.by_role = 'lister' and h.stage = 'return' and q.status = 'active' then v_mark := app.rental_mark(q.id, 'lister', q.lister_id, 'returned'); end if;
  -- what was fine at pickup and is not at return: shown side by side and offered as a claim
  if h.stage = 'return' then
    select * into pk from app.handover where request_id = h.request_id and stage = 'pickup' and completed_at is not null order by (by_role = h.by_role) desc limit 1;
    for i in 0 .. jsonb_array_length(h.items) - 1 loop
      if (h.results -> i::text ->> 'ok')::boolean is false and coalesce((pk.results -> i::text ->> 'ok')::boolean, true) then v_find := v_find || to_jsonb(h.items -> i ->> 'label'); end if;
    end loop;
  end if;
  select * into l from app.listing where id = q.listing_id; select * into o from app.account where id = q.lister_id; select * into r from app.account where id = q.renter_id;
  v_notices := jsonb_build_array(jsonb_build_object('code', 'rental_handover_done', 'to', jsonb_build_array(case h.by_role when 'lister' then r.email else o.email end),
    'data', jsonb_build_object('first', app.first_name(case h.by_role when 'lister' then r.name else o.name end), 'by', h.by_role, 'stage', h.stage, 'title', l.title, 'number', q.number, 'id', q.id, 'findings', jsonb_array_length(v_find))));
  if jsonb_array_length(v_find) > 0 then
    v_notices := v_notices || jsonb_build_object('code', 'staff_return_findings', 'to', app.staff_emails('admin', 'trust_safety'), 'data', jsonb_build_object('number', q.number, 'id', q.id, 'title', l.title, 'by', h.by_role, 'items', v_find));
  end if;
  perform app.act('request', 'Rental ' || q.number || ': ' || h.by_role || ' finished the ' || h.stage || ' check', '/staff/requests/' || q.id, 'handover', 'rent_request', q.id::text);
  return jsonb_build_object('ok', true, 'findings', v_find, 'status', (select status from app.rent_request where id = q.id), 'notices', v_notices);
end $$;
-- handover photos: the two sides of the rental and staff only
select pg_temp.patch_fn('app.api_media_access(jsonb)'::regprocedure, $o$       from app.shop s where p ->> 'key' in (s.logo_key, s.banner_key)), '{}'::jsonb) $o$,
  $n$       from app.shop s where p ->> 'key' in (s.logo_key, s.banner_key)), '{}'::jsonb)
  || coalesce((select jsonb_build_object('ok', app.uuid_of(p, 'account_id') in (q.lister_id, q.renter_id) or coalesce((p ->> 'staff')::boolean, false), 'content_type', ph.content_type)
       from app.handover_photo ph join app.handover h on h.id = ph.handover_id join app.rent_request q on q.id = h.request_id where ph.storage_key = p ->> 'key'), '{}'::jsonb) $n$);

-- ------------------------------------------------------------------ claims
create table app.claim (
  id            uuid primary key default gen_random_uuid(),
  request_id    uuid not null references app.rent_request (id) on delete cascade,
  kind          text not null check (kind in ('damage', 'missing', 'late', 'cleaning', 'other')),
  amount_cents  integer not null check (amount_cents > 0),
  description   text not null check (length(description) between 20 and 2000),
  status        text not null default 'open' check (status in ('open', 'approved', 'declined', 'charged', 'withdrawn')),
  approved_cents integer check (approved_cents is null or approved_cents > 0),
  decided_by    uuid,
  decided_at    timestamptz,
  decision_note text check (length(decision_note) <= 1000),
  renter_note   text check (length(renter_note) <= 2000),
  charged_at    timestamptz,
  created_at    timestamptz not null default now()
);
create index claim_request on app.claim (request_id);
create unique index claim_one_open on app.claim (request_id) where status in ('open', 'approved');
alter table app.rent_request add column late_first_at timestamptz, add column late_final_at timestamptz, add column lister_review_asked_at timestamptz;
-- a rental with an open claim stays returned (the hold is kept) until the claim is decided
select pg_temp.patch_fn('app.api_tick_rentals(jsonb)'::regprocedure, $o$where q.status = 'returned' and q.returned_at < now()$o$,
  $n$where q.status = 'returned' and not exists (select 1 from app.claim c where c.request_id = q.id and c.status in ('open', 'approved')) and q.returned_at < now()$n$);

create function app.claim_json(c app.claim) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select to_jsonb(c) - 'decided_by' || jsonb_build_object('handovers', (select coalesce(jsonb_agg(app.handover_json(h) order by h.stage desc, h.by_role), '[]'::jsonb) from app.handover h where h.request_id = c.request_id and h.completed_at is not null)) $$;
create function app.api_claim_view(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('role', app.handover_role(q.id, app.uuid_of(p, 'account_id')), 'number', q.number, 'status', q.status, 'deposit_cents', q.deposit_cents, 'currency', q.currency, 'price_day_cents', q.price_day_cents,
    'can_open', app.handover_role(q.id, app.uuid_of(p, 'account_id')) = 'lister' and not exists (select 1 from app.claim c where c.request_id = q.id and c.status in ('open', 'approved'))
      and ((q.status = 'returned' and q.returned_at > now() - make_interval(hours => coalesce(app.setting_int('return_window_hours'), 48))) or q.status = 'active'),
    'late_days', case when q.status in ('active', 'returned') then greatest(0, coalesce(q.returned_at, now())::date - q.end_date) else 0 end, 'late_fee_percent', app.setting_int('late_fee_percent'),
    'claims', (select coalesce(jsonb_agg(app.claim_json(c) order by c.created_at desc), '[]'::jsonb) from app.claim c where c.request_id = q.id))
  from app.rent_request q where q.id = app.uuid_of(p, 'id') and app.handover_role(q.id, app.uuid_of(p, 'account_id')) is not null $$;
create function app.api_claim_open(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare q app.rent_request; c app.claim; l app.listing; r app.account; v_amount integer;
begin
  select * into q from app.rent_request where id = app.uuid_of(p, 'id') and lister_id = app.uuid_of(p, 'account_id') for update;
  if q.id is null then raise exception 'That rental was not found.' using errcode = 'P0001'; end if;
  if not ((q.status = 'returned' and q.returned_at > now() - make_interval(hours => coalesce(app.setting_int('return_window_hours'), 48))) or q.status = 'active') then
    raise exception 'Claims open while the item is out or within % hours of the return.', coalesce(app.setting_int('return_window_hours'), 48) using errcode = 'P0001'; end if;
  begin v_amount := round((p ->> 'amount')::numeric * 100)::integer; exception when others then v_amount := null; end;
  if v_amount is null or v_amount <= 0 then raise exception 'Write the amount you ask for.' using errcode = 'P0001'; end if;
  if length(btrim(coalesce(p ->> 'description', ''))) < 20 then raise exception 'Describe what happened in a few sentences (at least 20 characters).' using errcode = 'P0001'; end if;
  insert into app.claim (request_id, kind, amount_cents, description) values (q.id, coalesce(nullif(p ->> 'kind', ''), 'damage'), v_amount, left(app.mask_contact(btrim(p ->> 'description')), 2000)) returning * into c;
  insert into app.todo (title, priority, source, kind, role, url, subject) values ('Claim on ' || q.number || ': review both photo sets and decide', 1, 'claim', 'claim', 'trust_safety', '/staff/claims/' || c.id, 'claim:' || c.id);
  select * into l from app.listing where id = q.listing_id; select * into r from app.account where id = q.renter_id;
  perform app.act('request', 'A claim was opened on ' || q.number, '/staff/claims/' || c.id, 'claim', 'claim', c.id::text);
  return jsonb_build_object('id', c.id, 'notices', jsonb_build_array(
    jsonb_build_object('code', 'renter_damage_found', 'to', jsonb_build_array(r.email), 'data', jsonb_build_object('first', app.first_name(r.name), 'title', l.title, 'number', q.number, 'id', q.id, 'kind', c.kind, 'amount_cents', c.amount_cents, 'currency', q.currency)),
    jsonb_build_object('code', 'staff_claim_opened', 'to', app.staff_emails('admin', 'trust_safety'), 'data', jsonb_build_object('title', l.title, 'number', q.number, 'claim_id', c.id, 'kind', c.kind, 'amount_cents', c.amount_cents, 'currency', q.currency))));
exception when check_violation then raise exception 'Choose the kind of claim.' using errcode = 'P0001';
end $$;
create function app.api_claim_answer(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  update app.claim c set renter_note = left(app.mask_contact(btrim(coalesce(p ->> 'note', ''))), 2000) from app.rent_request q
   where c.id = app.uuid_of(p, 'claim_id') and q.id = c.request_id and q.renter_id = app.uuid_of(p, 'account_id') and c.status = 'open';
  if not found then raise exception 'That claim is already decided.' using errcode = 'P0001'; end if;
  return jsonb_build_object('ok', true);
end $$;
create function app.api_claim_withdraw(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  update app.claim c set status = 'withdrawn', decided_at = now() from app.rent_request q where c.id = app.uuid_of(p, 'claim_id') and q.id = c.request_id and q.lister_id = app.uuid_of(p, 'account_id') and c.status = 'open';
  if not found then raise exception 'That claim is already decided.' using errcode = 'P0001'; end if;
  update app.todo set done_at = now() where subject = 'claim:' || (p ->> 'claim_id') and done_at is null;
  return jsonb_build_object('ok', true);
end $$;
create function app.d_claims(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('open', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'number', q.number, 'title', l.title, 'kind', c.kind, 'status', c.status, 'amount_cents', c.amount_cents, 'approved_cents', c.approved_cents, 'created_at', c.created_at) order by c.created_at), '[]'::jsonb)
      from app.claim c join app.rent_request q on q.id = c.request_id join app.listing l on l.id = q.listing_id where c.status in ('open', 'approved')),
    'recent', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (select jsonb_build_object('id', c.id, 'number', q.number, 'kind', c.kind, 'status', c.status, 'amount_cents', coalesce(c.approved_cents, c.amount_cents), 'decided_at', c.decided_at) x
      from app.claim c join app.rent_request q on q.id = c.request_id where c.status in ('declined', 'charged', 'withdrawn') order by c.decided_at desc nulls last limit 30) y)) $$;
create function app.d_claim(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select app.claim_json(c) || jsonb_build_object('number', q.number, 'request_id', q.id, 'title', l.title, 'deposit_cents', q.deposit_cents, 'currency', q.currency,
    'hold', (select y.status from app.payment y where y.id = q.deposit_payment_id), 'finance_limit_cents', app.setting_int('claim_finance_limit_cents'))
  from app.claim c join app.rent_request q on q.id = c.request_id join app.listing l on l.id = q.listing_id where c.id = app.uuid_of(p, 'id') $$;
-- Trust and Safety decide; Finance (within the limit) or an Admin capture from the hold
create function app.d_claim_decide(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare c app.claim; q app.rent_request; l app.listing; o app.account; r app.account; v_amount integer;
begin
  perform app.need_role('admin', 'trust_safety');
  select * into c from app.claim where id = app.uuid_of(p, 'id') and status = 'open' for update;
  if c.id is null then raise exception 'That claim is already decided.' using errcode = 'P0001'; end if;
  select * into q from app.rent_request where id = c.request_id; select * into l from app.listing where id = q.listing_id; select * into o from app.account where id = q.lister_id; select * into r from app.account where id = q.renter_id;
  if length(btrim(coalesce(p ->> 'note', ''))) < 10 then raise exception 'Write the reason both sides will read (at least 10 characters).' using errcode = 'P0001'; end if;
  if coalesce((p ->> 'approve')::boolean, false) then
    v_amount := round(coalesce(nullif(p ->> 'amount', ''), (c.amount_cents / 100.0)::text)::numeric * 100)::integer;
    if v_amount <= 0 or v_amount > c.amount_cents then raise exception 'Approve between 0.01 and the amount asked.' using errcode = 'P0001'; end if;
    if v_amount > coalesce(q.deposit_cents, 0) then raise exception 'The most that can come from the deposit hold is %.', to_char(coalesce(q.deposit_cents, 0) / 100.0, 'FM999990.00') using errcode = 'P0001'; end if;
    update app.claim set status = 'approved', approved_cents = v_amount, decided_by = app.me(), decided_at = now(), decision_note = left(btrim(p ->> 'note'), 1000) where id = c.id returning * into c;
    insert into app.todo (title, priority, source, kind, role, url, subject) values ('Capture the approved claim on ' || q.number || ' from the deposit hold', 1, 'claim', 'claim_capture', 'finance', '/staff/claims/' || c.id, 'claim-capture:' || c.id);
  else
    update app.claim set status = 'declined', decided_by = app.me(), decided_at = now(), decision_note = left(btrim(p ->> 'note'), 1000) where id = c.id returning * into c;
  end if;
  update app.todo set done_at = now() where subject = 'claim:' || c.id and done_at is null;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'claim.' || c.status, c.id::text, jsonb_build_object('amount_cents', c.approved_cents));
  return jsonb_build_object('ok', true, 'notices', jsonb_build_array(
    jsonb_build_object('code', 'lister_claim_decided', 'to', jsonb_build_array(o.email), 'data', jsonb_build_object('first', app.first_name(o.name), 'title', l.title, 'number', q.number, 'id', q.id, 'approved', c.status = 'approved', 'amount_cents', coalesce(c.approved_cents, c.amount_cents), 'currency', q.currency, 'reason', c.decision_note)))
    || case when c.status = 'declined' then jsonb_build_array(jsonb_build_object('code', 'renter_claim_closed', 'to', jsonb_build_array(r.email), 'data', jsonb_build_object('first', app.first_name(r.name), 'title', l.title, 'number', q.number, 'id', q.id))) else '[]'::jsonb end);
end $$;
create function app.d_claim_capture(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare c app.claim; q app.rent_request; y app.payment;
begin
  perform app.need_role('admin', 'finance');
  select * into c from app.claim where id = app.uuid_of(p, 'id') and status = 'approved' for update;
  if c.id is null then raise exception 'Only an approved claim can be captured.' using errcode = 'P0001'; end if;
  if not app.role_in('admin') and c.approved_cents > app.setting_int('claim_finance_limit_cents') then raise exception 'This claim is above the Finance limit: an Admin captures it.' using errcode = 'P0001'; end if;
  select * into q from app.rent_request where id = c.request_id; select * into y from app.payment where id = q.deposit_payment_id;
  if y.id is null or y.status <> 'authorized' then raise exception 'There is no deposit hold to capture from. Ask the renter to pay from their rental page.' using errcode = 'P0001'; end if;
  return jsonb_build_object('claim_id', c.id, 'intent_id', y.intent_id, 'amount_cents', c.approved_cents);
end $$;
-- the provider said yes: the rental closes, the lister keeps the amount, the rest of the hold is let go
create function app.api_claim_captured(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare c app.claim; q app.rent_request; l app.listing; r app.account;
begin
  update app.claim set status = 'charged', charged_at = now() where id = app.uuid_of(p, 'claim_id') and status = 'approved' returning * into c;
  if c.id is null then return jsonb_build_object('notices', '[]'::jsonb); end if;
  update app.rent_request set status = case when status = 'returned' then 'closed' else status end, closed_at = case when status = 'returned' then now() else closed_at end,
      lister_earnings_cents = coalesce(lister_earnings_cents, 0) + c.approved_cents, deposit_released_at = now() where id = c.request_id returning * into q;
  update app.todo set done_at = now() where subject = 'claim-capture:' || c.id and done_at is null;
  select * into l from app.listing where id = q.listing_id; select * into r from app.account where id = q.renter_id;
  return jsonb_build_object('notices', jsonb_build_array(jsonb_build_object('code', 'renter_extra_charge', 'to', jsonb_build_array(r.email), 'data', jsonb_build_object('first', app.first_name(r.name), 'title', l.title, 'number', q.number, 'id', q.id,
    'amount_cents', c.approved_cents, 'deposit_cents', q.deposit_cents, 'currency', q.currency, 'reason', c.decision_note))));
end $$;

-- ------------------------------------------------------------------ two-way reviews
alter table app.review drop constraint review_status_check;
alter table app.review add constraint review_status_check check (status in ('waiting', 'published', 'hidden'));
create table app.renter_review (
  id         uuid primary key default gen_random_uuid(),
  request_id uuid not null unique references app.rent_request (id) on delete cascade,
  lister_id  uuid not null references app.account (id) on delete cascade,
  renter_id  uuid not null references app.account (id) on delete cascade,
  rating     integer not null check (rating between 1 and 5),
  body       text not null default '' check (length(body) <= 2000),
  status     text not null default 'waiting' check (status in ('waiting', 'published', 'hidden')),
  created_at timestamptz not null default now()
);
create index renter_review_renter on app.renter_review (renter_id);
create index renter_review_lister on app.renter_review (lister_id);
select pg_temp.patch_fn('app.review_create(uuid, uuid, integer, text)'::regprocedure,
  $o$insert into app.review (request_id, listing_id, lister_id, renter_id, rating, body) values (v.id, v.listing_id, v.lister_id, v.renter_id, p_rating, left(app.mask_contact(btrim(coalesce(p_body, ''))), 2000))$o$,
  $n$insert into app.review (request_id, listing_id, lister_id, renter_id, rating, body, status) values (v.id, v.listing_id, v.lister_id, v.renter_id, p_rating, left(app.mask_contact(btrim(coalesce(p_body, ''))), 2000),
      case when exists (select 1 from app.renter_review x where x.request_id = v.id) then 'published' else 'waiting' end)$n$);
select pg_temp.patch_fn('app.review_create(uuid, uuid, integer, text)'::regprocedure,
  $o$  select * into l from app.listing where id = v.listing_id; select * into o from app.account where id = v.lister_id;$o$,
  $n$  update app.renter_review set status = 'published' where request_id = v.id and status = 'waiting';
  select * into l from app.listing where id = v.listing_id; select * into o from app.account where id = v.lister_id;$n$);
create function app.api_renter_review_create(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare q app.rent_request; v_rating integer;
begin
  select * into q from app.rent_request where id = app.uuid_of(p, 'id') and lister_id = app.uuid_of(p, 'account_id');
  if q.id is null then raise exception 'That rental was not found.' using errcode = 'P0001'; end if;
  if q.status <> 'closed' then raise exception 'You can rate the renter once the rental is finished.' using errcode = 'P0001'; end if;
  begin v_rating := (p ->> 'rating')::integer; exception when others then v_rating := null; end;
  if v_rating is null or v_rating not between 1 and 5 then raise exception 'Choose 1 to 5 stars.' using errcode = 'P0001'; end if;
  insert into app.renter_review (request_id, lister_id, renter_id, rating, body, status) values (q.id, q.lister_id, q.renter_id, v_rating, left(app.mask_contact(btrim(coalesce(p ->> 'body', ''))), 2000),
    case when exists (select 1 from app.review w where w.request_id = q.id) then 'published' else 'waiting' end) on conflict (request_id) do nothing;
  if not found then raise exception 'You already rated this renter.' using errcode = 'P0001'; end if;
  update app.review set status = 'published' where request_id = q.id and status = 'waiting';
  return jsonb_build_object('ok', true);
end $$;
-- what each side sees about the reviews of one rental (a review waiting for the other side stays sealed)
create function app.api_review_state(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('role', app.handover_role(q.id, app.uuid_of(p, 'account_id')), 'closed', q.status = 'closed', 'blind_days', app.setting_int('review_blind_days'),
    'listing_review', (select jsonb_build_object('status', w.status, 'mine', w.renter_id = app.uuid_of(p, 'account_id')) from app.review w where w.request_id = q.id),
    'renter_review', (select jsonb_build_object('status', x.status, 'rating', case when x.status = 'published' or x.lister_id = app.uuid_of(p, 'account_id') then x.rating end,
       'body', case when x.status = 'published' or x.lister_id = app.uuid_of(p, 'account_id') then x.body end) from app.renter_review x where x.request_id = q.id),
    'renter_rating', case when q.lister_id = app.uuid_of(p, 'account_id') then (select jsonb_build_object('count', count(*), 'average', round(avg(rating), 1)) from app.renter_review x where x.renter_id = q.renter_id and x.status = 'published') end)
  from app.rent_request q where q.id = app.uuid_of(p, 'id') and app.handover_role(q.id, app.uuid_of(p, 'account_id')) is not null $$;

-- ------------------------------------------------------------------ the trust tick gains late returns, review publishing and the lister's review ask
select pg_temp.patch_fn('app.api_tick_trust(jsonb)'::regprocedure, $o$  return jsonb_build_object('notices', v);$o$, $n$  -- late returns: a first reminder after the grace hours, a final notice and a to do after the final hours
  for c in select q.*, l.title, r.email r_email, r.name r_name, o.email o_email, o.name o_name, coalesce(q.end_at, ((q.end_date + 1)::timestamp at time zone 'America/Toronto')) due_at
             from app.rent_request q join app.listing l on l.id = q.listing_id join app.account r on r.id = q.renter_id join app.account o on o.id = q.lister_id
            where q.status = 'active' and (q.late_first_at is null or q.late_final_at is null)
              and coalesce(q.end_at, ((q.end_date + 1)::timestamp at time zone 'America/Toronto')) < now() - make_interval(hours => app.setting_int('late_grace_hours')) loop
    if c.late_first_at is null then
      update app.rent_request set late_first_at = now() where id = c.id;
      v := v || jsonb_build_array(jsonb_build_object('code', 'renter_late_return_first', 'to', jsonb_build_array(c.r_email), 'data', jsonb_build_object('first', app.first_name(c.r_name), 'title', c.title, 'number', c.number, 'id', c.id, 'end_date', c.end_date)),
        jsonb_build_object('code', 'lister_late_return', 'to', jsonb_build_array(c.o_email), 'data', jsonb_build_object('first', app.first_name(c.o_name), 'title', c.title, 'number', c.number, 'id', c.id, 'end_date', c.end_date)),
        jsonb_build_object('code', 'staff_late_return_alert', 'to', app.staff_emails('admin', 'trust_safety'), 'data', jsonb_build_object('title', c.title, 'number', c.number, 'id', c.id, 'end_date', c.end_date, 'final', false)));
    elsif c.due_at < now() - make_interval(hours => app.setting_int('late_final_hours')) then
      update app.rent_request set late_final_at = now() where id = c.id;
      insert into app.todo (title, priority, source, kind, role, url, subject) values ('Rental ' || c.number || ' is not back: call the renter', 1, 'rental', 'late_return', 'trust_safety', '/staff/requests/' || c.id, 'late:' || c.id) on conflict (subject) where done_at is null do nothing;
      v := v || jsonb_build_array(jsonb_build_object('code', 'renter_late_return_final', 'to', jsonb_build_array(c.r_email), 'data', jsonb_build_object('first', app.first_name(c.r_name), 'title', c.title, 'number', c.number, 'id', c.id, 'end_date', c.end_date)),
        jsonb_build_object('code', 'staff_late_return_alert', 'to', app.staff_emails('admin', 'trust_safety'), 'data', jsonb_build_object('title', c.title, 'number', c.number, 'id', c.id, 'end_date', c.end_date, 'final', true)));
    end if;
  end loop;
  -- one-sided reviews publish after the blind days
  update app.review w set status = 'published' from app.rent_request q where q.id = w.request_id and w.status = 'waiting' and q.closed_at < now() - make_interval(days => app.setting_int('review_blind_days'));
  update app.renter_review x set status = 'published' from app.rent_request q where q.id = x.request_id and x.status = 'waiting' and q.closed_at < now() - make_interval(days => app.setting_int('review_blind_days'));
  -- ask the lister to rate the renter once the rental closes
  with due as (update app.rent_request q set lister_review_asked_at = now() where q.status = 'closed' and q.lister_review_asked_at is null and q.closed_at > now() - interval '7 days'
                 and not exists (select 1 from app.renter_review x where x.request_id = q.id) returning q.*)
  select v || coalesce(jsonb_agg(jsonb_build_object('code', 'lister_review_renter', 'to', jsonb_build_array(o.email), 'data', jsonb_build_object('first', app.first_name(o.name), 'title', l.title, 'number', d.number, 'id', d.id))), '[]'::jsonb)
    into v from due d join app.account o on o.id = d.lister_id join app.listing l on l.id = d.listing_id;
  return jsonb_build_object('notices', v);$n$);
update app.rent_request set lister_review_asked_at = now() where status = 'closed';
update app.setting set value = value || '["renter_late_return_first", "renter_late_return_final"]'::jsonb where key = 'texts_urgent_codes';

insert into app.api_allow (name) values ('checklist_mine'), ('checklist_save'), ('listing_checklist_set'), ('units_mine'), ('unit_open'), ('handover_get'), ('handover_save'), ('handover_photo_add'), ('handover_complete'),
  ('claim_view'), ('claim_open'), ('claim_answer'), ('claim_withdraw'), ('claim_captured'), ('renter_review_create'), ('review_state');
insert into app.door_allow (call, name) values ('staff_read', 'checklists'), ('staff_do', 'checklist_save'), ('staff_read', 'claims'), ('staff_read', 'claim'), ('staff_do', 'claim_decide'), ('staff_do', 'claim_capture');
insert into app.door_area (name, area) values ('checklists', 'settings'), ('checklist_save', 'settings'), ('claims', 'rentals'), ('claim', 'rentals'), ('claim_decide', 'rentals'), ('claim_capture', 'payments');
select app.posture(array['checklist', 'listing_unit', 'handover', 'handover_photo', 'claim', 'renter_review']);
update app.schema_marker set version = 41, applied_at = now();
