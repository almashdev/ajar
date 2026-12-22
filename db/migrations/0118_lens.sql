-- 0118 REQ-112 (Almash REQ-103, reference platform REQ-1096, 1097, 1245): Lens from the kit (sql/lens.sql.tmpl, kit 0.46.0). Clicks, rage and dead clicks, scroll depth,
-- masked page copies with a replay, heat maps, the channel of each visit and a Watch page on a live visitor, for Admin and Marketing
-- (Marketing is this brand's Sales role). Only visitors who accept analytics, public pages only, nothing typed; a signed-in member keeps clicks only.
-- Lens (Almash REQ-103, ported from the reference platform's Lens: REQ-1096 and REQ-1097). The site's own page analytics:
-- where people click, rage clicks, dead clicks, how far down they read, replays of a page with a cursor, heat maps, the
-- channel a visit came from (AI answer engines named) and a staff member watching the page a live visitor has open.
-- Recorded only after the visitor accepts analytics (the recorder checks the cookie choice), on public pages only, never what
-- a person types: the page copy is masked in the browser and cleaned again when staff read it. A signed-in person keeps
-- clicks and scrolling only: no page copy and no live view. Page copies are capped: 12 a tab, 20 an hour a visitor, the
-- setting's megabytes an hour for the site (default 200), and in all (default 2048, the oldest deleted first each hour). Nothing here is reachable by the browser roles: the brand's
-- /api/lens and /api/staff/lens routes call these functions as service_role (kit lens/server.ts), which may only read the tables.
-- Apply after platform, signals and alerts. The brand runs app.lens_housekeeping() once an hour from its tick.

create table app.lens_setting (
  id             boolean primary key default true check (id),
  enabled        boolean not null default true,
  sample_percent integer not null default 20 check (sample_percent between 0 and 100),
  keep_days      integer not null default 30 check (keep_days between 7 and 180),
  live_enabled   boolean not null default true,
  copy_hour_mb   integer not null default 200 check (copy_hour_mb between 1 and 5000),
  copy_total_mb  integer not null default 2048 check (copy_total_mb between 1 and 100000),
  updated_at     timestamptz not null default now()
);
insert into app.lens_setting default values;
comment on table app.lens_setting is 'Lens: on or off, the share of visits whose page copy and replay are kept, days kept, live watching on or off, and the most page copies kept in one hour and in all (MB). An Admin changes it in Lens.';

create table app.lens_session (
  id          uuid primary key,
  visitor     text not null check (length(visitor) between 8 and 64),
  signed_in   boolean not null default false,
  channel     text not null default 'direct' check (channel ~ '^[a-z_]{1,20}$'),
  grp         text not null default 'direct' check (grp in ('ai', 'search', 'ads', 'social', 'email', 'referral', 'direct')),
  last_path   text,
  started_at  timestamptz not null default now(),
  last_seen   timestamptz not null default now()
);
create index lens_session_seen on app.lens_session (last_seen desc);
create index lens_session_started on app.lens_session (started_at desc);
comment on table app.lens_session is 'Lens: one browser tab of a visitor who accepted analytics (the id is made in the tab; the visitor key is the daily anonymous hash).';

create table app.lens_view (
  id          bigint generated always as identity primary key,
  session_id  uuid not null references app.lens_session (id) on delete cascade,
  view_key    uuid not null,
  path        text not null check (path ~ '^/[^ ]*$' and length(path) <= 300),
  device      text not null check (device in ('phone', 'tablet', 'desktop')),
  vw integer, vh integer, doc_h integer,
  max_depth   integer not null default 0 check (max_depth between 0 and 100),
  active_ms   integer not null default 0,
  clicks      integer not null default 0,
  rage        integer not null default 0,
  dead        integer not null default 0,
  at          timestamptz not null default now(),
  unique (session_id, view_key)
);
create index lens_view_path on app.lens_view (path, device, at desc);
create index lens_view_at on app.lens_view (at desc);
comment on table app.lens_view is 'Lens: one page view with how far down it was read, time on it, clicks, rage clicks and dead clicks.';

create table app.lens_click (
  id       bigint generated always as identity primary key,
  view_id  bigint not null references app.lens_view (id) on delete cascade,
  path     text not null,
  device   text not null check (device in ('phone', 'tablet', 'desktop')),
  kind     text not null check (kind in ('c', 'r', 'd')),
  x        smallint not null check (x between 0 and 1000),
  y        integer not null check (y >= 0),
  sel      text not null default '' check (length(sel) <= 80),
  at       timestamptz not null default now()
);
create index lens_click_view on app.lens_click (view_id);
create index lens_click_heat on app.lens_click (path, device, at desc);
comment on table app.lens_click is 'Lens: where a click landed (x in thousandths of the page width, y in pixels from the top) and the kind of element (tag and classes, never its text). c click, r rage click, d dead click.';

create table app.lens_recording (
  view_id    bigint primary key references app.lens_view (id) on delete cascade,
  session_id uuid not null references app.lens_session (id) on delete cascade,
  path       text not null,
  device     text not null check (device in ('phone', 'tablet', 'desktop')),
  vw integer, vh integer, doc_h integer,
  html       bytea not null,
  track      jsonb not null default '[]'::jsonb,
  at         timestamptz not null default now()
);
create index lens_recording_page on app.lens_recording (path, device, at desc);
create index lens_recording_session on app.lens_recording (session_id);
create index lens_recording_at on app.lens_recording (at desc);
comment on table app.lens_recording is 'Lens: the masked copy of a page (gzip) with the cursor and scroll track of that view. Inputs emptied, emails and phone numbers hidden, no scripts.';

create table app.lens_watch (
  session_id uuid primary key references app.lens_session (id) on delete cascade,
  by_staff   uuid references app.staff (id) on delete set null,
  started_at timestamptz not null default now(),
  until      timestamptz not null
);
create index lens_watch_by_staff on app.lens_watch (by_staff);
comment on table app.lens_watch is 'Lens: a staff member watches this live visitor until this time (10 minutes, renewed by the staff screen). Each start is in the audit log.';

create table app.lens_frame (
  session_id uuid primary key references app.lens_session (id) on delete cascade,
  seq        bigint not null default 0,
  html_seq   bigint not null default 0,
  html       bytea,
  pos        jsonb not null default '{}'::jsonb,
  at         timestamptz not null default now()
);
comment on table app.lens_frame is 'Lens: the latest frame of a watched live visitor (one row, replaced every 2 seconds, deleted when the watch ends).';

do $$
declare t text;
begin
  foreach t in array array['lens_setting', 'lens_session', 'lens_view', 'lens_click', 'lens_recording', 'lens_watch', 'lens_frame'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated', t);
    execute format('grant select on app.%I to service_role', t);
  end loop;
end $$;

-- ================================================================ the recorder (service role only)
create function app.lens_state() returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('on', s.enabled, 'sample', s.sample_percent, 'live', s.live_enabled,
    'watching', coalesce((select jsonb_agg(w.session_id) from app.lens_watch w where w.until > now()), '[]'::jsonb))
    from app.lens_setting s
$$;

-- p: the cleaned batch (kit lens/model.ts cleanLens) plus visitor, signed_in, and on a page start channel and grp, all set by
-- the server. Returns whether a staff member watches this tab.
create function app.lens_ingest(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  ps app.lens_setting;
  v_sid uuid;
  v_visitor text := p ->> 'visitor';
  v_signed boolean := coalesce((p ->> 'signed_in')::boolean, false);
  v_view bigint;
  v_watch boolean;
  v_dev text := p ->> 'dev';
  c jsonb;
  n_c integer := 0; n_r integer := 0; n_d integer := 0;
  v_have integer;
  v_got uuid;
  v_z bytea;
  v_track jsonb := case when jsonb_typeof(p -> 'track') = 'array' then p -> 'track' else '[]'::jsonb end;
  v_uuid constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  select * into ps from app.lens_setting;
  if not coalesce(ps.enabled, false) then return jsonb_build_object('on', false); end if;
  if coalesce(p ->> 'sid', '') !~ v_uuid or length(coalesce(v_visitor, '')) not between 8 and 64 then return jsonb_build_object('on', true, 'watch', false); end if;
  -- live frames come only while a staff member watches; everything else is paced per visitor
  if not coalesce((p ->> 'live')::boolean, false) and not app.rate_limit('lens:' || v_visitor, 900, interval '1 hour') then return jsonb_build_object('on', true, 'watch', false); end if;
  v_sid := (p ->> 'sid')::uuid;
  -- a tab id belongs to the visitor who sent it first: another visitor sending the same id gets a session of its own (made
  -- from the id and its visitor key, so its later batches land together) and never writes into the first one
  for i in 1 .. 2 loop
    insert into app.lens_session as ls (id, visitor, signed_in, channel, grp, last_path)
    values (v_sid, v_visitor, v_signed, coalesce(p ->> 'channel', 'direct'), coalesce(p ->> 'grp', 'direct'), left(p ->> 'path', 300))
    on conflict (id) do update set last_seen = now(), last_path = excluded.last_path, signed_in = ls.signed_in or excluded.signed_in
      where ls.visitor = excluded.visitor
    returning ls.id into v_got;
    exit when v_got is not null;
    if i = 2 then return jsonb_build_object('on', true, 'watch', false); end if;
    v_sid := md5(v_sid::text || ':' || v_visitor)::uuid;
  end loop;
  -- a signed-in person's pages carry their name and their own records: clicks and scrolling only, never a page copy
  if v_signed or (select signed_in from app.lens_session where id = v_sid) then p := p - 'z'; end if;
  v_watch := ps.live_enabled and not v_signed and exists (select 1 from app.lens_watch w where w.session_id = v_sid and w.until > now());
  -- a live frame: replaces the one row of this tab, and only while someone watches
  if coalesce((p ->> 'live')::boolean, false) then
    if v_watch then
      if p ? 'z' then v_z := decode(p ->> 'z', 'base64'); if length(v_z) < 2 or get_byte(v_z, 0) <> 31 or get_byte(v_z, 1) <> 139 then v_z := null; end if; end if;
      insert into app.lens_frame (session_id, seq, html_seq, html, pos) values (v_sid, 1, case when v_z is not null then 1 else 0 end, v_z, coalesce(p -> 'pos', '{}'::jsonb))
        on conflict (session_id) do update set seq = app.lens_frame.seq + 1, at = now(), pos = excluded.pos,
          html = coalesce(excluded.html, app.lens_frame.html),
          html_seq = case when excluded.html is not null then app.lens_frame.seq + 1 else app.lens_frame.html_seq end;
    end if;
    return jsonb_build_object('on', true, 'watch', v_watch);
  end if;
  if coalesce((p ->> 'poll')::boolean, false) then return jsonb_build_object('on', true, 'watch', v_watch); end if;
  if coalesce(p ->> 'pv', '') !~ v_uuid or coalesce(p ->> 'path', '') !~ '^/[^ ]*$' or v_dev not in ('phone', 'tablet', 'desktop') then
    return jsonb_build_object('on', true, 'watch', v_watch);
  end if;
  for c in select * from jsonb_array_elements(case when jsonb_typeof(p -> 'clicks') = 'array' then p -> 'clicks' else '[]'::jsonb end) loop
    case c ->> 'k' when 'r' then n_r := n_r + 1; when 'd' then n_d := n_d + 1; else n_c := n_c + 1; end case;
  end loop;
  insert into app.lens_view (session_id, view_key, path, device, vw, vh, doc_h, max_depth, active_ms, clicks, rage, dead)
  values (v_sid, (p ->> 'pv')::uuid, left(p ->> 'path', 300), v_dev, (p ->> 'vw')::int, (p ->> 'vh')::int, (p ->> 'dh')::int,
          least(greatest(coalesce((p ->> 'depth')::int, 0), 0), 100), greatest(coalesce((p ->> 'act')::int, 0), 0), n_c + n_r + n_d, n_r, n_d)
  on conflict (session_id, view_key) do update
     set max_depth = greatest(app.lens_view.max_depth, excluded.max_depth), active_ms = greatest(app.lens_view.active_ms, excluded.active_ms),
         doc_h = greatest(coalesce(app.lens_view.doc_h, 0), coalesce(excluded.doc_h, 0)), clicks = app.lens_view.clicks + excluded.clicks,
         rage = app.lens_view.rage + excluded.rage, dead = app.lens_view.dead + excluded.dead
  returning id into v_view;
  if n_c + n_r + n_d > 0 and (select clicks from app.lens_view where id = v_view) <= 400 then
    insert into app.lens_click (view_id, path, device, kind, x, y, sel)
    select v_view, left(p ->> 'path', 300), v_dev, x.k, least(greatest(x.x, 0), 1000), greatest(x.y, 0), left(coalesce(x.sel, ''), 80)
      from jsonb_to_recordset(p -> 'clicks') as x (k text, x int, y int, sel text) where x.k in ('c', 'r', 'd');
  end if;
  if p ? 'z' then
    v_z := decode(p ->> 'z', 'base64');
    select count(*) into v_have from app.lens_recording r where r.session_id = v_sid;
    -- a copy is kept only within the caps: 12 a tab, 20 an hour a visitor, and the setting's megabytes an hour for the site
    if length(v_z) > 2 and get_byte(v_z, 0) = 31 and get_byte(v_z, 1) = 139 and (v_have < 12 or exists (select 1 from app.lens_recording r where r.view_id = v_view)) then
      if (select coalesce(sum(length(r.html)), 0) from app.lens_recording r where r.at > now() - interval '1 hour') + length(v_z) > ps.copy_hour_mb::bigint * 1048576 then
        v_z := null;
      elsif not app.rate_limit('lens_z:' || v_visitor, 20, interval '1 hour') then
        v_z := null;
      end if;
    else
      v_z := null;
    end if;
    if v_z is not null then
      insert into app.lens_recording (view_id, session_id, path, device, vw, vh, doc_h, html, track)
      values (v_view, v_sid, left(p ->> 'path', 300), v_dev, (p ->> 'vw')::int, (p ->> 'vh')::int, (p ->> 'dh')::int, v_z, v_track)
      on conflict (view_id) do update set html = excluded.html, doc_h = excluded.doc_h, at = now(),
        track = case when jsonb_array_length(excluded.track) > 0 then excluded.track else app.lens_recording.track end;
    end if;
  elsif jsonb_array_length(v_track) > 0 then
    update app.lens_recording set track = v_track, doc_h = greatest(coalesce(doc_h, 0), coalesce((p ->> 'dh')::int, 0)) where view_id = v_view;
  end if;
  return jsonb_build_object('on', true, 'watch', v_watch);
end $$;

-- ================================================================ staff reads and actions
-- Lens is for Admins (and the owner) and Sales: an active staff member with one of those roles, after the second step
-- (p_aal 'aal2', as app.door). The brand's route checks the same.
create function app.lens_staff_ok(p_by uuid, p_aal text) returns void
language plpgsql stable security definer set search_path = app, pg_temp as $$
begin
  if p_aal is distinct from 'aal2' then raise exception 'Confirm your second step to continue.' using errcode = '42501'; end if;
  if not exists (select 1 from app.staff s where s.id = p_by and s.active and (s.owner or s.role in ('admin', 'marketing'))) then
    raise exception 'You do not have access.' using errcode = '42501';
  end if;
end $$;

create function app.lens_read(p_by uuid, p_aal text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = app, pg_temp as $$
declare
  v_since timestamptz := now() - make_interval(days => least(greatest(coalesce(nullif(p ->> 'days', '')::int, 7), 1), 90));
  v_path text := nullif(p ->> 'path', '');
  v_dev text := nullif(p ->> 'device', '');
  v_kind text := coalesce(nullif(p ->> 'kind', ''), 'all');
  v_limit integer := least(greatest(coalesce(nullif(p ->> 'limit', '')::int, 40), 1), 100);
  v_out jsonb;
  r app.lens_recording;
  w app.lens_watch;
  f app.lens_frame;
begin
  perform app.lens_staff_ok(p_by, p_aal);
  if p_name = 'lens_overview' then
    return jsonb_build_object(
      'days', extract(day from now() - v_since)::int,
      'totals', (select jsonb_build_object('views', count(*), 'sessions', count(distinct session_id), 'rage', coalesce(sum(rage), 0), 'dead', coalesce(sum(dead), 0),
                   'avg_depth', coalesce(round(avg(max_depth)), 0), 'recorded', (select count(*) from app.lens_recording x where x.at >= v_since))
                   from app.lens_view where at >= v_since),
      'pages', coalesce((select jsonb_agg(t) from (
                  select jsonb_build_object('path', path, 'device', device, 'views', count(*), 'rage', sum(rage), 'dead', sum(dead), 'avg_depth', round(avg(max_depth)),
                           'has_copy', exists (select 1 from app.lens_recording x where x.path = v.path and x.device = v.device)) t
                    from app.lens_view v where at >= v_since group by path, device
                   having sum(rage) + sum(dead) > 0 order by sum(rage) + sum(dead) desc, count(*) desc limit 12) q), '[]'::jsonb),
      'channels', coalesce((select jsonb_agg(jsonb_build_object('channel', channel, 'group', grp, 'sessions', n) order by n desc) from (
                  select channel, grp, count(*) n from app.lens_session where started_at >= v_since group by 1, 2 order by 3 desc limit 12) q), '[]'::jsonb),
      'sessions', (select count(*) from app.lens_session where started_at >= v_since));
  elsif p_name = 'lens_pages' then
    return jsonb_build_object('pages', coalesce((select jsonb_agg(t) from (
      select jsonb_build_object('path', path, 'device', device, 'views', count(*), 'clicks', sum(clicks), 'rage', sum(rage), 'dead', sum(dead),
               'has_copy', exists (select 1 from app.lens_recording x where x.path = v.path and x.device = v.device)) t
        from app.lens_view v where at >= v_since group by path, device order by count(*) desc limit 120) q), '[]'::jsonb));
  elsif p_name = 'lens_recordings' then
    return jsonb_build_object('rows', coalesce((select jsonb_agg(t) from (
      select jsonb_build_object('view', v.id, 'session', v.session_id, 'at', v.at, 'path', v.path, 'device', v.device, 'seconds', v.active_ms / 1000,
               'depth', v.max_depth, 'rage', v.rage, 'dead', v.dead, 'channel', s.channel) t
        from app.lens_view v join app.lens_recording rc on rc.view_id = v.id join app.lens_session s on s.id = v.session_id
       where v.at >= v_since and (v_path is null or v.path = v_path) and (v_dev is null or v.device = v_dev)
         and (v_kind = 'all' or (v_kind = 'rage' and v.rage > 0) or (v_kind = 'dead' and v.dead > 0) or (v_kind = 'any' and v.rage + v.dead > 0))
       order by v.at desc limit v_limit) q), '[]'::jsonb));
  elsif p_name = 'lens_recording' then
    select * into r from app.lens_recording where view_id = nullif(p ->> 'view', '')::bigint;
    if r.view_id is null then raise exception 'That recording is no longer kept.' using errcode = 'P0002'; end if;
    return jsonb_build_object('view', r.view_id, 'path', r.path, 'device', r.device, 'vw', r.vw, 'vh', r.vh, 'doc_h', r.doc_h, 'at', r.at, 'track', r.track,
      'clicks', coalesce((select jsonb_agg(jsonb_build_object('k', c.kind, 'x', c.x, 'y', c.y, 'sel', c.sel) order by c.id) from app.lens_click c where c.view_id = r.view_id), '[]'::jsonb),
      'others', coalesce((select jsonb_agg(jsonb_build_object('view', v.id, 'at', v.at, 'path', v.path, 'rage', v.rage, 'dead', v.dead) order by v.at)
                            from app.lens_view v join app.lens_recording x on x.view_id = v.id where v.session_id = r.session_id), '[]'::jsonb));
  elsif p_name = 'lens_snapshot' then
    if nullif(p ->> 'view', '') is not null then
      select * into r from app.lens_recording where view_id = (p ->> 'view')::bigint;
    else
      -- the newest copy of this page for this device, else any device
      select * into r from app.lens_recording where path = v_path order by (device = v_dev) desc nulls last, at desc limit 1;
    end if;
    if r.view_id is null then return jsonb_build_object('found', false); end if;
    return jsonb_build_object('found', true, 'z', encode(r.html, 'base64'), 'vw', r.vw, 'vh', r.vh, 'doc_h', r.doc_h, 'device', r.device, 'at', r.at);
  elsif p_name = 'lens_heatmap' then
    if v_path is null then raise exception 'Choose a page.' using errcode = '22023'; end if;
    v_dev := coalesce(v_dev, 'desktop');
    select jsonb_build_object('path', v_path, 'device', v_dev,
      'views', (select count(*) from app.lens_view v where v.path = v_path and v.device = v_dev and v.at >= v_since),
      'clicks', (select count(*) from app.lens_click c where c.path = v_path and c.device = v_dev and c.at >= v_since),
      'rage', (select count(*) from app.lens_click c where c.path = v_path and c.device = v_dev and c.at >= v_since and c.kind = 'r'),
      'dead', (select count(*) from app.lens_click c where c.path = v_path and c.device = v_dev and c.at >= v_since and c.kind = 'd'),
      'doc_h', (select max(doc_h) from app.lens_view v where v.path = v_path and v.device = v_dev and v.at >= v_since),
      'cells', coalesce((select jsonb_agg(t) from (
                 select jsonb_build_object('x', (c.x / 25) * 25 + 12, 'y', (c.y / 20) * 20 + 10, 'n', count(*), 'r', count(*) filter (where c.kind = 'r'), 'd', count(*) filter (where c.kind = 'd')) t
                   from app.lens_click c where c.path = v_path and c.device = v_dev and c.at >= v_since group by c.x / 25, c.y / 20 order by count(*) desc limit 3000) q), '[]'::jsonb),
      'depth', (select coalesce(jsonb_agg(pct order by b), '[]'::jsonb) from (
                 select g.b, case when tot.n = 0 then 0 else round(100.0 * (select count(*) from app.lens_view v where v.path = v_path and v.device = v_dev and v.at >= v_since and v.max_depth >= g.b) / tot.n) end pct
                   from generate_series(10, 100, 10) g (b),
                        (select count(*) n from app.lens_view v where v.path = v_path and v.device = v_dev and v.at >= v_since) tot) y),
      'targets', coalesce((select jsonb_agg(t) from (
                 select jsonb_build_object('sel', c.sel, 'n', count(*), 'r', count(*) filter (where c.kind = 'r'), 'd', count(*) filter (where c.kind = 'd')) t
                   from app.lens_click c where c.path = v_path and c.device = v_dev and c.at >= v_since and c.sel <> '' group by c.sel order by count(*) desc limit 8) q), '[]'::jsonb))
      into v_out;
    return v_out;
  elsif p_name = 'lens_live' then
    -- tabs seen in the last 2 minutes, newest first; a signed-in person is listed but never watched
    return jsonb_build_object('rows', coalesce((select jsonb_agg(t) from (
      select jsonb_build_object('session', s.id, 'path', s.last_path, 'channel', s.channel, 'signed_in', s.signed_in, 'started_at', s.started_at, 'last_seen', s.last_seen,
               'views', (select count(*) from app.lens_view v where v.session_id = s.id),
               'watching', exists (select 1 from app.lens_watch lw where lw.session_id = s.id and lw.until > now())) t
        from app.lens_session s where s.last_seen > now() - interval '2 minutes' order by s.last_seen desc limit 50) q), '[]'::jsonb),
      'live', (select live_enabled from app.lens_setting));
  elsif p_name = 'lens_frame' then
    select * into w from app.lens_watch where session_id = nullif(p ->> 'session', '')::uuid;
    if w.session_id is null or w.until <= now() then return jsonb_build_object('watching', false); end if;
    select * into f from app.lens_frame where session_id = w.session_id;
    if f.session_id is null then return jsonb_build_object('watching', true, 'waiting', true, 'until', w.until); end if;
    return jsonb_build_object('watching', true, 'until', w.until, 'seq', f.seq, 'at', f.at, 'pos', f.pos,
      'z', case when f.html is not null and f.html_seq > coalesce(nullif(p ->> 'since', '')::bigint, -1) then encode(f.html, 'base64') end,
      'stale', f.at < now() - interval '15 seconds');
  elsif p_name = 'lens_settings' then
    return (select jsonb_build_object('enabled', enabled, 'sample_percent', sample_percent, 'keep_days', keep_days, 'live_enabled', live_enabled,
      'copy_hour_mb', copy_hour_mb, 'copy_total_mb', copy_total_mb, 'updated_at', updated_at) from app.lens_setting);
  end if;
  raise exception 'Unknown read %', p_name using errcode = '22023';
end $$;

create function app.lens_do(p_by uuid, p_aal text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  ps app.lens_setting;
  s app.lens_session;
  v_sid uuid := case when coalesce(p ->> 'session', '') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then (p ->> 'session')::uuid end;
  v_until timestamptz := now() + interval '10 minutes';
  v_new boolean;
begin
  perform app.lens_staff_ok(p_by, p_aal);
  select * into ps from app.lens_setting;
  if p_name = 'lens_watch' then
    if not ps.live_enabled then raise exception 'Watching live visitors is off in the Lens settings.' using errcode = '22023'; end if;
    select * into s from app.lens_session where id = v_sid;
    if s.id is null then raise exception 'This visitor did not accept analytics, so their page cannot be shown.' using errcode = '22023'; end if;
    if s.signed_in then raise exception 'This visitor is signed in, so their page is never shown.' using errcode = '22023'; end if;
    if s.last_seen < now() - interval '2 minutes' then raise exception 'This visitor has left the site.' using errcode = '22023'; end if;
    v_new := not exists (select 1 from app.lens_watch w where w.session_id = v_sid and w.until > now());
    insert into app.lens_watch (session_id, by_staff, until) values (v_sid, p_by, v_until)
      on conflict (session_id) do update set by_staff = p_by, until = v_until, started_at = case when app.lens_watch.until > now() then app.lens_watch.started_at else now() end;
    if v_new then
      delete from app.lens_frame where session_id = v_sid;
      insert into app.audit_log (actor, action, subject, detail) values (p_by::text, 'lens_watch', v_sid::text, jsonb_build_object('until', v_until));
    end if;
    return jsonb_build_object('ok', true, 'until', v_until);
  elsif p_name = 'lens_unwatch' then
    update app.lens_watch set until = now() where session_id = v_sid and until > now();
    if found then insert into app.audit_log (actor, action, subject, detail) values (p_by::text, 'lens_unwatch', v_sid::text, '{}'::jsonb); end if;
    delete from app.lens_frame where session_id = v_sid;
    return jsonb_build_object('ok', true);
  elsif p_name = 'lens_settings_set' then
    if not exists (select 1 from app.staff x where x.id = p_by and x.active and (x.owner or x.role = 'admin')) then raise exception 'This is for administrators.' using errcode = '42501'; end if;
    update app.lens_setting set
      enabled = coalesce((p ->> 'enabled')::boolean, enabled),
      sample_percent = coalesce((p ->> 'sample_percent')::int, sample_percent),
      keep_days = coalesce((p ->> 'keep_days')::int, keep_days),
      live_enabled = coalesce((p ->> 'live_enabled')::boolean, live_enabled),
      copy_hour_mb = coalesce((p ->> 'copy_hour_mb')::int, copy_hour_mb),
      copy_total_mb = coalesce((p ->> 'copy_total_mb')::int, copy_total_mb),
      updated_at = now()
     where id;
    insert into app.audit_log (actor, action, subject, detail) values (p_by::text, 'lens_settings_set', 'lens_setting', p);
    if not (select live_enabled from app.lens_setting) then update app.lens_watch set until = now() where until > now(); delete from app.lens_frame where true; end if;
    return jsonb_build_object('ok', true);
  end if;
  raise exception 'Unknown action %', p_name using errcode = '22023';
end $$;

-- ================================================================ housekeeping (once an hour from the brand's tick)
create function app.lens_housekeeping() returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  v_keep integer := (select keep_days from app.lens_setting);
  v_cap bigint := (select copy_total_mb from app.lens_setting)::bigint * 1048576;
  n_sessions integer; n_watch integer; n_copies integer;
begin
  delete from app.lens_session where last_seen < now() - make_interval(days => v_keep);
  get diagnostics n_sessions = row_count;
  delete from app.lens_view where at < now() - make_interval(days => v_keep);
  delete from app.lens_watch where until < now() - interval '1 hour';
  get diagnostics n_watch = row_count;
  delete from app.lens_frame f where not exists (select 1 from app.lens_watch w where w.session_id = f.session_id and w.until > now());
  -- past the setting's total, the oldest page copies go first (their clicks and views stay until the keep days)
  delete from app.lens_recording where view_id in (
    select x.view_id from (select r.view_id, sum(length(r.html)) over (order by r.at desc, r.view_id desc) as upto from app.lens_recording r) x where x.upto > v_cap);
  get diagnostics n_copies = row_count;
  return jsonb_build_object('sessions', n_sessions, 'watches', n_watch, 'copies', n_copies);
end $$;

do $$
declare r record;
begin
  for r in select p.oid::regprocedure as sig from pg_proc p
            where p.pronamespace = 'app'::regnamespace and p.proname in ('lens_state', 'lens_ingest', 'lens_staff_ok', 'lens_read', 'lens_do', 'lens_housekeeping')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
    execute format('grant execute on function %s to service_role', r.sig);
  end loop;
end $$;

update app.schema_marker set version = 118, applied_at = now();
