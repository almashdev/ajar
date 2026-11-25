-- kit guide-me (guide-me.sql.tmpl): preference, runs, the Admin report.
select test.suite('kit guide me');
insert into app.staff (id, email, name, role) values ('00000000-0000-4000-8000-0000000000d1', 'gm-admin@example.test', 'Gia Admin', 'admin'), ('00000000-0000-4000-8000-0000000000d2', 'gm-sam@example.test', 'Sam Sales', 'sales')
  on conflict do nothing;
set role service_role;
select test.eq('off by default', app.guide_me_state('staff', '00000000-0000-4000-8000-0000000000d2') ->> 'on', 'false');
select app.guide_me_do('staff', '00000000-0000-4000-8000-0000000000d2', '{"op": "pref", "on": true}');
select test.eq('kept on', app.guide_me_state('staff', '00000000-0000-4000-8000-0000000000d2') ->> 'on', 'true');
create temp table gm_run as select (app.guide_me_do('staff', '00000000-0000-4000-8000-0000000000d2', '{"op": "start", "flow": "answer-lead", "portal": "staff", "total": 3, "step": "open"}') ->> 'id')::uuid id;
select test.eq('the run resumes', app.guide_me_state('staff', '00000000-0000-4000-8000-0000000000d2') -> 'run' ->> 'flow', 'answer-lead');
select app.guide_me_do('staff', '00000000-0000-4000-8000-0000000000d2', jsonb_build_object('op', 'step', 'run', (select id from gm_run), 'index', 1, 'step', 'reply'));
select test.eq('another person cannot move it', app.guide_me_do('customer', '00000000-0000-4000-8000-0000000000d2', jsonb_build_object('op', 'end', 'run', (select id from gm_run), 'status', 'completed')) ->> 'reason', 'no_run');
select app.guide_me_do('staff', '00000000-0000-4000-8000-0000000000d2', jsonb_build_object('op', 'end', 'run', (select id from gm_run), 'status', 'exited', 'index', 1, 'step', 'reply'));
select app.guide_me_do('customer', '00000000-0000-4000-8000-0000000000e1', '{"op": "start", "flow": "book", "portal": "account", "total": 2}');
select test.eq('the drop-off step', app.guide_me_report('00000000-0000-4000-8000-0000000000d1') -> 'flows' -> 0 -> 'drop_off' ->> 'step', 'reply');
select test.eq('customers are counted by kind', app.guide_me_report('00000000-0000-4000-8000-0000000000d1') -> 'people' -> 0 ->> 'kind', 'customer');
select test.throws('staff cannot read the report', $$select app.guide_me_report('00000000-0000-4000-8000-0000000000d2')$$, 'Only an Admin');
select test.throws('a bad flow name is refused', $$select app.guide_me_do('staff', '00000000-0000-4000-8000-0000000000d2', '{"op": "start", "flow": "Bad Flow", "portal": "staff", "total": 2}')$$, 'Not a Guide me event');
reset role;
set role anon;
select test.throws('a browser role cannot write', $$select app.guide_me_do('staff', '00000000-0000-4000-8000-0000000000d2', '{"op": "pref", "on": false}')$$, 'permission denied');
reset role;
