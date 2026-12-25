-- 0182: self-healing clears the counts whose window is over, and only those.
select test.suite('heal old limits');
insert into app.rate_limit_hits (key, window_start, window_length, hits) values
  ('t182:over', now() - interval '2 hours', interval '1 hour', 9), ('t182:counts', now() - interval '2 hours', interval '1 day', 9);
select test.eq('the step runs', (app.heal_run_action('purge_expired', '{}'::jsonb, null::app.heal_incident) ? 'rate_limit_hits')::text, 'true');
select test.eq('a limit that still counts stays', (select string_agg(key, ',') from app.rate_limit_hits where key like 't182:%'), 't182:counts');
delete from app.rate_limit_hits where key like 't182:%';
