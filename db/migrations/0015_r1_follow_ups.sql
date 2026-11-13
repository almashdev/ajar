-- R1 follow-ups: the allow-lists as tables, twelve prize games, address autofill (ported from carmacars 2120 ca
-- addresses), the Search Console daily sync (kit seo/gsc-sync; begin and finish live here), the hot-visitor alert
-- (kit track/signals weights mirrored in SQL), site health with job failure tracking (ported from carmacars 0062, 0075,
-- 0104), per-item search copy (ported in shape from carmacars 0061, 0073, 0074, 0082) and the owner steps as they stand
-- after the hosting decision (ported from carmacars 0321).

-- ------------------------------------------------------------------ posture helper
-- Every migration ends with app.posture(new tables and views): row-level security on, nothing for a browser role or
-- the server role on the tables, pg_temp last on every SECURITY DEFINER search_path, functions closed to browser roles.
create function app.posture(p_relations text[]) returns void
language plpgsql set search_path = app, pg_temp as $$
declare r record;
begin
  for r in select c.relname, c.relkind from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'app' and c.relkind in ('r', 'v') and c.relname = any (p_relations) loop
    if r.relkind = 'r' then execute format('alter table app.%I enable row level security', r.relname); end if;
    execute format('revoke all on app.%I from public, anon, authenticated, service_role', r.relname);
  end loop;
  if (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'app' and c.relkind in ('r', 'v') and c.relname = any (p_relations)) <> cardinality(p_relations) then
    raise exception 'posture: a relation named in the list does not exist';
  end if;
  for r in select p.oid::regprocedure as f, (select c from unnest(p.proconfig) c where c like 'search_path=%') as sp
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and p.prosecdef loop
    if r.sp is not null and r.sp not like '%pg_temp%' then execute format('alter function %s set search_path = %s, pg_temp', r.f, substr(r.sp, 13)); end if;
  end loop;
  revoke all on all sequences in schema app from public, anon, authenticated, service_role;
  revoke all on all functions in schema app from public, anon, authenticated;
  grant execute on all functions in schema app to service_role;
end $$;

-- ------------------------------------------------------------------ the allow-lists as tables
-- A name runs only when its row is here. Adding one is a migration (an insert) and a test (db/tests/02_security.sql
-- pins both counts), so it stays a visible decision.
create table app.api_allow (name text primary key check (name ~ '^[a-z][a-z0-9_]{1,59}$'));
create table app.door_allow (
  call text not null check (call in ('staff_read', 'staff_do', 'ops_read', 'ops_do', 'admin_read', 'admin_do')),
  name text not null check (name ~ '^[a-z][a-z0-9_]{1,59}$'),
  primary key (call, name)
);
insert into app.api_allow (name) select unnest(array[
  'site_boot', 'listing_search', 'listing_get', 'seo_pages', 'media_access', 'rate',
  'account_register', 'account_lookup', 'session_create', 'session_get', 'session_delete', 'token_create', 'token_use', 'password_set', 'profile_update', 'lister_form', 'lister_apply', 'account_home',
  'listing_start', 'listing_mine', 'listing_save', 'photo_add', 'photo_update', 'photo_remove', 'listing_submit', 'listing_pause',
  'request_create', 'request_view', 'request_answer', 'request_token_peek', 'request_answer_token', 'request_reply', 'request_cancel',
  'lead_create', 'track', 'game_draw', 'game_claim', 'unsubscribe',
  'outbox_enqueue', 'outbox_due', 'outbox_result', 'tick', 'indexnow_due', 'indexnow_done',
  'staff_signin', 'staff_gate', 'jti', 'health',
  'int_changes', 'int_todos', 'int_alerts', 'int_activity', 'int_leads', 'int_lead', 'int_orders', 'int_order', 'int_money', 'int_customers_changes', 'int_customer', 'int_staff', 'int_staff_sync', 'int_revoke', 'int_action',
  -- new in this migration
  'address_search', 'address_pick', 'address_import_begin', 'address_import_mark', 'address_import_prune', 'address_import_finish',
  'gsc_begin', 'gsc_finish', 'gsc_connect', 'tick_signals', 'tick_health', 'job_report', 'owner_steps']);
insert into app.door_allow (call, name)
  select 'staff_read', unnest(array['whoami', 'overview', 'requests', 'request', 'listings', 'listers', 'leads', 'lead', 'todos', 'alerts', 'activity', 'visitors', 'accounts', 'account', 'scripts', 'search_console'])
  union all select 'staff_do', unnest(array['alert_read', 'lead_assign', 'lead_status', 'lead_note', 'todo_close', 'todo_assign', 'todo_snooze', 'order_note', 'listing_seo_set'])
  union all select 'ops_do', unnest(array['request_answer', 'request_confirm', 'listing_decide', 'lister_decide', 'account_suspend', 'lead_assign', 'lead_status', 'lead_note', 'todo_close', 'todo_assign', 'todo_snooze', 'order_note'])
  union all select 'admin_read', unnest(array['settings', 'lister_fields', 'categories', 'owner_steps', 'audit', 'staff', 'prizes', 'site_health'])
  union all select 'admin_do', unnest(array['setting_set', 'lister_field_set', 'category_set', 'owner_step_done', 'prize_set', 'game_kind_set', 'gsc_disconnect']);

create or replace function app.api(p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare v jsonb;
begin
  if p_name is null or not exists (select 1 from app.api_allow where name = p_name) then raise exception 'That action is not available.' using errcode = '42883'; end if;
  execute format('select app.%I($1)', 'api_' || p_name) using coalesce(p, '{}'::jsonb) into v;
  return v;
end $$;

create or replace function app.door(p_staff uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = app, public, pg_temp as $$
declare
  v_role text; v_owner boolean; v_write boolean := p_call like '%\_do'; v_tier text := split_part(p_call, '_', 1); v_name text := replace(coalesce(p_name, ''), '.', '_'); v jsonb;
begin
  select role, owner into v_role, v_owner from app.staff where id = p_staff and active;
  if v_role is null then raise exception 'You do not have access.' using errcode = '42501'; end if;
  if p_aal is distinct from 'aal2' then raise exception 'Confirm your second step to continue.' using errcode = '42501'; end if;
  if v_owner then v_role := 'admin'; end if;
  if v_tier = 'admin' and v_role <> 'admin' then raise exception 'This is for administrators.' using errcode = '42501'; end if;
  if v_role not in ('admin', 'support', 'trust_safety', 'finance', 'marketing') then raise exception 'You do not have access.' using errcode = '42501'; end if;
  perform set_config('app.staff_id', p_staff::text, true);
  perform set_config('app.staff_role', v_role, true);
  if not exists (select 1 from app.door_allow where call = p_call and name = v_name) then raise exception 'That action is not available.' using errcode = '42883'; end if;
  if v_write then insert into app.audit_log (actor, action, subject, detail) values (p_staff::text, p_call, p_name, jsonb_build_object('keys', (select coalesce(jsonb_agg(k), '[]') from jsonb_object_keys(p) k), 'via', coalesce(p ->> '_via', 'portal'), 'target', p ->> 'id')); end if;
  if v_name = 'whoami' then return jsonb_build_object('id', p_staff, 'role', v_role, 'owner', v_owner, 'name', (select name from app.staff where id = p_staff)); end if;
  execute format('select app.%I($1)', 'd_' || v_name) using coalesce(p, '{}'::jsonb) into v;
  return v;
end $$;

-- ------------------------------------------------------------------ twelve prize games
-- Each prize gets a short word for small surfaces (a wheel slice, a reel, a card). Which games are on, and how often
-- each comes, is a setting (a weight per game; 0 turns one off). The draw itself is unchanged.
alter table app.game_prize add column short text not null default '' check (length(short) <= 8);
update app.game_prize set short = case id when 'fee_25' then '25%' when 'fee_50' then '50%' when 'fee_100' then '100%' when 'again' then 'AGAIN' else left(upper(id), 8) end;
insert into app.setting (key, value, label, grp, is_public) values
  ('game_kinds', '{"wheel": 1, "doors": 1, "scratch": 1, "blackjack": 1, "cups": 1, "plinko": 1, "pack": 1, "coin": 1, "dice": 1, "slots": 1, "drop": 1, "mystery": 1}', 'Prize games: how often each comes (0 turns a game off)', 'game', false);
create or replace function app.api_game_draw(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare v jsonb := app.game_draw(p ->> 'visitor'); z app.game_prize; v_total integer;
begin
  if v ->> 'state' not in ('won', 'saved') then return v; end if;
  select * into z from app.game_prize where id = v ->> 'prize';
  select coalesce(sum(weight), 0) into v_total from app.game_prize where active and kind <> 'replay';
  return (v - 'slices') || jsonb_build_object('short', z.short, 'rare', z.kind <> 'replay' and v_total > 0 and z.weight * 10 <= v_total,
    'prizes', (select coalesce(jsonb_agg(jsonb_build_object('key', id, 'short', short, 'label', label, 'replay', kind = 'replay') order by weight desc, id), '[]'::jsonb) from app.game_prize where active),
    'kinds', app.setting('game_kinds'));
end $$;
create or replace function app.d_prizes(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('prizes', (select jsonb_agg(to_jsonb(z) order by z.id) from app.game_prize z), 'kinds', app.setting('game_kinds'),
    'plays_7d', (select count(*) from app.game_play where drawn_at > now() - interval '7 days'), 'claims_7d', (select count(*) from app.game_play where claimed_at > now() - interval '7 days')) $$;
create function app.d_game_kind_set(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v jsonb := app.setting('game_kinds'); w integer := (p ->> 'weight')::integer;
begin
  if not (v ? (p ->> 'kind')) then raise exception 'That game was not found.' using errcode = 'P0001'; end if;
  if w is null or w < 0 or w > 100 then raise exception 'Use a number from 0 to 100.' using errcode = 'P0001'; end if;
  update app.setting set value = v || jsonb_build_object(p ->> 'kind', w), updated_at = now() where key = 'game_kinds';
  return jsonb_build_object('ok', true);
exception when invalid_text_representation then raise exception 'Use a number from 0 to 100.' using errcode = 'P0001';
end $$;

-- ------------------------------------------------------------------ address autofill (ported from carmacars 2120)
-- Canadian civic addresses from Statistics Canada's Open Database of Addresses (Open Government Licence, Canada),
-- loaded by scripts/addresses/load.mjs. Only for the lister's private pickup address: the public page shows the area.
create table app.ca_address (
  id        bigint generated always as identity primary key,
  province  text not null check (province ~ '^[A-Z]{2}$'),
  num       text check (num is null or length(num) <= 20),
  street    text not null check (length(street) between 1 and 120),
  unit      text check (unit is null or length(unit) <= 20),
  city      text check (city is null or length(city) <= 80),
  postal    text check (postal is null or postal ~ '^[A-Z][0-9][A-Z] [0-9][A-Z][0-9]$'),
  lat       real,
  lng       real
);
create table app.address_import (
  id           integer generated always as identity primary key,
  provinces    text[] not null default '{}',
  run_url      text,
  status       text not null default 'running' check (status in ('running', 'done', 'failed')),
  counts       jsonb not null default '{}'::jsonb,
  skipped      jsonb not null default '{}'::jsonb,
  started_at   timestamptz not null default now(),
  finished_at  timestamptz
);
insert into app.setting (key, value, label, grp, is_public) values ('address_db_cap_mb', '4000', 'Largest database size (MB) the address import may reach', 'listing', false);
-- The search key: lower case, accents folded, punctuation to spaces, street types and directions shortened, the same
-- for the rows and the typed text. Immutable: the index is built on it.
create function app.addr_norm(p text) returns text
language sql immutable parallel safe as $$
  select btrim(regexp_replace(
    regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
    regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
      ' ' || regexp_replace(lower(translate(coalesce(p, ''), 'àâäáãåçéèêëíìîïñóòôöõúùûüýÿÀÂÄÁÃÅÇÉÈÊËÍÌÎÏÑÓÒÔÖÕÚÙÛÜÝ', 'aaaaaaceeeeiiiinooooouuuuyyAAAAAACEEEEIIIINOOOOOUUUUY')), '[^a-z0-9]+', ' ', 'g') || ' ',
      ' street ', ' st ', 'g'), ' avenue ', ' ave ', 'g'), ' road ', ' rd ', 'g'), ' drive ', ' dr ', 'g'), ' boulevard ', ' blvd ', 'g'),
      ' crescent ', ' cres ', 'g'), ' court ', ' crt ', 'g'), ' place ', ' pl ', 'g'), ' lane ', ' ln ', 'g'), ' circle ', ' cir ', 'g'),
      ' terrace ', ' terr ', 'g'), ' highway ', ' hwy ', 'g'), ' north ', ' n ', 'g'), ' south ', ' s ', 'g'), ' east ', ' e ', 'g'),
      ' west ', ' w ', 'g'))
$$;
create index ca_address_key on app.ca_address (app.addr_norm(coalesce(num, '') || ' ' || street || ' ' || coalesce(city, '')) text_pattern_ops);
create function app.addr_label(p_num text, p_street text, p_unit text, p_city text, p_province text, p_postal text) returns text
language sql immutable as $$
  select concat_ws(', ', btrim(coalesce(p_num, '') || ' ' || p_street), case when p_unit is not null then 'Unit ' || p_unit end, p_city, btrim(p_province || ' ' || coalesce(p_postal, ''))) $$;
-- Suggestions for a typed start ("65 front st w"): one index range, read in order and stopped at the limit. Signed-in
-- accounts only (the route checks the session and the rate limit).
create function app.api_address_search(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = app, pg_temp as $$
declare v_q text := app.addr_norm(left(coalesce(p ->> 'q', ''), 120));
begin
  if length(v_q) < 4 or v_q !~ '^[0-9]' or v_q !~ '[a-z]' then return jsonb_build_object('items', '[]'::jsonb); end if;
  return jsonb_build_object('items', coalesce((select jsonb_agg(jsonb_build_object('id', 'ca-' || x.id, 'label', app.addr_label(x.num, x.street, x.unit, x.city, x.province, x.postal)) order by x.k)
    from (select a.*, app.addr_norm(coalesce(a.num, '') || ' ' || a.street || ' ' || coalesce(a.city, '')) as k from app.ca_address a
          where app.addr_norm(coalesce(a.num, '') || ' ' || a.street || ' ' || coalesce(a.city, '')) like v_q || '%' limit 6) x), '[]'::jsonb));
end $$;
-- The lister picks a suggestion for one of their listings: the private address, postal code and point are stored, and
-- the pickup area is set to the matching place when the listing has none. The answer carries only what the form shows.
alter table app.listing add column pickup_lat real, add column pickup_lng real;
create function app.api_address_pick(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare a app.ca_address; l app.listing; v_place text;
begin
  if coalesce(p ->> 'address_id', '') !~ '^ca-[0-9]{1,18}$' then raise exception 'Choose an address from the list.' using errcode = 'P0001'; end if;
  select * into a from app.ca_address where id = substr(p ->> 'address_id', 4)::bigint;
  if a.id is null then raise exception 'Choose an address from the list.' using errcode = 'P0001'; end if;
  select * into l from app.listing where id = app.uuid_of(p, 'id') and account_id = app.uuid_of(p, 'account_id') and status <> 'archived' for update;
  if l.id is null then raise exception 'That listing was not found.' using errcode = 'P0001'; end if;
  select id into v_place from app.place where active and region = a.province and lower(name) = lower(a.city) limit 1;
  update app.listing set pickup_address = left(btrim(coalesce(a.num, '') || ' ' || a.street) || case when a.unit is not null then ', Unit ' || a.unit else '' end || coalesce(', ' || a.city, ''), 200),
    pickup_postal = a.postal, pickup_lat = a.lat, pickup_lng = a.lng, place_id = coalesce(place_id, v_place) where id = l.id returning * into l;
  return jsonb_build_object('pickup_address', l.pickup_address, 'pickup_postal', l.pickup_postal, 'place_id', l.place_id);
end $$;
-- the import (scripts/addresses/load.mjs, with the database owner's connection for COPY)
create function app.api_address_import_begin(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare v integer;
begin
  insert into app.address_import (provinces, run_url) values (coalesce(array(select jsonb_array_elements_text(p -> 'provinces')), '{}'), left(p ->> 'run_url', 300)) returning id into v;
  return jsonb_build_object('id', v, 'db_bytes', pg_database_size(current_database()), 'cap_bytes', app.setting_int('address_db_cap_mb')::bigint * 1024 * 1024,
    'rows', (select count(*) from app.ca_address), 'table_bytes', pg_total_relation_size('app.ca_address'));
end $$;
create function app.api_address_import_mark(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('mark', (select coalesce(max(id), 0) from app.ca_address where province = upper(p ->> 'province'))) $$;
create function app.api_address_import_prune(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare n integer;
begin
  delete from app.ca_address where id between (p ->> 'from')::bigint and (p ->> 'to')::bigint and province = upper(p ->> 'province');
  get diagnostics n = row_count;
  return jsonb_build_object('n', n);
end $$;
create function app.api_address_import_finish(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  with u as (update app.address_import set status = case when p ->> 'status' in ('done', 'failed') then p ->> 'status' else 'done' end, counts = coalesce(p -> 'counts', '{}'::jsonb), skipped = coalesce(p -> 'skipped', '{}'::jsonb), finished_at = now()
             where id = (p ->> 'id')::integer returning 1) select jsonb_build_object('ok', exists (select 1 from u)) $$;

-- ------------------------------------------------------------------ Search Console: the daily sync
insert into app.setting (key, value, label, grp, is_public) values
  ('gsc_sync_on', 'true', 'Read Search Console once a day when it is connected', 'seo', false),
  ('gsc_inspect_per_day', '20', 'Most pages inspected a day in Search Console', 'seo', false);
-- The link is made by an Admin (the OAuth callback route, or the fake adapter outside production).
create function app.api_gsc_connect(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if not exists (select 1 from app.staff where id = app.uuid_of(p, 'staff_id') and active and (role = 'admin' or owner)) then raise exception 'This is for administrators.' using errcode = '42501'; end if;
  if nullif(p ->> 'refresh_token', '') is not null then perform app.gsc_token_set(p ->> 'refresh_token'); end if;
  update app.gsc_link set status = 'connected', account_email = left(lower(p ->> 'email'), 200), connected_at = now(), connected_by = app.uuid_of(p, 'staff_id'), last_error = null, last_error_at = null, last_sync_day = null, last_attempt_at = null, updated_at = now() where id;
  update app.owner_step set done_at = coalesce(done_at, now()) where code = 'search_console';
  insert into app.audit_log (actor, action, subject, detail) values (p ->> 'staff_id', 'gsc_connect', 'search_console', jsonb_build_object('fake', coalesce((p ->> 'fake')::boolean, false)));
  return jsonb_build_object('ok', true);
end $$;
create function app.d_gsc_disconnect(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  perform app.gsc_token_set(null);
  update app.gsc_link set status = 'not_connected', account_email = null, property = null, connected_at = null, connected_by = null, last_error = null, updated_at = now() where id;
  return jsonb_build_object('ok', true);
end $$;
-- Is today's sync due? Connected, switched on, not done today, and not tried in the last hour. The answer carries the
-- token for the server only. With the fake adapter (never in production) a stand-in token is used.
create function app.api_gsc_begin(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare l app.gsc_link; v_today date := (now() at time zone 'America/Toronto')::date; v_max integer := coalesce(app.setting_int('gsc_inspect_per_day'), 0);
begin
  select * into l from app.gsc_link where id for update;
  if l.status = 'not_connected' or not app.setting_bool('gsc_sync_on') or l.last_sync_day = v_today or (l.last_attempt_at is not null and l.last_attempt_at > now() - interval '1 hour' and not coalesce((p ->> 'force')::boolean, false)) then
    return jsonb_build_object('due', false);
  end if;
  update app.gsc_link set last_attempt_at = now() where id;
  return jsonb_build_object('due', true, 'connected', true, 'refresh_token', coalesce(app.gsc_token(), case when coalesce((p ->> 'fake')::boolean, false) then 'fake-refresh-token' end), 'property', l.property,
    'inspect_max', v_max, 'rewrite_on', false,
    'pages', (select coalesce(jsonb_agg(x.path), '[]'::jsonb) from (
      select s.path from (select '/listing/' || slug as path from app.listing where status = 'published' union all select '/rent/' || id from app.category where active) s
      left join app.gsc_url_inspection i on i.path = s.path order by i.inspected_at nulls first, s.path limit greatest(v_max, 0)) x));
end $$;
create function app.api_gsc_finish(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_today date := (now() at time zone 'America/Toronto')::date; t jsonb := p -> 'totals';
begin
  if not coalesce((p ->> 'ok')::boolean, false) then
    update app.gsc_link set status = 'error', last_error = left(coalesce(p ->> 'error', 'The sync failed'), 300), last_error_at = now(), updated_at = now() where id;
    return jsonb_build_object('ok', false);
  end if;
  update app.gsc_link set status = 'connected', property = left(p ->> 'property', 300), last_sync_at = now(), last_sync_day = v_today, last_error = left(p ->> 'warning', 300), last_error_at = case when p ->> 'warning' is not null then now() end,
    window_start = (p ->> 'window_start')::date, window_end = (p ->> 'window_end')::date, clicks = coalesce((t ->> 'clicks')::bigint, 0), impressions = coalesce((t ->> 'impressions')::bigint, 0),
    ctr = (t ->> 'ctr')::numeric, position = (t ->> 'position')::numeric, sitemap_path = left(p #>> '{sitemap,path}', 300), sitemap_at = case when (p #>> '{sitemap,ok}')::boolean then now() else sitemap_at end,
    sitemap_error = left(p #>> '{sitemap,error}', 300), inspected_last = coalesce(jsonb_array_length(p -> 'inspected'), 0), updated_at = now() where id;
  delete from app.gsc_page_queries; delete from app.gsc_page_totals;
  insert into app.gsc_page_totals (path, clicks, impressions, ctr, position, window_start, window_end)
    select x ->> 'path', (x ->> 'clicks')::integer, (x ->> 'impressions')::integer, (x ->> 'ctr')::numeric, (x ->> 'position')::numeric, (p ->> 'window_start')::date, (p ->> 'window_end')::date
    from jsonb_array_elements(coalesce(p -> 'pages', '[]'::jsonb)) x on conflict (path) do nothing;
  insert into app.gsc_page_queries (page, query, clicks, impressions, ctr, position, window_start, window_end)
    select x ->> 'path', left(x ->> 'query', 300), (x ->> 'clicks')::integer, (x ->> 'impressions')::integer, (x ->> 'ctr')::numeric, (x ->> 'position')::numeric, (p ->> 'window_start')::date, (p ->> 'window_end')::date
    from jsonb_array_elements(coalesce(p -> 'rows', '[]'::jsonb)) x on conflict (page, query) do nothing;
  insert into app.gsc_url_inspection (path, state, bucket, sitemap, last_crawl, inspected_at)
    select x ->> 'path', left(x ->> 'state', 200), x ->> 'bucket', x ->> 'sitemap', (x ->> 'last_crawl')::timestamptz, now() from jsonb_array_elements(coalesce(p -> 'inspected', '[]'::jsonb)) x
    on conflict (path) do update set state = excluded.state, bucket = excluded.bucket, sitemap = excluded.sitemap, last_crawl = excluded.last_crawl, inspected_at = now();
  return jsonb_build_object('ok', true);
end $$;
create function app.d_search_console(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
begin
  perform app.need_role('admin', 'marketing');
  return (select jsonb_build_object('status', l.status, 'account_email', l.account_email, 'property', l.property, 'last_sync_at', l.last_sync_at, 'last_error', l.last_error, 'window_start', l.window_start, 'window_end', l.window_end,
    'clicks', l.clicks, 'impressions', l.impressions, 'ctr', l.ctr, 'position', l.position, 'sitemap_at', l.sitemap_at, 'sitemap_error', l.sitemap_error,
    'pages', (select coalesce(jsonb_agg(to_jsonb(t) order by t.clicks desc, t.impressions desc), '[]'::jsonb) from (select path, clicks, impressions, ctr, position from app.gsc_page_totals order by clicks desc, impressions desc limit 50) t),
    'queries', (select coalesce(jsonb_agg(to_jsonb(q) order by q.impressions desc), '[]'::jsonb) from (select query, sum(clicks) as clicks, sum(impressions) as impressions from app.gsc_page_queries group by query order by sum(impressions) desc limit 50) q),
    'coverage', (select coalesce(jsonb_object_agg(bucket, n), '{}'::jsonb) from (select bucket, count(*) n from app.gsc_url_inspection group by bucket) c)) from app.gsc_link l where l.id);
end $$;

-- ------------------------------------------------------------------ the hot-visitor alert
-- The same score as kit track/signals intentScore: a weight per kind, at most three of a kind, half weight at the
-- edge of a seven day window. A visitor who crosses into hot raises one alert; again only after falling back to cold.
insert into app.setting (key, value, label, grp, is_public) values
  ('signal_weights', '{"page_view": 1, "browse": 2, "search": 3, "quote_seen": 12, "step": 8, "form_started": 15, "form_abandoned": 10, "pay_left": 20, "contact_click": 25, "cta_click": 6, "chat_opened": 10, "email_link_opened": 10, "help_open": 4, "friction": -3}', 'Visitor signals: points per kind', 'signals', false),
  ('hot_visitor_score', '60', 'Score at which a visitor counts as hot (30 is warm)', 'signals', false);
create table app.visitor_hot (
  visitor    text primary key,
  score      integer not null,
  level      text not null check (level in ('cold', 'warm', 'hot')),
  alerted_at timestamptz,
  updated_at timestamptz not null default now()
);
create function app.intent_score(p_visitor text, p_now timestamptz default now()) returns integer
language sql stable security definer set search_path = app, pg_temp as $$
  select least(100, greatest(0, round(coalesce(sum(e.w * (1 - extract(epoch from (p_now - e.at)) / 604800.0 / 2)), 0))))::integer
  from (select s.at, (app.setting('signal_weights') ->> s.kind)::numeric as w, row_number() over (partition by s.kind order by s.at desc) as rn
        from app.visitor_signal s where s.visitor = p_visitor and s.at > p_now - interval '7 days' and s.at <= p_now and app.setting('signal_weights') ? s.kind) e
  where e.rn <= 3 $$;
create function app.api_tick_signals(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare r record; v_hot integer := coalesce(app.setting_int('hot_visitor_score'), 60); v_level text; v_prev app.visitor_hot; n integer := 0;
begin
  for r in select distinct visitor from app.visitor_signal where at > now() - interval '15 minutes' loop
    v_level := case when app.intent_score(r.visitor) >= v_hot then 'hot' when app.intent_score(r.visitor) >= v_hot / 2 then 'warm' else 'cold' end;
    select * into v_prev from app.visitor_hot where visitor = r.visitor;
    insert into app.visitor_hot as h (visitor, score, level) values (r.visitor, app.intent_score(r.visitor), v_level)
      on conflict (visitor) do update set score = excluded.score, level = excluded.level, updated_at = now(), alerted_at = case when excluded.level = 'cold' then null else h.alerted_at end;
    if v_level = 'hot' and coalesce(v_prev.level, 'cold') <> 'hot' and (v_prev.alerted_at is null or v_prev.level = 'cold') then
      insert into app.alert (staff_id, code, tier, title, body, url, grp)
        select s.id, 'hot_visitor', 'normal', 'A visitor is very interested right now', 'Open Visitors to see what they looked at. Offer help if they call or write.', '/staff/visitors', 'visitors'
        from app.staff s where s.active and s.role in ('admin', 'support', 'marketing');
      update app.visitor_hot set alerted_at = now() where visitor = r.visitor;
      n := n + 1;
    end if;
  end loop;
  delete from app.visitor_hot where updated_at < now() - interval '8 days';
  if n > 0 then perform app.live_bump(array['alerts', 'visitors']); end if;
  return jsonb_build_object('hot', n);
end $$;
create or replace function app.d_visitors(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(to_jsonb(v) order by v.last_at desc), '[]'::jsonb) from (
    select left(s.visitor, 8) as visitor, count(*) as events, count(*) filter (where s.kind = 'page_view') as pages, max(s.at) as last_at, (array_agg(s.path order by s.at desc))[1] as last_path,
           (array_agg(s.referrer order by s.at) filter (where s.referrer is not null))[1] as came_from, array_agg(distinct s.kind) as kinds,
           coalesce(max(h.score), 0) as score, coalesce(max(h.level), 'cold') as level
    from app.visitor_signal s left join app.visitor_hot h on h.visitor = s.visitor where s.at > now() - interval '1 day' group by s.visitor order by max(s.at) desc limit 200) v $$;

-- ------------------------------------------------------------------ site health and job failures
create table app.job_run (
  name         text primary key check (name ~ '^[a-z][a-z0-9_]{1,39}$'),
  last_ok_at   timestamptz,
  last_fail_at timestamptz,
  fails        integer not null default 0 check (fails >= 0),
  last_error   text,
  updated_at   timestamptz not null default now()
);
create table app.health_problem (
  code       text primary key,
  detail     text not null,
  since      timestamptz not null default now(),
  last_seen  timestamptz not null default now(),
  emailed_at timestamptz
);
insert into app.setting (key, value, label, grp, is_public) values
  ('health_job_fails', '3', 'Job failures in a row before a site health email', 'health', false),
  ('health_queue_minutes', '120', 'Minutes email or IndexNow may wait in the queue before a site health email', 'health', false);
create function app.api_job_report(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  with u as (insert into app.job_run as j (name, last_ok_at, last_fail_at, fails, last_error)
    select x ->> 'name', case when (x ->> 'ok')::boolean then now() end, case when not (x ->> 'ok')::boolean then now() end, case when (x ->> 'ok')::boolean then 0 else 1 end, case when not (x ->> 'ok')::boolean then left(x ->> 'error', 300) end
    from jsonb_array_elements(coalesce(p -> 'jobs', '[]'::jsonb)) x where x ->> 'name' ~ '^[a-z][a-z0-9_]{1,39}$'
    on conflict (name) do update set last_ok_at = coalesce(excluded.last_ok_at, j.last_ok_at), last_fail_at = coalesce(excluded.last_fail_at, j.last_fail_at), fails = case when excluded.fails = 0 then 0 else j.fails + 1 end,
      last_error = case when excluded.fails = 0 then null else excluded.last_error end, updated_at = now() returning 1)
  select jsonb_build_object('n', (select count(*) from u)) $$;
-- What is wrong right now, as plain words. A new problem alerts the admins and sends one email; when it clears, one
-- email says so. Nothing repeats while a problem lasts.
create function app.api_tick_health(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_notices jsonb := '[]'::jsonb; v_admins jsonb := app.staff_emails('admin'); r record; v_wait integer := coalesce(app.setting_int('health_queue_minutes'), 120);
begin
  create temporary table if not exists now_wrong (code text primary key, detail text not null) on commit drop;
  truncate now_wrong;
  insert into now_wrong select 'job_' || name, 'The ' || name || ' job failed ' || fails || ' times in a row' || coalesce(': ' || last_error, '') from app.job_run where fails >= coalesce(app.setting_int('health_job_fails'), 3);
  insert into now_wrong select 'email_waiting', count(*) || ' emails have waited more than ' || v_wait || ' minutes to be sent' from app.notification_outbox
    where status = 'queued' and created_at < now() - make_interval(mins => v_wait) and (send_after is null or send_after < now() - make_interval(mins => v_wait)) having count(*) > 0;
  insert into now_wrong select 'email_failing', count(*) || ' emails failed in the last hour' from app.notification_outbox where status = 'failed' and created_at > now() - interval '1 hour' having count(*) >= 5;
  insert into now_wrong select 'indexnow_waiting', count(*) || ' changed pages have waited more than ' || v_wait || ' minutes to be told to search engines' from app.indexnow_queue
    where sent_at is null and queued_at < now() - make_interval(mins => v_wait) having count(*) > 0;
  insert into now_wrong select 'search_console', 'The Search Console sync fails: ' || coalesce(last_error, 'no detail') from app.gsc_link where status = 'error' and last_error_at < now() - interval '1 day';
  for r in insert into app.health_problem (code, detail, emailed_at) select code, detail, now() from now_wrong on conflict (code) do update set last_seen = now(), detail = excluded.detail returning code, detail, since, (xmax = 0) as fresh loop
    if r.fresh then
      insert into app.alert (staff_id, code, tier, title, body, url, grp) select s.id, 'site_health', 'urgent', 'A site check failed', r.detail, '/admin/health', 'health' from app.staff s where s.active and (s.role = 'admin' or s.owner);
      v_notices := v_notices || jsonb_build_object('code', 'staff_site_health', 'to', v_admins, 'data', jsonb_build_object('problem', r.detail, 'since', to_char(r.since at time zone 'America/Toronto', 'FMMonth FMDD, HH24:MI')));
    end if;
  end loop;
  for r in delete from app.health_problem h where not exists (select 1 from now_wrong w where w.code = h.code) returning code, detail, since loop
    update app.alert set read_at = coalesce(read_at, now()) where code = 'site_health' and body = r.detail;
    v_notices := v_notices || jsonb_build_object('code', 'staff_site_recovered', 'to', v_admins, 'data', jsonb_build_object('problem', r.detail, 'since', to_char(r.since at time zone 'America/Toronto', 'FMMonth FMDD, HH24:MI')));
  end loop;
  if jsonb_array_length(v_notices) > 0 then perform app.live_bump(array['alerts']); end if;
  return jsonb_build_object('notices', v_notices, 'problems', (select count(*) from app.health_problem));
end $$;
create function app.d_site_health(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object(
    'problems', (select coalesce(jsonb_agg(jsonb_build_object('code', code, 'detail', detail, 'since', since) order by since), '[]'::jsonb) from app.health_problem),
    'jobs', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'last_ok_at', last_ok_at, 'last_fail_at', last_fail_at, 'fails', fails, 'last_error', last_error) order by name), '[]'::jsonb) from app.job_run),
    'outbox', (select jsonb_build_object('queued', count(*) filter (where status = 'queued'), 'failed_24h', count(*) filter (where status = 'failed' and created_at > now() - interval '1 day'), 'sent_24h', count(*) filter (where status = 'sent' and sent_at > now() - interval '1 day')) from app.notification_outbox),
    'schema', (select version from app.schema_marker),
    'addresses', (select count(*) from app.ca_address)) $$;

-- ------------------------------------------------------------------ per-item search copy
-- One title and one description per listing, written from its own data whenever it changes. Marketing may write
-- their own (kept until they clear it). The listing page uses these for its title and description tags.
alter table app.listing add column seo_title text check (seo_title is null or length(seo_title) between 20 and 60),
  add column seo_description text check (seo_description is null or length(seo_description) between 70 and 160),
  add column seo_manual boolean not null default false;
create function app.listing_seo_copy(l app.listing) returns jsonb
language plpgsql stable security definer set search_path = app, pg_temp as $$
declare v_place text := (select name from app.place where id = l.place_id); v_cat text := (select lower(name) from app.category where id = l.category_id);
  v_title text; v_desc text; v_item text := btrim(l.title); v_price text := case when l.price_day_cents is not null then '$' || trim(to_char(l.price_day_cents / 100.0, 'FM999990.00')) end;
begin
  if length(v_item) = 0 or v_place is null then return jsonb_build_object('title', null, 'description', null); end if;
  v_title := v_item || ': rent in ' || v_place;
  if length(v_title) > 53 then v_title := btrim(left(v_item, greatest(53 - length(': rent in ' || v_place), 12))) || ': rent in ' || v_place; end if;
  v_title := left(v_title, 53);
  if length(v_title) < 20 then v_title := left(v_title || ' on Ajar by the day', 53); end if;
  v_desc := 'Rent ' || v_item || ' in ' || v_place || coalesce(' for ' || v_price || ' a day', '') || ' on Ajar.'
    || case l.condition when 'new' then ' New condition.' when 'like_new' then ' Like new.' when 'good' then ' Good condition.' when 'well_used' then ' Well used and working.' else '' end
    || coalesce(' Weekly price ' || '$' || trim(to_char(l.price_week_cents / 100.0, 'FM999990.00')) || '.', '')
    || ' Pick up locally from a verified neighbour' || coalesce(' in ' || v_cat, '') || '. Send a rent request with your dates: nothing is charged to ask.';
  if length(v_desc) > 160 then v_desc := regexp_replace(left(v_desc, 158), '[\s,.;:]+\S*$', '') || '.'; end if;
  if length(v_desc) < 70 then v_desc := rpad(v_desc || ' Browse more rentals near you on Ajar.', 70, '.'); end if;
  return jsonb_build_object('title', v_title, 'description', v_desc);
end $$;
create function app.listing_seo_fill() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
declare c jsonb;
begin
  if new.seo_manual then return new; end if;
  c := app.listing_seo_copy(new);
  new.seo_title := c ->> 'title'; new.seo_description := c ->> 'description';
  return new;
end $$;
create trigger listing_seo before insert or update of title, place_id, category_id, price_day_cents, price_week_cents, condition, seo_manual on app.listing for each row execute function app.listing_seo_fill();
update app.listing set seo_manual = false;
create function app.d_listing_seo_set(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare l app.listing; v_t text := nullif(btrim(coalesce(p ->> 'title', '')), ''); v_d text := nullif(btrim(coalesce(p ->> 'description', '')), '');
begin
  perform app.need_role('admin', 'marketing');
  if v_t is null and v_d is null then
    update app.listing set seo_manual = false where id = app.uuid_of(p, 'id') returning * into l;
  else
    if v_t is null or length(v_t) not between 20 and 53 then raise exception 'Write a title of 20 to 53 characters (the site adds its name).' using errcode = 'P0001'; end if;
    if v_d is null or length(v_d) not between 70 and 160 then raise exception 'Write a description of 70 to 160 characters.' using errcode = 'P0001'; end if;
    if app.has_contact(v_t || ' ' || v_d) then raise exception 'Leave phone numbers and email addresses out of search copy.' using errcode = 'P0001'; end if;
    update app.listing set seo_manual = true, seo_title = v_t, seo_description = v_d where id = app.uuid_of(p, 'id') returning * into l;
  end if;
  if l.id is null then raise exception 'That listing was not found.' using errcode = 'P0001'; end if;
  if l.status = 'published' then perform app.listing_touch_public(l); end if;
  return jsonb_build_object('ok', true, 'title', l.seo_title, 'description', l.seo_description, 'manual', l.seo_manual);
end $$;
-- the public read and the staff list carry the copy
create or replace function app.listing_card(l app.listing) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('id', l.id, 'slug', l.slug, 'title', l.title, 'price_day_cents', l.price_day_cents, 'price_week_cents', l.price_week_cents, 'category_id', l.category_id,
    'category', (select name from app.category where id = l.category_id), 'place_id', l.place_id, 'place', (select name from app.place where id = l.place_id),
    'condition', l.condition, 'published_at', l.published_at, 'status', l.status, 'seo_title', l.seo_title, 'seo_description', l.seo_description, 'seo_manual', l.seo_manual,
    'photo', (select jsonb_build_object('key', ph.storage_key, 'alt', ph.alt) from app.listing_photo ph where ph.listing_id = l.id and ph.status = 'ready' order by ph.sort, ph.created_at limit 1)) $$;

-- ------------------------------------------------------------------ owner steps as they stand (hosting on the Almash server)
delete from app.owner_step;
insert into app.owner_step (code, title, how, sort) values
  ('github_repo', 'Create the GitHub repository and connect it', 'Create almashdev/ajar (private), connect it to this project and push main. The CI workflow is in the repository.', 10),
  ('deploy_key', 'Deploy key and host in GitHub', 'Repository Settings, Secrets and variables, Actions: add the secret DEPLOY_SSH_KEY and the variables DEPLOY_HOST and PUBLIC_HOST (ajar.rent).', 20),
  ('server_env', 'Server env file for ajar', 'On the Almash server confirm the infra bootstrap wrote the env file for ajar with every value named in .env.example.', 30),
  ('dns', 'Point ajar.rent at the Almash server', 'Cloudflare, ajar.rent, DNS: ajar.rent and www to the server, proxied. Cloudflare is DNS and proxy only.', 40),
  ('hub_keys', 'Hub keys for staff sign-in', 'In the Almash hub add the business ajar with the callback https://ajar.rent/sso/callback and copy both key pairs into the server env file.', 50),
  ('email_ses', 'Verify ajar.rent in Amazon SES', 'SES: verify the domain (three DNS records in Cloudflare), ask for production access, put the keys in the server env file.', 60),
  ('email_resend', 'Add ajar.rent in Resend (fallback)', 'Resend: add the domain and put RESEND_API_KEY in the server env file.', 70),
  ('turnstile', 'Turnstile widget for ajar.rent', 'Cloudflare, Turnstile, Add widget, hostname ajar.rent. Site key to the build variable, secret to the server env file.', 80),
  ('search_console', 'Connect Search Console', 'Staff portal, Search Console: press Connect and approve with the Google account that owns ajar.rent. Needs a Google OAuth client in the server env file.', 90),
  ('indexnow', 'IndexNow key', 'Any random 32 character string as INDEXNOW_KEY in the server env file.', 100),
  ('shared_line', 'Shared phone number in settings', 'Admin, Settings, Phone: paste the shared line number so Call and Text buttons appear.', 110),
  ('addresses', 'Load the Canadian address database', 'Run the Addresses workflow once (Ontario first). Until then listers type the pickup address by hand.', 120);
-- The deploy annotation reads this (scripts/owner-steps.mjs): every step still open, with the exact step.
create function app.api_owner_steps(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('key', code, 'feature', title, 'step', how) order by sort), '[]'::jsonb) from app.owner_step where done_at is null $$;

select app.posture(array['api_allow', 'door_allow', 'ca_address', 'address_import', 'visitor_hot', 'job_run', 'health_problem']);
update app.schema_marker set version = 15, applied_at = now();
