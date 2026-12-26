select test.suite('requests');
select test.mk_account('Omar') \gset omar_
select test.mk_account('Rae') \gset rae_
select id as l1 from app.listing where title = 'Cordless drill with two batteries' \gset
select slug as s1 from app.listing where id = :'l1' \gset
select app.api('request_create', jsonb_build_object('slug', :'s1', 'account_id', :'rae_mk_account'::uuid, 'start', current_date + 3, 'end', current_date + 5, 'message', 'Hi, text me at 647-555-0133 please')) as r \gset
select test.eq('a request costs days times the day price', (:'r'::jsonb ->> 'subtotal_cents')::integer, 7500);
select test.ok('the message is masked before the lister reads it', :'r'::jsonb ->> 'message' like '%[hidden]%' and :'r'::jsonb ->> 'message' not like '%0133%');
select test.ok('the lister gets an email with an answer link', length(:'r'::jsonb ->> 'token') > 40 and :'r'::jsonb ->> 'lister_email' = 'omar@example.test');
select test.eq('staff see it in the queue', jsonb_array_length(app.door(test.mk_staff('Sam', 'support'), 'aal2', 'staff_read', 'requests')), 1);
select test.eq('the hub sees one rental order in group new', (select count(*) from jsonb_array_elements(app.api('int_orders', '{"limit": 50}')) o where o ->> 'kind' = 'rental' and o ->> 'status_group' = 'new'), 1::bigint);
select test.throws('you cannot request your own listing', format($$select app.api('request_create', '{"slug": "%s", "account_id": "%s", "start": "%s", "end": "%s"}')$$, :'s1', :'omar_mk_account', current_date + 3, current_date + 4), 'your own listing');
select test.throws('the same days twice are refused', format($$select app.api('request_create', '{"slug": "%s", "account_id": "%s", "start": "%s", "end": "%s"}')$$, :'s1', :'rae_mk_account', current_date + 4, current_date + 6), 'already have a request');
select test.throws('past days are refused', format($$select app.api('request_create', '{"slug": "%s", "account_id": "%s", "start": "%s", "end": "%s"}')$$, :'s1', :'rae_mk_account', current_date - 2, current_date + 1), 'in the past');
-- two-sided privacy: the views both portals read
select test.eq('the lister view has no contact column', (select count(*) from information_schema.columns where table_schema = 'app' and table_name = 'v_request_for_lister' and column_name ~ '(email|phone|address|postal|name)$' and column_name <> 'other_first'), 0::bigint);
select test.eq('the renter view has no contact column', (select count(*) from information_schema.columns where table_schema = 'app' and table_name = 'v_request_for_renter' and column_name ~ '(email|phone|address|postal|name)$' and column_name <> 'other_first'), 0::bigint);
select test.ok('what the lister reads never holds the renter''s email or phone', app.api('request_view', jsonb_build_object('account_id', :'omar_mk_account'::uuid, 'id', :'r'::jsonb ->> 'id'))::text !~ '(rae@example\.test|555[^0-9]*0133)');
select test.ok('what the renter reads never holds the lister''s email', app.api('account_home', jsonb_build_object('account_id', :'rae_mk_account'::uuid))::text !~ 'omar@example\.test');
select test.ok('a third account cannot open the request', app.api('request_view', jsonb_build_object('account_id', test.mk_account('Pia'), 'id', :'r'::jsonb ->> 'id')) is null);
-- answers
select test.throws('asking for more needs a question', format($$select app.api('request_answer', '{"account_id": "%s", "id": "%s", "action": "needs_info"}')$$, :'omar_mk_account', :'r'::jsonb ->> 'id'), 'Write your question');
select test.eq('the lister asks a question', app.api('request_answer', jsonb_build_object('account_id', :'omar_mk_account'::uuid, 'id', :'r'::jsonb ->> 'id', 'action', 'needs_info', 'note', 'What is the job?')) ->> 'status', 'needs_info');
select test.lives('the renter replies', format($$select app.api('request_reply', '{"account_id": "%s", "id": "%s", "body": "A fence."}')$$, :'rae_mk_account', :'r'::jsonb ->> 'id'));
select test.eq('the email link accepts', app.api('request_answer_token', jsonb_build_object('token', :'r'::jsonb ->> 'token', 'action', 'accept')) ->> 'status', 'accepted');
select test.throws('the link works once', format($$select app.api('request_answer_token', '{"token": "%s", "action": "decline"}')$$, :'r'::jsonb ->> 'token'), 'expired or was already used');
select test.eq('accepted means payment by link until payments ship', (select payment_mode from app.rent_request where id = (:'r'::jsonb ->> 'id')::uuid), 'payment_by_link');
select test.throws('marketing staff cannot confirm', format($$select app.door(%L, 'aal2', 'ops_do', 'request_confirm', '{"id": "%s"}')$$, test.mk_staff('Mo', 'marketing'), :'r'::jsonb ->> 'id'), 'role cannot');
select test.lives('support confirms by hand', format($$select app.door(%L, 'aal2', 'ops_do', 'request_confirm', '{"id": "%s"}')$$, test.mk_staff('Sam', 'support'), :'r'::jsonb ->> 'id'));
select test.eq('the order is active for the hub', (select o ->> 'status_group' from jsonb_array_elements(app.api('int_orders', '{"limit": 50}')) o where o ->> 'id' = :'r'::jsonb ->> 'id'), 'active');
select test.throws('confirmed days cannot be requested again', format($$select app.api('request_create', '{"slug": "%s", "account_id": "%s", "start": "%s", "end": "%s"}')$$, :'s1', test.mk_account('Pia'), current_date + 5, current_date + 6), 'already booked');
-- waiting alert
select app.api('request_create', jsonb_build_object('slug', :'s1', 'account_id', test.mk_account('Pia'), 'start', current_date + 10, 'end', current_date + 11)) as r2 \gset
update app.rent_request set created_at = now() - interval '3 days' where id = (:'r2'::jsonb ->> 'id')::uuid;
select test.eq('the tick tells staff about a request left waiting', app.api('tick') #>> '{notices,0,code}', 'staff_request_waiting');
select test.eq('only once', jsonb_array_length(app.api('tick') -> 'notices'), 0);
