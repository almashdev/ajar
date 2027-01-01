-- kit crawl-watch (crawl-watch.sql.tmpl): the agent's minutes are stored, bad input is skipped, problems open incidents with the
-- right fix, and Admin > Self-healing shows the crawlers.
select test.suite('crawl watch');
insert into app.staff (id, email, name, role, owner, active) values ('00000000-0000-4000-8000-0000000006a1', 'crawl-admin@example.test', 'Cara Admin', 'admin', false, true);
select to_char(date_trunc('minute', now()) - interval '1 minute', 'YYYY-MM-DD"T"HH24:MI:00"Z"') as m1 \gset
select to_char(date_trunc('minute', now()) - interval '2 minutes', 'YYYY-MM-DD"T"HH24:MI:00"Z"') as m2 \gset
select to_char(date_trunc('minute', now()) - interval '3 minutes', 'YYYY-MM-DD"T"HH24:MI:00"Z"') as m3 \gset
select test.eq('a clean minute is stored with no problem', app.heal_agent_crawl(format('[{"m":"%s","e":"google","hits":40,"e5xx":0,"down":0,"app":0,"slow":0,"ms_sum":2000,"ms_max":120,"paths":[]}]', :'m1')::jsonb), '{"stored": 1, "problems": []}'::jsonb);
select test.eq('a bad minute, a bad engine and a bad count are skipped, never the batch',
  app.heal_agent_crawl(format('[{"m":"2026-13-45T25:00:00Z","e":"google","hits":1},{"m":"%s","e":"yahoo","hits":1},{"m":"%s","e":"bing","hits":"x"},{"m":"%s","e":"bing","hits":3,"e5xx":0,"ms_sum":30,"ms_max":20}]', :'m1', :'m1', :'m1')::jsonb) -> 'stored', '1'::jsonb);
select test.eq('a minute read again with fewer answers keeps the larger count', (app.heal_agent_crawl(format('[{"m":"%s","e":"google","hits":10,"ms_sum":10,"ms_max":5}]', :'m1')::jsonb) -> 'stored'), '1'::jsonb);
select test.eq('the count stayed', (select hits from app.crawler_minute where engine = 'google' and minute = :'m1'::timestamptz), 40);
-- 3 answers 502 in a minute: crawler_down with its pages
select test.eq('3 answers while the app did not answer raise crawler_down',
  (select p ->> 'key' from jsonb_array_elements(app.heal_agent_crawl(format('[{"m":"%s","e":"google","hits":9,"e5xx":3,"down":3,"app":0,"slow":0,"ms_sum":900,"ms_max":300,"paths":[["/rentals/x",502,3]]}]', :'m2')::jsonb) -> 'problems') p), 'crawler_down');
select test.ok('the pages are named', (app.heal_agent_crawl('[]'::jsonb) -> 'problems' -> 0 ->> 'detail') like '%/rentals/x (502)%');
update app.heal_server_state set reported_at = now(), problems = '[]';
update app.heal_server_state set problems = (select jsonb_agg(p) from jsonb_array_elements(app.heal_agent_crawl('[]'::jsonb) -> 'problems') p);
select test.eq('the engine opens the incident and queues the restart', (select (app.job_heal() ->> 'opened')::int from (select 1) _), 1);
select test.eq('the restart is queued for the agent', (select count(*)::int from app.heal_request where action = 'restart_web' and status = 'pending'), 1);
select test.eq('a crawler problem is never money', (select money::text from app.heal_incident where key = 'crawler_down'), 'false');
-- a page's own 5xx has no safe fix: escalated, not fixed
select test.eq('an app error is reported', (select p ->> 'key' from jsonb_array_elements(app.heal_agent_crawl(format('[{"m":"%s","e":"bing","hits":2,"e5xx":1,"down":0,"app":1,"ms_sum":50,"ms_max":40,"paths":[["/p",500,1]]}]', :'m2')::jsonb) -> 'problems') p where p ->> 'key' = 'crawler_app_error'), 'crawler_app_error');
select test.eq('slow answers are reported', (select count(*)::int from jsonb_array_elements(app.heal_agent_crawl(format('[{"m":"%s","e":"google","hits":12,"slow":6,"ms_sum":40000,"ms_max":9000}]', :'m3')::jsonb) -> 'problems') p where p ->> 'key' = 'crawler_slow'), 1);
-- Admin > Self-healing
select test.ok('the status carries the crawlers', (app.door('00000000-0000-4000-8000-0000000006a1', 'aal2', 'admin_read', 'self_healing', '{}') -> 'crawlers' -> 'day') is not null);
select test.ok('with the failing pages', (app.door('00000000-0000-4000-8000-0000000006a1', 'aal2', 'admin_read', 'self_healing', '{}') -> 'crawlers' -> 'failing') @> '[{"path": "/rentals/x", "status": 502}]'::jsonb);
select test.eq('and the old keys are still there', (app.door('00000000-0000-4000-8000-0000000006a1', 'aal2', 'admin_read', 'self_healing', '{}') ? 'playbooks') and (app.door('00000000-0000-4000-8000-0000000006a1', 'aal2', 'admin_read', 'self_healing', '{}') ? 'note'), true);
set role service_role;
select test.throws('the server role cannot store minutes', $$select app.heal_agent_crawl('[]'::jsonb)$$, 'permission denied');
select test.throws('nor read the crawlers', $$select app.heal_crawlers()$$, 'permission denied');
reset role;
-- a week of Google that fell under a fifth of an earlier one: told while it lasts, and not for a small site or a normal dip
insert into app.crawler_minute (minute, engine, hits) values (date_trunc('minute', now()) - interval '16 days', 'google', 690);
create function pg_temp.gone() returns text language sql as $$ select string_agg(p ->> 'detail', '') from jsonb_array_elements(app.heal_agent_crawl('[]'::jsonb) -> 'problems') p where p ->> 'key' = 'crawler_gone' $$;
select test.ok('a small site is left alone', pg_temp.gone() is null);
update app.crawler_minute set hits = 9000 where hits = 690;
select test.ok('a site Google stopped reading is told, with both numbers', pg_temp.gone() like '% pages in the last 7 days, and 9000 in the best%');
insert into app.crawler_minute (minute, engine, hits) values (date_trunc('minute', now()) - interval '2 days', 'google', 1800);
select test.ok('a normal dip is not', pg_temp.gone() is null);
delete from app.crawler_minute where hits in (1800, 9000);
select test.eq('the table has row level security and no browser grant', (select relrowsecurity and not has_table_privilege('anon', 'app.crawler_minute', 'select') and not has_table_privilege('authenticated', 'app.crawler_minute', 'select') from pg_class where oid = 'app.crawler_minute'::regclass), true);
