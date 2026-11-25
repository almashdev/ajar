-- 0082: Report a bug (the kit's sql/tests/10_bug_report.sql; browser roles checked by their grants) and the hub inbox.
-- kit bug-report (bug-report.sql.tmpl): staff report, an Admin triages, the hub lists the new ones.
select test.suite('kit bug report');
insert into app.staff (id, email, name, role, owner, active) values
  ('00000000-0000-4000-8000-0000000000b1', 'br-admin@example.test', 'Ada Admin', 'admin', false, true),
  ('00000000-0000-4000-8000-0000000000b2', 'br-sam@example.test', 'Sam Staff', 'sales', false, true),
  ('00000000-0000-4000-8000-0000000000b3', 'br-gone@example.test', 'Gone Staff', 'sales', false, false);
select test.throws('a signed-out or suspended person cannot report', $$select app.bug_report_create('00000000-0000-4000-8000-0000000000b3', '{"happened": "The save button does nothing at all when pressed", "severity": "annoying", "page_path": "/staff"}')$$, 'for staff');
select test.throws('too short', $$select app.bug_report_create('00000000-0000-4000-8000-0000000000b2', '{"happened": "broken", "severity": "annoying", "page_path": "/staff"}')$$, '30 characters');
select test.throws('a picture outside its folder is refused', $$select app.bug_report_create('00000000-0000-4000-8000-0000000000b2', '{"id": "00000000-0000-4000-8000-0000000000c1", "happened": "The save button does nothing at all when pressed", "severity": "annoying", "page_path": "/staff", "screenshots": [{"path": "other/x.png", "mime": "image/png", "bytes": 10}]}')$$, 'folder');
select test.eq('a report gets its number', app.bug_report_create('00000000-0000-4000-8000-0000000000b2', '{"happened": "The save button does nothing at all when pressed", "severity": "blocks_work", "page_path": "/staff/orders?x=1", "portal": "staff"}') ->> 'number' ~ '^BR-\d+$', true);
select test.eq('the query string is never kept', (select page_path from app.bug_report limit 1), '/staff/orders');
select test.eq('blocks work: an urgent Admin To do', (select count(*)::int from app.todo where source like 'bug:%' and priority = 1 and done_at is null), 1);
select test.eq('the reporter reads their own', jsonb_array_length(app.bug_reports_read('00000000-0000-4000-8000-0000000000b2', '{}') -> 'reports'), 1);
select test.eq('the hub inbox lists it', (select count(*)::int from app.bug_report_approvals()), 1);
select test.throws('staff cannot triage', $$select app.bug_report_update('00000000-0000-4000-8000-0000000000b2', jsonb_build_object('id', (select id from app.bug_report limit 1), 'status', 'fixed'))$$, 'Only an Admin');
select app.bug_report_decide('00000000-0000-4000-8000-0000000000b1', (select id from app.bug_report limit 1), false, 'Works as designed');
select test.eq('declined in the hub: won''t fix, with the reason', (select status || ' ' || admin_notes from app.bug_report limit 1), 'wont_fix Works as designed');
select test.eq('and its To do is closed', (select count(*)::int from app.todo where source like 'bug:%' and done_at is null), 0);
select test.eq('no longer in the hub inbox', (select count(*)::int from app.bug_report_approvals()), 0);
select test.eq('a browser role cannot read reports', has_function_privilege('anon', 'app.bug_reports_read(uuid, jsonb)', 'execute') or has_function_privilege('authenticated', 'app.bug_reports_read(uuid, jsonb)', 'execute'), false);
select app.bug_report_create('00000000-0000-4000-8000-0000000000b2', '{"happened": "The listing page shows the wrong price after an edit", "severity": "annoying", "page_path": "/staff/listings"}');
select test.eq('a new report is in the hub inbox', (select count(*)::int from jsonb_array_elements(app.internal_approvals()) x where x ->> 'kind' = 'bug_report'), 1);
