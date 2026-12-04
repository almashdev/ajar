-- kit steps (steps.sql.tmpl): one pipeline per subject, the next action, nudges, overrides, the sweep's notices.
select test.suite('kit steps');
create table app.test_place (id uuid primary key, owner_id uuid not null, name text not null, signed boolean not null default false, photos int not null default 0, live boolean not null default false);
grant select on app.test_place to service_role, kit_owner;
create function app.step_subjects(p_flow text) returns setof uuid language sql stable set search_path = pg_catalog, pg_temp as $$ select id from app.test_place where p_flow = 'owner' $$;
create function app.step_facts(p_flow text, p_subject uuid) returns jsonb language sql stable set search_path = pg_catalog, pg_temp as $$
  select jsonb_build_object('owner_id', p.owner_id, 'name', p.name, 'owner_name', 'Olive Owner', 'codes', jsonb_build_object(
    'apply', jsonb_build_object('done', true), 'sign', jsonb_build_object('done', p.signed, 'items', jsonb_build_array(jsonb_build_object('label', 'Management agreement', 'done', p.signed))),
    'photos', jsonb_build_object('done', p.photos >= 5), 'live', jsonb_build_object('done', p.live))) from app.test_place p where p.id = p_subject $$;
insert into app.step_flow (flow, title) values ('owner', 'Owner onboarding');
insert into app.step_def (flow, code, label, sort, actor, owner_action, staff_action, expected, call_script) values
  ('owner', 'apply', 'Application', 1, 'owner', 'Finish your application', 'Help them finish it', '10 minutes', 'Hi {{first_name}}, shall we finish it together?'),
  ('owner', 'sign', 'Agreement signed', 2, 'owner', 'Sign the agreement', 'Remind them to sign', '5 minutes', 'Hi {{first_name}}, the agreement waits for you.'),
  ('owner', 'photos', 'Photos', 3, 'ops', 'Our team takes the photos', 'Book the photos', '3 days', 'Hi {{first_name}}, when can we come by for photos?'),
  ('owner', 'live', 'Listed', 4, 'admin', 'We list your place', 'Publish the listing', '1 day', 'Hi {{first_name}}, your place goes live today.');
insert into app.test_place (id, owner_id, name) values ('00000000-0000-4000-8000-00000000a001', '00000000-0000-4000-8000-00000000b001', 'Maple loft');
set role service_role;
select test.eq('the owner signs next', app.step_track('owner', '00000000-0000-4000-8000-00000000a001') ->> 'stage', 'sign');
select test.eq('its blocker in plain words', app.step_track('owner', '00000000-0000-4000-8000-00000000a001') -> 'stages' -> 1 -> 'blockers' ->> 0, 'Management agreement');
select test.eq('the sweep tells the owner once', (select count(*)::int from jsonb_array_elements(app.step_sweep()) x where x ->> 'kind' = 'your_turn'), 1);
select test.eq('and not again', jsonb_array_length(app.step_sweep()), 0);
select test.eq('a nudge is counted', app.step_nudge('owner', '00000000-0000-4000-8000-00000000a001', gen_random_uuid()) ->> 'nudges', '1');
select test.throws('one nudge a day', $$select app.step_nudge('owner', '00000000-0000-4000-8000-00000000a001', gen_random_uuid())$$, 'Wait before');
reset role;
update app.test_place set signed = true;
set role service_role;
select test.eq('then it is the team''s turn', (select x ->> 'actor' from jsonb_array_elements(app.step_sweep()) x where x ->> 'kind' = 'staff_turn'), 'ops');
select test.throws('a nudge only on the owner''s turn', $$select app.step_nudge('owner', '00000000-0000-4000-8000-00000000a001', gen_random_uuid())$$, 'team''s turn');
select test.throws('an override says why', $$select app.step_override_set('owner', '00000000-0000-4000-8000-00000000a001', 'photos', 'not_needed', '', gen_random_uuid())$$, 'Write why');
select test.eq('an Admin marks photos not needed', app.step_override_set('owner', '00000000-0000-4000-8000-00000000a001', 'photos', 'not_needed', 'The owner sent studio photos', gen_random_uuid()) ->> 'stage', 'live');
reset role;
update app.step_pipeline set since = now() - interval '4 days';
set role service_role;
select test.eq('a stage that waits too long stalls', (select count(*)::int from jsonb_array_elements(app.step_sweep()) x where x ->> 'kind' in ('stalled', 'staff_turn')), 1);
reset role;
update app.test_place set live = true;
set role service_role;
select test.eq('every stage done: listed', (select x ->> 'kind' from jsonb_array_elements(app.step_sweep()) x), 'listed');
select test.eq('the board shows it done', app.step_board('owner') -> 'rows' -> 0 ->> 'stage', null);
reset role;
set role anon;
select test.throws('a browser role cannot read the board', $$select app.step_board('owner')$$, 'permission denied');
reset role;
