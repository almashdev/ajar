-- kit bug-report (bug-report.sql.tmpl): staff report, an Admin triages, the hub lists the new ones.
select test.suite('kit bug report');
insert into app.staff (id, email, name, role, owner, active) values
  ('00000000-0000-4000-8000-0000000000b1', 'admin@example.test', 'Ada Admin', 'admin', false, true),
  ('00000000-0000-4000-8000-0000000000b2', 'sam@example.test', 'Sam Staff', 'sales', false, true),
  ('00000000-0000-4000-8000-0000000000b3', 'gone@example.test', 'Gone Staff', 'sales', false, false);
set role service_role;
select test.throws('a signed-out or suspended person cannot report', $$select app.bug_report_create('00000000-0000-4000-8000-0000000000b3', '{"happened": "The save button does nothing at all when pressed", "severity": "annoying", "page_path": "/staff"}')$$, 'for staff');
select test.throws('too short', $$select app.bug_report_create('00000000-0000-4000-8000-0000000000b2', '{"happened": "broken", "severity": "annoying", "page_path": "/staff"}')$$, '30 characters');
select test.throws('a picture outside its folder is refused', $$select app.bug_report_create('00000000-0000-4000-8000-0000000000b2', '{"id": "00000000-0000-4000-8000-0000000000c1", "happened": "The save button does nothing at all when pressed", "severity": "annoying", "page_path": "/staff", "screenshots": [{"path": "other/x.png", "mime": "image/png", "bytes": 10}]}')$$, 'folder');
select test.eq('a report gets its number', app.bug_report_create('00000000-0000-4000-8000-0000000000b2', '{"happened": "The save button does nothing at all when pressed", "severity": "blocks_work", "page_path": "/staff/orders?x=1", "portal": "staff"}') ->> 'number' ~ '^BR-\d+$', true);
reset role;
select test.eq('the query string is never kept', (select page_path from app.bug_report limit 1), '/staff/orders');
select id as br_id from app.bug_report limit 1 \gset
select test.eq('blocks work: an urgent Admin To do', (select count(*)::int from app.todo where source like 'bug:%' and priority = 1 and done_at is null), 1);
set role service_role;
select test.eq('the reporter reads their own', jsonb_array_length(app.bug_reports_read('00000000-0000-4000-8000-0000000000b2', '{}') -> 'reports'), 1);
select test.eq('the hub inbox lists it', (select count(*)::int from app.bug_report_approvals()), 1);
select test.throws('staff cannot triage', format($$select app.bug_report_update('00000000-0000-4000-8000-0000000000b2', jsonb_build_object('id', %L, 'status', 'fixed'))$$, :'br_id'), 'Only an Admin');
select app.bug_report_decide('00000000-0000-4000-8000-0000000000b1', :'br_id', false, 'Works as designed');
reset role;
select test.eq('declined in the hub: won''t fix, with the reason', (select status || ' ' || admin_notes from app.bug_report limit 1), 'wont_fix Works as designed');
select test.eq('and its To do is closed', (select count(*)::int from app.todo where source like 'bug:%' and done_at is null), 0);
set role service_role;
select test.eq('no longer in the hub inbox', (select count(*)::int from app.bug_report_approvals()), 0);
reset role;
set role anon;
select test.throws('a browser role cannot read reports', $$select app.bug_reports_read('00000000-0000-4000-8000-0000000000b1', '{}')$$, 'permission denied');
reset role;
