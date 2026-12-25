-- 0147: the Live map (REQ-112). The kit tests every case (src/sql/tests/38_live_map.sql); these are the ones that touch this site.
select test.suite('live map');
select test.mk_staff('Lm Adm', 'admin') as adm \gset
select test.mk_staff('Lm Sup', 'support') as sup \gset
select test.mk_staff('Lm Mkt', 'marketing') as mkt \gset
select test.mk_staff('Lm Fin', 'finance') as fin \gset
delete from app.visit_live;
create function pg_temp.map(p_who text) returns jsonb language sql as $$ select app.live_map(jsonb_build_object('by', p_who, 'aal', 'aal2')) $$;
create function pg_temp.seen(p_n text, p_event text, p_path text, p_more jsonb default '{}'::jsonb) returns boolean language sql as $$
  select app.visit_seen(jsonb_build_object('session', 'lm-session-' || p_n, 'visitor', 'lm-visitor-' || p_n, 'event', p_event, 'path', p_path) || p_more) $$;
create function pg_temp.pin(p_id text) returns jsonb language sql as $$ select x from jsonb_array_elements(app.live_map_data() -> 'pins') x where x ->> 'id' = p_id $$;

select test.eq('Admin, Support and Marketing read it', pg_temp.map(:'adm') ? 'pins' and pg_temp.map(:'sup') ? 'pins' and pg_temp.map(:'mkt') ? 'pins', true);
select test.throws('Finance does not', format('select pg_temp.map(%L)', :'fin'), 'access');
select test.throws('not before the second step', format($$select app.live_map(jsonb_build_object('by', %L::text, 'aal', 'aal1'))$$, :'adm'), 'second step');
insert into app.staff_permission (staff_id, area, level) values (:'sup', 'users', 'none');
select test.throws('nor a person whose visitor desk an Admin closed', format('select pg_temp.map(%L)', :'sup'), 'access');
delete from app.staff_permission where staff_id = :'sup';
select test.eq('no browser role calls any of it', (select bool_or(has_function_privilege(x, f, 'execute')) from unnest(array['anon', 'authenticated']) x,
  unnest(array['app.visit_seen(jsonb)', 'app.live_map(jsonb)', 'app.live_map_data()', 'app.live_map_now()', 'app.visit_live_purge()', 'app.live_map_pins(timestamptz)']) f), false);
select test.eq('the site calls it', (select bool_and(has_function_privilege('service_role', f, 'execute')) from unnest(array['app.visit_seen(jsonb)', 'app.live_map(jsonb)', 'app.live_map_data()', 'app.live_map_now()', 'app.visit_live_purge()']) f), true);

-- a lead stands on its visit and says what was asked for; no name leaves the database
select pg_temp.seen('one', 'page', '/rent?q=tent', '{"lat": "43.70011", "lng": "-79.41637", "city": "Toronto", "region": "ON", "country": "CA", "device": "phone"}');
insert into app.lead (id, form, name, email, visitor) values ('00000000-0000-4000-8000-000000141001', 'contact', 'Ann Person', 'ann.person@example.test', 'lm-visitor-one');
select test.eq('a lead takes the place of its visit', (select concat_ws(' ', p ->> 'title', p ->> 'city', p ->> 'lat', p ->> 'live', p ->> 'href') from pg_temp.pin('lead:00000000-0000-4000-8000-000000141001') p), 'Contact form Toronto 43.70 true /staff/leads/00000000-0000-4000-8000-000000141001');
select test.eq('and no name, email or visitor key is in the answer', app.live_map_data()::text ~* 'ann person|example\.test|lm-visitor|lm-session', false);
select test.eq('every rent request of the week that is not off is a pin', (select count(*) from app.live_map_pins(now() - interval '6 days') where href like '/staff/requests/%'),
  (select count(*) from app.rent_request where created_at >= now() - interval '6 days' and status not in ('declined', 'cancelled', 'expired')));
-- 0199: the small read, a few seconds behind
create function pg_temp.now(p_who text) returns jsonb language sql as $$ select app.live_map(jsonb_build_object('by', p_who, 'aal', 'aal2', 'part', 'now')) $$;
select pg_temp.now(:'mkt') ->> 'mark' as mark \gset
select pg_temp.seen('two', 'page', '/rent/tools', '{"lat": "43.60", "lng": "-79.60", "city": "Mississauga", "region": "ON", "country": "CA", "device": "computer"}');
select test.eq('who is here now, with the pin the whole map gives them', (select string_agg(x ->> 'path', ' ' order by x ->> 'path') from jsonb_array_elements(pg_temp.now(:'mkt') -> 'now') x where x ->> 'id' = 'lead:00000000-0000-4000-8000-000000141001' or (x ->> 'id' like 'visit:%' and x ->> 'city' = 'Mississauga')), '/rent /rent/tools');
select test.eq('a visit alone does not ask for the whole map', pg_temp.now(:'mkt') ->> 'mark', :'mark');
insert into app.lead (id, form, name, email, visitor) values ('00000000-0000-4000-8000-000000141002', 'contact', 'Bo Person', 'bo.person@example.test', 'lm-visitor-two');
select test.eq('a new lead does', pg_temp.now(:'mkt') ->> 'mark' = :'mark', false);
delete from app.lead where id = '00000000-0000-4000-8000-000000141002';
select test.eq('no name, email or visitor key in it', app.live_map_now()::text ~* 'person|example\.test|lm-visitor|lm-session', false);
select test.throws('Finance does not read it', format('select pg_temp.now(%L)', :'fin'), 'access');
select pg_temp.seen('two', 'end', '/rent/tools');
select test.eq('gone at once when the page closes', (select count(*) from jsonb_array_elements(app.live_map_now() -> 'now') x where x ->> 'city' = 'Mississauga'), 0::bigint);
select pg_temp.seen('one', 'end', '/rent');
select test.eq('gone when the page closes', pg_temp.pin('lead:00000000-0000-4000-8000-000000141001') ->> 'live', 'false');
update app.visit_live set last_seen = now() - interval '9 days', first_seen = now() - interval '9 days' where visitor = 'lm-visitor-one';
select test.eq('deleted after 8 days', app.visit_live_purge(), 1);
delete from app.lead where id = '00000000-0000-4000-8000-000000141001';
