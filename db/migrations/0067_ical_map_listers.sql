-- Marketplace parity, part 14: calendar sync by iCal (YORENT_PARITY rows 66 and 68; covered by Calendar sync (iCal)).
-- Each listing has a private feed of its busy days (rentals with their turnaround days, and the lister's own blocks)
-- at a link with a secret token, for Google, Apple or Outlook calendars and other rental sites. A lister also adds
-- other sites' feeds; every hour the tick reads them and their bookings become blocks on the listing, so an item
-- rented elsewhere cannot be booked twice. Blocks read from a feed are never sent back out, so two sites never loop.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

insert into app.setting (key, value, label, grp, is_public) values
  ('ical_on', 'true', 'Calendar sync: listers share an iCal feed and read other sites'' feeds', 'rentals', true),
  ('ical_import_minutes', '60', 'Calendar sync: minutes between reads of another site''s feed', 'rentals', false),
  ('ical_imports_max', '5', 'Calendar sync: most outside calendars on one listing', 'rentals', false),
  ('ical_fail_notice', '3', 'Calendar sync: failed reads in a row before the lister is emailed', 'rentals', false);

create table app.listing_ical (
  listing_id   uuid primary key references app.listing (id) on delete cascade,
  token_sha256 text not null unique check (token_sha256 ~ '^[0-9a-f]{64}$'),
  created_at   timestamptz not null default now(),
  read_at      timestamptz
);
create table app.ical_import (
  id         uuid primary key default gen_random_uuid(),
  listing_id uuid not null references app.listing (id) on delete cascade,
  name       text not null check (length(btrim(name)) between 1 and 60),
  url        text not null check (url ~ '^https://[^/\s]+[^\s]*$' and length(url) <= 600),
  active     boolean not null default true,
  next_at    timestamptz not null default now(),
  fetched_at timestamptz,
  ok_at      timestamptz,
  error      text check (length(error) <= 300),
  fails      integer not null default 0,
  events     integer not null default 0,
  created_at timestamptz not null default now(),
  unique (listing_id, url)
);
create index ical_import_due on app.ical_import (next_at) where active;
alter table app.listing_block add column import_id uuid references app.ical_import (id) on delete cascade, add column uid text check (length(uid) <= 200);
create index listing_block_import on app.listing_block (import_id);

-- the lister makes (or remakes) the private link; only the hash is kept, so the link is shown once
create function app.api_ical_link(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare l app.listing;
begin
  select * into l from app.listing where id = app.uuid_of(p, 'id') and account_id = app.uuid_of(p, 'account_id');
  if l.id is null then raise exception 'Listing not found.' using errcode = 'P0001'; end if;
  if not app.setting_bool('ical_on') then raise exception 'Calendar sync is switched off for now.' using errcode = 'P0001'; end if;
  if coalesce(p ->> 'token_sha256', '') !~ '^[0-9a-f]{64}$' then raise exception 'The link could not be made. Try again.' using errcode = 'P0001'; end if;
  insert into app.listing_ical (listing_id, token_sha256) values (l.id, p ->> 'token_sha256')
    on conflict (listing_id) do update set token_sha256 = excluded.token_sha256, created_at = now(), read_at = null;
  return jsonb_build_object('ok', true);
end $$;

-- the feed behind a link: rentals (through their turnaround days) and the lister's own blocks, never imported ones
create function app.api_ical_feed(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare l app.listing; k app.listing_ical;
begin
  select * into k from app.listing_ical where token_sha256 = p ->> 'token_sha256';
  if k.listing_id is null or not app.setting_bool('ical_on') then return null; end if;
  select * into l from app.listing where id = k.listing_id and status <> 'archived';
  if l.id is null then return null; end if;
  update app.listing_ical set read_at = now() where listing_id = k.listing_id and (read_at is null or read_at < now() - interval '10 minutes');
  return jsonb_build_object('name', l.title || ' on Ajar', 'rows', (select coalesce(jsonb_agg(r), '[]'::jsonb) from (
    select jsonb_build_object('uid', q.id, 'start', q.start_date, 'end', q.end_date + case when q.start_at is null then l.turnaround_days else 0 end, 'summary', 'Booked on Ajar (' || q.number || ')') as r
      from app.rent_request q where q.listing_id = l.id and q.status in ('offered', 'accepted', 'confirmed', 'active') and q.end_date >= current_date - 30
    union all select jsonb_build_object('uid', b.id, 'start', b.start_date, 'end', b.end_date, 'summary', 'Not available')
      from app.listing_block b where b.listing_id = l.id and b.import_id is null and b.end_date >= current_date - 30) t));
end $$;

create function app.api_ical_imports(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare l app.listing;
begin
  select * into l from app.listing where id = app.uuid_of(p, 'id') and account_id = app.uuid_of(p, 'account_id');
  if l.id is null then raise exception 'Listing not found.' using errcode = 'P0001'; end if;
  return jsonb_build_object('on', app.setting_bool('ical_on'), 'linked', exists (select 1 from app.listing_ical where listing_id = l.id), 'link_read_at', (select read_at from app.listing_ical where listing_id = l.id),
    'max', app.setting_int('ical_imports_max'), 'rows', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'host', substring(i.url from '^https://([^/]+)'), 'active', i.active, 'ok_at', i.ok_at,
      'fetched_at', i.fetched_at, 'error', i.error, 'events', i.events) order by i.created_at) from app.ical_import i where i.listing_id = l.id), '[]'::jsonb));
end $$;

create function app.api_ical_import_save(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare l app.listing; v_url text := btrim(coalesce(p ->> 'url', '')); v_host text;
begin
  select * into l from app.listing where id = app.uuid_of(p, 'id') and account_id = app.uuid_of(p, 'account_id') for update;
  if l.id is null then raise exception 'Listing not found.' using errcode = 'P0001'; end if;
  if p ->> 'action' = 'delete' then
    delete from app.ical_import where id = app.uuid_of(p, 'import_id') and listing_id = l.id;
    if not found then raise exception 'Calendar not found.' using errcode = 'P0001'; end if;
    return jsonb_build_object('ok', true, 'deleted', true);
  end if;
  if not app.setting_bool('ical_on') then raise exception 'Calendar sync is switched off for now.' using errcode = 'P0001'; end if;
  v_url := regexp_replace(v_url, '^webcal://', 'https://');
  v_host := lower(substring(v_url from '^https://([^/:?#]+)'));
  if v_host is null or length(v_url) > 600 then raise exception 'Paste the calendar''s https link (it often ends in .ics).' using errcode = 'P0001'; end if;
  if v_host ~ '^[0-9.]+$' or v_host ~ ':' or v_host in ('localhost') or v_host ~ '\.(local|internal|localhost|lan)$' or v_host !~ '\.' then raise exception 'That address cannot be read. Use the public link from the other site.' using errcode = 'P0001'; end if;
  if (select count(*) from app.ical_import where listing_id = l.id) >= app.setting_int('ical_imports_max') then raise exception 'A listing can read up to % calendars.', app.setting_int('ical_imports_max') using errcode = 'P0001'; end if;
  insert into app.ical_import (listing_id, name, url) values (l.id, coalesce(nullif(left(btrim(coalesce(p ->> 'name', '')), 60), ''), v_host), v_url)
    on conflict (listing_id, url) do update set active = true, next_at = now();
  return jsonb_build_object('ok', true);
end $$;

-- the tick: which feeds to read, then what was read
create function app.api_ical_due(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v jsonb;
begin
  with d as (select i.id from app.ical_import i join app.listing l on l.id = i.listing_id where i.active and i.next_at <= now() and l.status <> 'archived' and app.setting_bool('ical_on')
             order by i.next_at limit least(coalesce(nullif(p ->> 'limit', '')::integer, 10), 50) for update of i skip locked),
       u as (update app.ical_import i set next_at = now() + interval '5 minutes' from d where i.id = d.id returning i.id, i.url)
  select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'url', u.url)), '[]'::jsonb) into v from u;
  return v;
end $$;

create function app.api_ical_result(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare i app.ical_import; l app.listing; a app.account; e jsonb; v_n integer := 0; v_err text := nullif(left(btrim(coalesce(p ->> 'error', '')), 300), ''); v_notices jsonb := '[]'::jsonb;
begin
  select * into i from app.ical_import where id = app.uuid_of(p, 'id') for update;
  if i.id is null then return jsonb_build_object('ok', false); end if;
  select * into l from app.listing where id = i.listing_id;
  if v_err is not null then
    update app.ical_import set fetched_at = now(), error = v_err, fails = fails + 1, next_at = now() + make_interval(mins => app.setting_int('ical_import_minutes')) where id = i.id returning * into i;
    if i.fails = app.setting_int('ical_fail_notice') then
      select * into a from app.account where id = l.account_id;
      v_notices := jsonb_build_array(jsonb_build_object('code', 'lister_ical_failed', 'to', jsonb_build_array(a.email),
        'data', jsonb_build_object('first', app.first_name(a.name), 'title', l.title, 'name', i.name, 'error', v_err, 'id', l.id)));
    end if;
    return jsonb_build_object('ok', false, 'notices', v_notices);
  end if;
  delete from app.listing_block where import_id = i.id;
  for e in select * from jsonb_array_elements(coalesce(p -> 'events', '[]'::jsonb)) limit 500 loop
    begin
      if (e ->> 'end')::date >= current_date and (e ->> 'start')::date <= current_date + 730 then
        insert into app.listing_block (listing_id, start_date, end_date, units, note, import_id, uid)
          values (i.listing_id, greatest((e ->> 'start')::date, current_date), least((e ->> 'end')::date, current_date + 730), 1, left('Busy on ' || i.name, 200), i.id, left(e ->> 'uid', 200));
        v_n := v_n + 1;
      end if;
    exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow or check_violation then null;
    end;
  end loop;
  update app.ical_import set fetched_at = now(), ok_at = now(), error = null, fails = 0, events = v_n, next_at = now() + make_interval(mins => app.setting_int('ical_import_minutes')) where id = i.id;
  perform app.live_bump(array['listings']);
  return jsonb_build_object('ok', true, 'events', v_n);
end $$;

-- ------------------------------------------------------------------ the map shows listers too (row 78), and Admin sees the day's map loads
select pg_temp.patch_fn('app.api_map_search(jsonb)'::regprocedure, $o$v_lat numeric; v_lng numeric; v_near text;$o$, $n$v_lat numeric; v_lng numeric; v_near text; v jsonb;$n$);
select pg_temp.patch_fn('app.api_map_search(jsonb)'::regprocedure, $o$  return jsonb_build_object('near',$o$, $n$  v := jsonb_build_object('near',$n$);
select pg_temp.patch_fn('app.api_map_search(jsonb)'::regprocedure, $o$     limit 200) x));$o$, $n$     limit 200) x));
  return v || jsonb_build_object('listers', (select coalesce(jsonb_agg(jsonb_build_object('handle', s.handle, 'name', s.name, 'count', t.n, 'area', t.area) order by t.n desc, s.name), '[]'::jsonb)
    from (select l.account_id, count(*) as n, (array_agg(r -> 'area'))[1] as area from jsonb_array_elements(v -> 'rows') r join app.listing l on l.id = (r ->> 'id')::uuid group by l.account_id) t
    join app.shop s on s.account_id = t.account_id));$n$);
select pg_temp.patch_fn('app.d_site_health(jsonb)'::regprocedure, $o$    'addresses', (select count(*) from app.ca_address))$o$,
  $n$    'addresses', (select count(*) from app.ca_address),
    'maps', jsonb_build_object('today', coalesce((select n from app.map_load where day = (now() at time zone 'America/Toronto')::date), 0), 'cap', app.setting_int('maps_daily_cap')))$n$);

insert into app.api_allow (name) values ('ical_link'), ('ical_feed'), ('ical_imports'), ('ical_import_save'), ('ical_due'), ('ical_result');
select app.posture(array['listing_ical', 'ical_import']);
update app.schema_marker set version = 67, applied_at = now();
