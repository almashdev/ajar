-- 0096 Crawler watch (kit 0.4.11 sql/crawl-watch.sql.tmpl as it is). docs/changes/0096_crawl_watch.md.
-- ported from carmacars 6020_req785_crawler_errors (REQ-785, REQ-074 in the Almash list)
-- Changed for Ajar: the counting is the Almash heal agent's (infra/lib/crawl.sh reads Caddy's log and calls app.heal_agent_crawl as the
-- role heal_agent); the Admin reads the crawlers inside app.heal_status.

-- Put at the top of any migration that changes a function in place. Migrations are history (spec section 4): an applied
-- migration is never edited, so a change to a function is a new migration that wraps or patches it. patch_fn stops the
-- migration when the old text is not found, so a change another migration made to the same function is noticed instead
-- of overwritten.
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

-- A new function that must be callable by the same roles as the one it replaces.
create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;


-- Crawler watch (kit 0.4.11; ported from the reference platform 6020_req785_crawler_errors, REQ-785): Googlebot and Bingbot never meet a
-- server error without the site knowing the same minute. Search Console's BigQuery export holds only clicks and impressions
-- and its Crawl stats report has no API, so what a crawler met comes from the server's own edge: the heal agent
-- (infra/lib/crawl.sh, run by `almash heal` every minute) reads Caddy's access log, keeps the lines of crawlers whose address
-- passes reverse and forward DNS, counts them per minute and hands the minutes to app.heal_agent_crawl. That function keeps
-- them 35 days and returns the problems of the last 10 minutes, which the agent adds to its report, so the self-healing
-- engine opens the incidents, runs the fixes and escalates what no fix clears.
--   crawler_down       (3 or more answers 502, 503 or 504, the app not answering): fix "Restart the website"
--   crawler_slow       (5 or more answers of 5 s or more, or an average over 3 s on 20 pages): fix "End idle database connections"
--   crawler_app_error  (1 or more other 5xx): no safe fix; escalated once with the pages
-- Apply it after self-heal.sql.tmpl, in a migration that starts with patch-fn.sql.tmpl. Placeholders: none.
-- Answers Cloudflare served from its cache, and errors Cloudflare made itself (520 to 524), never reach Caddy and are not counted.

create table app.crawler_minute (
  minute    timestamptz not null,
  engine    text not null check (engine in ('google', 'bing')),
  hits      integer not null default 0 check (hits >= 0),
  e5xx      integer not null default 0 check (e5xx >= 0),
  down      integer not null default 0 check (down >= 0),
  app       integer not null default 0 check (app >= 0),
  slow      integer not null default 0 check (slow >= 0),
  ms_sum    bigint not null default 0 check (ms_sum >= 0),
  ms_max    integer not null default 0 check (ms_max >= 0),
  paths     jsonb not null default '[]'::jsonb check (jsonb_typeof(paths) = 'array'),
  primary key (minute, engine)
);
alter table app.crawler_minute enable row level security;
revoke all on app.crawler_minute from public, anon, authenticated;
grant select on app.crawler_minute to service_role;
comment on table app.crawler_minute is 'REQ-785: what the website answered verified Google and Bing crawlers, per minute (down = 502, 503 or 504, app = any other 5xx, slow = 5 s or more). Written by app.heal_agent_crawl.';

create function app.heal_agent_crawl(p jsonb, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  t record;
  v_problems jsonb;
  v_paths jsonb;
  n int := 0;
  v_m timestamptz;
  v_int constant text := '^[0-9]{1,9}$';
begin
  if jsonb_typeof(p) = 'array' then
    for t in select x from jsonb_array_elements(p) x limit 60 loop
      continue when coalesce(t.x ->> 'm', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:00(\.000)?Z$' or coalesce(t.x ->> 'e', '') not in ('google', 'bing');
      begin
        v_m := (t.x ->> 'm')::timestamptz;
      exception when others then continue;   -- a minute like 25:00 is skipped, never the whole batch
      end;
      continue when v_m < p_now - interval '3 hours' or v_m > p_now + interval '5 minutes';
      continue when not (coalesce(t.x ->> 'hits', '') ~ v_int and coalesce(t.x ->> 'e5xx', '0') ~ v_int and coalesce(t.x ->> 'down', '0') ~ v_int
        and coalesce(t.x ->> 'app', '0') ~ v_int and coalesce(t.x ->> 'slow', '0') ~ v_int
        and coalesce(t.x ->> 'ms_sum', '0') ~ '^[0-9]{1,15}$' and coalesce(t.x ->> 'ms_max', '0') ~ v_int);
      -- the paths: [path, status, count], at most 10, a path at most 200 characters
      select coalesce(jsonb_agg(jsonb_build_array(left(q ->> 0, 200), (q ->> 1)::int, (q ->> 2)::int)), '[]'::jsonb) into v_paths
        from (select q from jsonb_array_elements(case when jsonb_typeof(t.x -> 'paths') = 'array' then t.x -> 'paths' else '[]'::jsonb end) q
               where jsonb_typeof(q) = 'array' and q ->> 0 like '/%' and coalesce(q ->> 1, '') ~ '^[0-9]{1,3}$' and coalesce(q ->> 2, '') ~ v_int limit 10) z;
      -- the agent reads the last 3 minutes every minute: a minute read again replaces itself, never with fewer answers
      insert into app.crawler_minute as c (minute, engine, hits, e5xx, down, app, slow, ms_sum, ms_max, paths)
      values (v_m, t.x ->> 'e', (t.x ->> 'hits')::int, coalesce((t.x ->> 'e5xx')::int, 0), coalesce((t.x ->> 'down')::int, 0), coalesce((t.x ->> 'app')::int, 0),
              coalesce((t.x ->> 'slow')::int, 0), coalesce((t.x ->> 'ms_sum')::bigint, 0), coalesce((t.x ->> 'ms_max')::int, 0), v_paths)
      on conflict (minute, engine) do update set hits = excluded.hits, e5xx = excluded.e5xx, down = excluded.down, app = excluded.app,
        slow = excluded.slow, ms_sum = excluded.ms_sum, ms_max = excluded.ms_max, paths = excluded.paths
        where excluded.hits >= c.hits;
      n := n + 1;
    end loop;
  end if;
  delete from app.crawler_minute where minute < p_now - interval '35 days';

  -- the problems of the last 10 minutes, one per cause (the engine's fingerprint is server:<key>)
  select jsonb_agg(pr) into v_problems from (
    with w as (
      select coalesce(sum(hits), 0) hits, coalesce(sum(down), 0) down, coalesce(sum(app), 0) app, coalesce(sum(slow), 0) slow,
             coalesce(sum(ms_sum), 0) ms_sum, string_agg(distinct engine, ' and ') filter (where e5xx > 0 or slow > 0) engines
        from app.crawler_minute where minute >= date_trunc('minute', p_now) - interval '10 minutes'),
    pth as (
      select coalesce(jsonb_agg(jsonb_build_object('path', path, 'status', status, 'count', cnt) order by cnt desc), '[]'::jsonb) top,
             string_agg(path || ' (' || status::text || ')', ', ' order by cnt desc) words
        from (select q ->> 0 path, (q ->> 1)::int status, sum((q ->> 2)::int) cnt
                from app.crawler_minute c, jsonb_array_elements(c.paths) q
               where c.minute >= date_trunc('minute', p_now) - interval '10 minutes'
               group by 1, 2 order by 3 desc limit 5) z)
    select jsonb_build_object('key', 'crawler_down', 'title', 'Google or Bing reached the website while it did not answer (502 to 504)',
             'detail', format('%s answers in 10 minutes (%s). Pages: %s', w.down, w.engines, left(coalesce(pth.words, '-'), 300)), 'state', 'down', 'paths', pth.top) pr
      from w, pth where w.down >= 3
    union all
    select jsonb_build_object('key', 'crawler_app_error', 'title', 'Pages failed for Google or Bing with a server error',
             'detail', format('%s answers in 10 minutes (%s). Pages: %s', w.app, w.engines, left(coalesce(pth.words, '-'), 300)), 'state', 'app_error', 'paths', pth.top)
      from w, pth where w.app >= 1
    union all
    select jsonb_build_object('key', 'crawler_slow', 'title', 'Google or Bing waited too long for pages',
             'detail', format('%s answers of 5 s or more in 10 minutes, %s ms on average (%s). Pages: %s', w.slow,
                              round(w.ms_sum::numeric / greatest(w.hits, 1)), coalesce(w.engines, 'both'), left(coalesce(pth.words, '-'), 300)),
             'state', 'slow', 'paths', pth.top)
      from w, pth where w.slow >= 5 or (w.hits >= 20 and w.ms_sum > 3000 * w.hits)
  ) z;
  return jsonb_build_object('stored', n, 'problems', coalesce(v_problems, '[]'::jsonb));
end $$;

-- the fix library (verify_minutes 12: a problem stays in the 10-minute window for 10 minutes after the last failure)
insert into app.heal_playbook (key, title, source, match_key, match_pattern, match_state, action, params, priority, max_attempts, cooldown_minutes, verify_minutes, builtin, learned_from) values
  ('server.crawler-slow', 'End idle database connections when crawlers wait too long', 'server', '^crawler_slow$', null, null, 'reset_db_connections', '{}', 10, 2, 15, 12, true,
   'Reference platform REQ-561 and REQ-785: slow pages came from a full database pool'),
  ('server.crawler-down', 'Restart the website when crawlers find it not answering', 'server', '^crawler_down$', null, null, 'restart_web', '{}', 10, 1, 60, 12, true,
   'Reference platform REQ-785: a website that stops answering is restarted (as web_unhealthy)');

-- Admin > Self-healing shows the crawlers: 24 hours by engine, 14 days of Googlebot, the failing pages
create function app.heal_crawlers() returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object(
    'last_minute', (select max(minute) from app.crawler_minute),
    'day', coalesce((select jsonb_agg(jsonb_build_object('engine', engine, 'hits', hits, 'e5xx', e5xx, 'down', down, 'app', app, 'slow', slow, 'avg_ms', avg_ms) order by engine)
                      from (select engine, sum(hits) hits, sum(e5xx) e5xx, sum(down) down, sum(app) app, sum(slow) slow,
                                   round(sum(ms_sum)::numeric / greatest(sum(hits), 1)) avg_ms
                              from app.crawler_minute where minute > now() - interval '24 hours' group by engine) d), '[]'::jsonb),
    'days', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'hits', hits, 'e5xx', e5xx, 'slow', slow, 'avg_ms', avg_ms) order by day desc)
                       from (select (minute at time zone 'America/Toronto')::date as day, sum(hits) hits, sum(e5xx) e5xx, sum(slow) slow,
                                    round(sum(ms_sum)::numeric / greatest(sum(hits), 1)) avg_ms
                               from app.crawler_minute where engine = 'google' and minute > now() - interval '14 days' group by 1) d), '[]'::jsonb),
    'failing', coalesce((select jsonb_agg(jsonb_build_object('path', path, 'status', status, 'count', cnt, 'last', last) order by cnt desc)
                          from (select q ->> 0 path, (q ->> 1)::int status, sum((q ->> 2)::int) cnt, max(c.minute) last
                                  from app.crawler_minute c, jsonb_array_elements(c.paths) q
                                 where c.minute > now() - interval '24 hours' group by 1, 2 order by 3 desc limit 20) f), '[]'::jsonb));
$$;
select pg_temp.patch_fn('app.heal_status(uuid, jsonb)'::regprocedure, '''note'', ''The site fixes what', '''crawlers'', app.heal_crawlers(), ''note'', ''The site fixes what');

do $$
begin
  revoke all on function app.heal_agent_crawl(jsonb, timestamptz) from public, anon, authenticated;
  revoke all on function app.heal_crawlers() from public, anon, authenticated;
  grant execute on function app.heal_agent_crawl(jsonb, timestamptz) to service_role;
  grant execute on function app.heal_crawlers() to service_role;
  if exists (select 1 from pg_roles where rolname = 'heal_agent') then
    grant execute on function app.heal_agent_crawl(jsonb, timestamptz) to heal_agent;
  end if;
end $$;

-- grants: the server role reaches nothing new directly (only through app.api and app.door); the heal agent calls the one function
do $$
begin
  revoke all on app.crawler_minute from service_role;
  revoke all on function app.heal_agent_crawl(jsonb, timestamptz), app.heal_crawlers() from public, anon, authenticated, service_role;
end $$;

update app.schema_marker set version = 96, applied_at = now();
