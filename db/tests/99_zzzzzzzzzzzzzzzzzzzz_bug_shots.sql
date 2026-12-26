-- 0206: a picture of a bug report that was never sent goes after 8 days; one that a report names stays.
select test.suite('pictures of unsent bug reports');
insert into app.upload_receipt (owner, place, key, answer, created_at) select 'bugs', v.place, gen_random_uuid(), jsonb_build_object('shot', jsonb_build_object('path', v.path)), now() - v.age
  from (values ('bug-shot', 'bug-reports/named.png', interval '9 days'), ('bug-shot', 'bug-reports/left.png', interval '9 days'), ('bug-shot', 'bug-reports/new.png', interval '1 day'),
    ('bug-shot', 'listing/other.png', interval '9 days'), ('evidence', 'bug-reports/elsewhere.png', interval '9 days')) v(place, path, age);
insert into app.bug_report (reporter_id, happened, severity, page_path, screenshots) select id, 'The save button does nothing at all when pressed', 'annoying', '/staff', '[{"path": "bug-reports/named.png", "mime": "image/png", "bytes": 10}]' from app.staff limit 1;
select test.eq('there is a report to check against', (select count(*)::int from app.bug_report where screenshots @> '[{"path": "bug-reports/named.png"}]'), 1);
select test.eq('only the old one with no report is due', app.api('bug_shots_due'), '["bug-reports/left.png"]'::jsonb);
select test.eq('one row goes, never a new one', app.api('bug_shots_gone', '{"keys": ["bug-reports/left.png", "bug-reports/new.png"]}'), '{"removed": 1}'::jsonb);
select test.eq('and it is not asked for again', app.api('bug_shots_due'), '[]'::jsonb);
select test.eq('no browser role asks', has_function_privilege('anon', 'app.api_bug_shots_due(jsonb)', 'execute') or has_function_privilege('authenticated', 'app.api_bug_shots_gone(jsonb)', 'execute'), false);
delete from app.upload_receipt where owner = 'bugs';
