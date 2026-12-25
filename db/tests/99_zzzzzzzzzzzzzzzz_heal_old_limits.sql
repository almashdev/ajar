-- 0182: self-healing clears the counts whose window is over, and only those.
select test.suite('heal old limits');
insert into app.rate_limit_hits (key, window_start, window_length, hits) values
  ('t182:over', now() - interval '2 hours', interval '1 hour', 9), ('t182:counts', now() - interval '2 hours', interval '1 day', 9);
select test.eq('the step runs', (app.heal_run_action('purge_expired', '{}'::jsonb, null::app.heal_incident) ? 'rate_limit_hits')::text, 'true');
select test.eq('a limit that still counts stays', (select string_agg(key, ',') from app.rate_limit_hits where key like 't182:%'), 't182:counts');
delete from app.rate_limit_hits where key like 't182:%';
-- To dos only an Admin can act on (kit 0.70.4)
select test.suite('admin to dos');
select test.mk_staff('Tdadm', 'admin') as adm, test.mk_staff('Tdsup', 'support') as sup \gset
create function pg_temp.sees(p_staff uuid, p_title text) returns boolean language sql as $$
  select exists (select 1 from jsonb_array_elements(app.door(p_staff, 'aal2', 'staff_read', 'todos')) t where t ->> 'title' = p_title) $$;
insert into app.todo (title, source, priority) values ('T182 crash', 'crash:t182', 1), ('T182 shared', 'other:t182', 1);
select test.ok('an Admin sees both', pg_temp.sees(:'adm', 'T182 crash') and pg_temp.sees(:'adm', 'T182 shared'));
select test.ok('Support sees the shared one only', not pg_temp.sees(:'sup', 'T182 crash') and pg_temp.sees(:'sup', 'T182 shared'));
update app.todo set assignee_staff_id = :'sup' where source = 'crash:t182';
select test.ok('and the crash once it is given to them', pg_temp.sees(:'sup', 'T182 crash'));
delete from app.todo where source in ('crash:t182', 'other:t182');
