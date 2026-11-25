-- 0084 Listing photo renders (reference platform release 48 AN 3150 and release 50 3700; ported from carmacars
-- supabase/migrations/3700_r50_photo_pipeline through the kit's sql/photo-render.sql.tmpl, docs/changes/0084_photo_renders.md).
-- Every listing photo is queued for one studio look made by an image model (the tick, kit photos runPhotoRenders, only
-- when an image model key is set; spend capped by app.photo_render_setting.daily). A render passes a gate (a real image,
-- big enough, the photo's shape) or is tried again, at most 3 times; then it is flagged for Trust and Safety with the
-- reason (Make again resets it). The real photo stays on every page until its render passes: /media/<photo key> then
-- serves the render (app.api_media_access gives serve_key), so no page changes and nothing breaks while renders wait.

-- Photo renders (kit photos/render.ts; reference platform release 48 AN 3150 and release 50 3700). After platform.sql.tmpl.
-- One row a real photo the business wants in its studio look (`source`: the photo table, `source_id`: its row). The
-- real photo stays visible until its render passes the gate: app.photo_render_shown(source, id) gives the key to show.
-- Status: queued (waiting), rendering (claimed, locked 10 minutes), redo (refused by the gate or failed: tried again),
-- done (passed: shown), flagged (3 tries used: staff see the reason, Make again resets it), off (staff took it off).
-- A claim counts as a try; a claim whose lock ran out (the worker died or timed out) is a failed try, so nothing loops
-- for ever, and a refused render keeps its tries. Spend: at most app.photo_render_setting.daily claims a day.

create table app.photo_render_setting (
  id        boolean primary key default true check (id),
  enabled   boolean not null default true,
  daily     integer not null default 200 check (daily between 0 and 10000),
  prompt    text not null default 'The same item, the same colours and details, on a clean light studio background with soft even light, centred, nothing added or removed.' check (length(prompt) between 10 and 2000),
  updated_at timestamptz not null default now()
);
insert into app.photo_render_setting default values;

create table app.photo_render (
  id           uuid primary key default gen_random_uuid(),
  source       text not null check (source ~ '^[a-z][a-z_]{1,40}$'),
  source_id    uuid not null,
  source_key   text not null check (length(source_key) between 1 and 400),
  content_type text not null check (content_type in ('image/jpeg', 'image/png', 'image/webp')),
  sensitive    boolean not null default false,
  status       text not null default 'queued' check (status in ('queued', 'rendering', 'redo', 'done', 'flagged', 'off')),
  tries        integer not null default 0 check (tries between 0 and 3),
  locked_until timestamptz,
  render_key   text check (render_key is null or length(render_key) between 1 and 400),
  render_type  text check (render_type is null or render_type in ('image/jpeg', 'image/png', 'image/webp')),
  render_bytes integer check (render_bytes is null or render_bytes > 0),
  provider     text check (provider is null or length(provider) <= 40),
  reason       text check (reason is null or length(reason) <= 200),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  rendered_at  timestamptz,
  unique (source, source_id),
  check (status <> 'done' or render_key is not null)
);
create table app.photo_render_spend (day date primary key, n integer not null default 0 check (n >= 0));
alter table app.photo_render_spend enable row level security;
revoke all on app.photo_render_spend from public, anon, authenticated;
grant select on app.photo_render_spend to service_role;
create index photo_render_due_idx on app.photo_render (status, updated_at) where status in ('queued', 'redo', 'rendering');
alter table app.photo_render enable row level security;
alter table app.photo_render_setting enable row level security;
revoke all on app.photo_render, app.photo_render_setting from public, anon, authenticated;
grant select on app.photo_render, app.photo_render_setting to service_role;

-- A photo to render (upload, import): queued once; the same photo with new bytes starts again.
create function app.photo_render_queue(p_source text, p_id uuid, p_key text, p_type text, p_sensitive boolean default false) returns uuid
language plpgsql security definer set search_path = app, pg_temp as $$
declare v uuid;
begin
  insert into app.photo_render (source, source_id, source_key, content_type, sensitive) values (p_source, p_id, p_key, p_type, coalesce(p_sensitive, false))
  on conflict (source, source_id) do update set source_key = excluded.source_key, content_type = excluded.content_type, sensitive = excluded.sensitive,
    status = case when app.photo_render.source_key = excluded.source_key then app.photo_render.status else 'queued' end,
    tries = case when app.photo_render.source_key = excluded.source_key then app.photo_render.tries else 0 end,
    render_key = case when app.photo_render.source_key = excluded.source_key then app.photo_render.render_key else null end,
    updated_at = now()
  returning id into v;
  return v;
end $$;

-- The worker's claim: stale claims become failed tries (flagged at 3), then up to p_limit due photos, within the day's spend.
create function app.photo_render_claim(p_limit integer default 4) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare s app.photo_render_setting; v_left integer; v_out jsonb;
begin
  update app.photo_render set status = case when tries >= 3 then 'flagged' else 'redo' end, reason = 'timeout', locked_until = null, updated_at = now()
   where status = 'rendering' and locked_until < now();
  select * into s from app.photo_render_setting;
  if not s.enabled then return '[]'::jsonb; end if;
  v_left := s.daily - coalesce((select n from app.photo_render_spend where day = current_date), 0);
  if v_left <= 0 then return '[]'::jsonb; end if;
  with due as (
    select id from app.photo_render where status in ('queued', 'redo') and not sensitive and tries < 3
     order by (status = 'queued') desc, updated_at limit least(greatest(coalesce(p_limit, 4), 1), 50, v_left) for update skip locked
  ), c as (
    update app.photo_render r set status = 'rendering', tries = r.tries + 1, locked_until = now() + interval '10 minutes', updated_at = now() from due where r.id = due.id
    returning r.id, r.source_key, r.content_type, r.tries, r.sensitive
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'source_key', c.source_key, 'content_type', c.content_type, 'tries', c.tries, 'sensitive', c.sensitive, 'prompt', s.prompt)), '[]'::jsonb) into v_out from c;
  if jsonb_array_length(v_out) > 0 then
    insert into app.photo_render_spend (day, n) values (current_date, jsonb_array_length(v_out)) on conflict (day) do update set n = app.photo_render_spend.n + excluded.n;
  end if;
  return v_out;
end $$;

-- The worker's answer: p {ok, key, content_type, bytes, provider} or {ok: false, refused?, reason, provider}
create function app.photo_render_result(p_id uuid, p jsonb) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if coalesce((p ->> 'ok')::boolean, false) then
    update app.photo_render set status = 'done', render_key = p ->> 'key', render_type = p ->> 'content_type', render_bytes = nullif(p ->> 'bytes', '')::int,
      provider = left(p ->> 'provider', 40), reason = null, locked_until = null, rendered_at = now(), updated_at = now()
     where id = p_id and status = 'rendering';
  else
    update app.photo_render set status = case when tries >= 3 then 'flagged' else 'redo' end, provider = left(p ->> 'provider', 40),
      reason = left(coalesce(p ->> 'reason', 'error'), 200), locked_until = null, updated_at = now()
     where id = p_id and status = 'rendering';
  end if;
end $$;

-- Staff: make again (tries reset), take off (the real photo only) or put back.
create function app.photo_render_set(p_id uuid, p_action text) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if p_action not in ('again', 'off', 'on') then raise exception 'again, off or on' using errcode = '22023'; end if;
  update app.photo_render set
    status = case p_action when 'off' then 'off' when 'on' then case when render_key is not null then 'done' else 'queued' end else 'queued' end,
    tries = case when p_action = 'again' then 0 else tries end, reason = case when p_action = 'again' then null else reason end,
    render_key = case when p_action = 'again' then null else render_key end, updated_at = now()
   where id = p_id;
end $$;

-- What a gallery shows for a photo: the passed render, else the real photo (never hidden).
create function app.photo_render_shown(p_source text, p_id uuid, p_real text) returns text
language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce((select render_key from app.photo_render where source = p_source and source_id = p_id and status = 'done'), p_real)
$$;

-- Staff: the flagged photos and their reasons, and the counts.
create function app.photo_render_report() returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object(
    'counts', (select coalesce(jsonb_object_agg(status, n), '{}'::jsonb) from (select status, count(*) n from app.photo_render group by status) q),
    'flagged', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'source', source, 'source_id', source_id, 'reason', reason, 'tries', tries, 'updated_at', updated_at) order by updated_at desc), '[]'::jsonb)
                  from (select * from app.photo_render where status = 'flagged' order by updated_at desc limit 100) f))
$$;

do $$ declare f text; begin
  foreach f in array array['app.photo_render_queue(text, uuid, text, text, boolean)', 'app.photo_render_claim(integer)', 'app.photo_render_result(uuid, jsonb)',
                           'app.photo_render_set(uuid, text)', 'app.photo_render_shown(text, uuid, text)', 'app.photo_render_report()'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- ------------------------------------------------------------------ listing photos: queued on upload, gone with the photo
create function app.listing_photo_render_queue() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if tg_op = 'DELETE' then delete from app.photo_render where source = 'listing_photo' and source_id = old.id; return old; end if;
  if new.status = 'ready' then perform app.photo_render_queue('listing_photo', new.id, new.storage_key, new.content_type, false); end if;
  return new;
end $$;
revoke all on function app.listing_photo_render_queue() from public, anon, authenticated;
create trigger listing_photo_render after insert or update of storage_key, status or delete on app.listing_photo for each row execute function app.listing_photo_render_queue();
select app.photo_render_queue('listing_photo', ph.id, ph.storage_key, ph.content_type, false) from app.listing_photo ph where ph.status = 'ready';

-- ------------------------------------------------------------------ the media route serves the passed render
alter function app.api_media_access(jsonb) rename to media_access_pre84;
revoke all on function app.media_access_pre84(jsonb) from public, anon, authenticated, service_role;
create function app.api_media_access(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select q.r || coalesce((select jsonb_build_object('render', x.status, 'serve_key', case when x.status = 'done' then x.render_key end, 'serve_type', case when x.status = 'done' then x.render_type end)
                            from app.listing_photo ph join app.photo_render x on x.source = 'listing_photo' and x.source_id = ph.id
                           where ph.storage_key = p ->> 'key' and coalesce((q.r ->> 'ok')::boolean, false)), '{}'::jsonb)
    from (select app.media_access_pre84(p) as r) q
$$;
revoke all on function app.api_media_access(jsonb) from public, anon, authenticated;
grant execute on function app.api_media_access(jsonb) to service_role;

update app.schema_marker set version = 84, applied_at = now();
