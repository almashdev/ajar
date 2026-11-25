-- 0079: the Helcim store is the server's only (no browser role reads or writes it) and the e-Transfer email is public.
select test.suite('card processor');
select test.eq('the e-Transfer email starts as the support email', app.setting('etransfer_email'), app.setting('support_email'));
select test.eq('it is public (the pay page reads it)', (select is_public from app.setting where key = 'etransfer_email'), true);
select test.eq('no browser role can read the Helcim store', has_table_privilege('anon', 'app.helcim_intent', 'select') or has_table_privilege('authenticated', 'app.helcim_intent', 'select'), false);
select test.eq('the server writes it only through its functions', has_table_privilege('service_role', 'app.helcim_intent', 'insert'), false);
select test.eq('helcim functions are the server role''s', has_function_privilege('anon', 'app.helcim_intent_put(jsonb)', 'execute'), false);
select test.eq('the request keeps the renter''s book choice', (select count(*)::int from information_schema.columns where table_schema = 'app' and table_name = 'rent_request' and column_name in ('book_choice', 'book_choice_note')), 2);
select test.eq('a book choice is instant or request', (select pg_get_constraintdef(c.oid) like '%instant%request%' from pg_constraint c where c.conrelid = 'app.rent_request'::regclass and pg_get_constraintdef(c.oid) like '%book_choice%' and c.contype = 'c' limit 1), true);
