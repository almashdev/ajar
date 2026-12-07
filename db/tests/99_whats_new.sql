-- 0107: "What's new" marks. Each staff member has their own list; the release name is checked.
select test.suite('whats new');
insert into app.staff (id, email, name, role, owner, active) values (test.id('staff:wn_a'), 'wn-a@example.test', 'Wen A', 'support', false, true), (test.id('staff:wn_b'), 'wn-b@example.test', 'Wen B', 'support', false, true) on conflict (id) do nothing;
select test.eq('a new person has seen nothing', app.door(test.id('staff:wn_a'), 'aal2', 'staff_read', 'release_seen', '{}') -> 'seen', '[]'::jsonb);
select app.door(test.id('staff:wn_a'), 'aal2', 'staff_do', 'release_seen_mark', '{"release":"p2026-12-07"}');
select app.door(test.id('staff:wn_a'), 'aal2', 'staff_do', 'release_seen_mark', '{"release":"p2026-12-07"}');
select test.eq('marking twice keeps one mark', app.door(test.id('staff:wn_a'), 'aal2', 'staff_read', 'release_seen', '{}') -> 'seen', '["p2026-12-07"]'::jsonb);
select test.eq('another person is not marked', app.door(test.id('staff:wn_b'), 'aal2', 'staff_read', 'release_seen', '{}') -> 'seen', '[]'::jsonb);
select test.throws('a bad release name is refused', format($$select app.door(%L, 'aal2', 'staff_do', 'release_seen_mark', '{"release":"No Good!"}')$$, test.id('staff:wn_a')), 'not valid');
select test.eq('a browser role cannot run the functions', has_function_privilege('anon', 'app.d_release_seen(jsonb)', 'execute') or has_function_privilege('authenticated', 'app.d_release_seen_mark(jsonb)', 'execute'), false);
select test.eq('no role reads the table', has_table_privilege('anon', 'app.staff_release_seen', 'select') or has_table_privilege('authenticated', 'app.staff_release_seen', 'select') or has_table_privilege('service_role', 'app.staff_release_seen', 'select'), false);
