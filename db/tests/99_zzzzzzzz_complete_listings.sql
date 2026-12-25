-- 0159: what is included, the calendar, the weekend price, facts about the lister, and questions on a listing.
select test.suite('complete listings');
create function pg_temp.soon(n integer) returns date language sql as $$ select (now() at time zone 'America/Toronto')::date + n $$;
select test.mk_account('cl-lister') as li \gset
select test.mk_account('cl-renter') as re \gset
select test.mk_listing(:'li', 'Sample tile saw, complete') as ls \gset
select test.mk_listing(:'li', 'Sample second saw') as l2 \gset
select app.listing_submit(:'ls', :'li'); select app.listing_submit(:'l2', :'li');
select slug as sl from app.listing where id = :'ls' \gset
select app.api('listing_save', jsonb_build_object('account_id', :'li', 'id', :'ls', 'fields', jsonb_build_object('included', E'Water tray\nTwo blades, write to a@example.test')));
create function pg_temp.g(k text) returns jsonb language sql as $$ select app.api('listing_get', jsonb_build_object('slug', (select slug from app.listing where title = 'Sample tile saw, complete'))) -> k $$;
select test.ok('what is included is shown with contact details hidden', pg_temp.g('included') #>> '{}' like E'Water tray\n%[hidden]%');
select test.eq('the editor gets it as typed', app.api('listing_mine', jsonb_build_object('account_id', :'li', 'id', :'ls')) ->> 'included', E'Water tray\nTwo blades, write to a@example.test');
select test.eq('an open calendar has no taken days', pg_temp.g('calendar') -> 'booked', '[]'::jsonb);
insert into app.listing_block (listing_id, start_date, end_date, units) values (:'ls', pg_temp.soon(10), pg_temp.soon(12), 1), (:'ls', pg_temp.soon(100), pg_temp.soon(100), 1);
select test.eq('days in a row are one range, half a year ahead', pg_temp.g('calendar') -> 'booked', jsonb_build_array(jsonb_build_object('from', pg_temp.soon(10), 'to', pg_temp.soon(12)), jsonb_build_object('from', pg_temp.soon(100), 'to', pg_temp.soon(100))));
insert into app.closed_day (listing_id, kind, start_date) values (:'ls', 'date', pg_temp.soon(20));
select test.eq('a day without pickup', pg_temp.g('calendar') -> 'closed', jsonb_build_array(jsonb_build_object('from', pg_temp.soon(20), 'to', pg_temp.soon(20))));
select test.eq('the weekend costs what the checkout says', (pg_temp.g('weekend') ->> 'cents')::integer, (app.api('quote', jsonb_build_object('slug', :'sl', 'start', pg_temp.g('weekend') ->> 'start', 'end', pg_temp.g('weekend') ->> 'end')) ->> 'subtotal_cents')::integer);
select test.eq('and is a Saturday', extract(dow from (pg_temp.g('weekend') ->> 'start')::date)::integer, 6);
select test.eq('no check is claimed that was not passed', pg_temp.g('lister') -> 'id_checked', 'false'::jsonb);
insert into app.id_check (account_id, status, doc_kind, submitted_at, reviewed_at, valid_until, purge_after) values (:'li', 'approved', 'passport', now(), now(), pg_temp.soon(365), now() + interval '90 days');
select test.eq('a checked ID is said, and nothing of it', pg_temp.g('lister') -> 'id_checked', 'true'::jsonb);
select test.ok('no email, phone or address of the lister', pg_temp.g('lister')::text !~* 'example\.test|passport' and app.api('listing_get', jsonb_build_object('slug', :'sl'))::text !~ 'pickup_');
select test.eq('the area is about 1 km wide', length(split_part(pg_temp.g('area') ->> 'lat', '.', 2)), 2);
select test.eq('their other items', jsonb_array_length(pg_temp.g('lister_items')), 1);
-- questions
select test.throws('nobody asks themselves', format($$select app.api('question_ask', '{"account_id": "%s", "slug": "%s", "body": "Is it loud?"}')$$, :'li', :'sl'), 'your own listing');
select test.throws('an empty question', format($$select app.api('question_ask', '{"account_id": "%s", "slug": "%s", "body": " a "}')$$, :'re', :'sl'), 'Write your question');
select app.api('question_ask', jsonb_build_object('account_id', :'re', 'slug', :'sl', 'body', 'Is it loud? Call 416 555 0143')) as asked \gset
select (:'asked'::jsonb) ->> 'id' as qid \gset
select test.eq('the lister is told', (:'asked'::jsonb) #>> '{notices,0,code}', 'lister_question_new');
select test.ok('without the number', (:'asked'::jsonb) #>> '{notices,0,data,question}' like '%[hidden]%');
select test.eq('a waiting question is not public', pg_temp.g('questions'), '[]'::jsonb);
select test.eq('but the one who asked sees it', jsonb_array_length(app.api('listing_get', jsonb_build_object('slug', :'sl', 'account_id', :'re')) -> 'questions'), 1);
select test.throws('only the lister answers', format($$select app.api('question_answer', '{"account_id": "%s", "id": "%s", "answer": "No"}')$$, :'re', :'qid'), 'not found');
select test.eq('the renter is told once', app.api('question_answer', jsonb_build_object('account_id', :'li', 'id', :'qid', 'answer', 'A bit. Wear ear protection.')) #>> '{notices,0,code}', 'renter_question_answered');
select test.eq('a corrected answer sends nothing', app.api('question_answer', jsonb_build_object('account_id', :'li', 'id', :'qid', 'answer', 'Yes, wear ear protection.')) -> 'notices', '[]'::jsonb);
select test.eq('and stands for everyone', pg_temp.g('questions') #>> '{0,answer}', 'Yes, wear ear protection.');
select test.ok('without a name', pg_temp.g('questions')::text !~ (select name from app.account where id = :'re'));
select app.api('question_answer', jsonb_build_object('account_id', :'li', 'id', :'qid', 'action', 'hide'));
select test.eq('taken away', pg_temp.g('questions'), '[]'::jsonb);
insert into app.member_block (blocker_id, blocked_id) values (:'li', :'re');
select test.throws('a blocked member cannot ask', format($$select app.api('question_ask', '{"account_id": "%s", "slug": "%s", "body": "Is it loud?"}')$$, :'re', :'sl'), 'no questions right now');
select app.api('listing_duplicate', jsonb_build_object('account_id', :'li', 'id', :'ls')) ->> 'id' as cp \gset
select test.eq('a copy keeps what is included', app.api('listing_mine', jsonb_build_object('account_id', :'li', 'id', :'cp')) ->> 'included', app.api('listing_mine', jsonb_build_object('account_id', :'li', 'id', :'ls')) ->> 'included');
insert into app.listing_attribute (listing_id, attribute_id, value) select :'ls', id, 'Mail a@example.test' from app.category_attribute where key = 'brand_model' and category_id = (select category_id from app.listing where id = :'ls') on conflict (listing_id, attribute_id) do update set value = excluded.value;
select test.ok('a detail shows no contact', pg_temp.g('attributes')::text like '%[hidden]%' and pg_temp.g('attributes')::text not like '%a@example.test%');
select test.eq('a member finds their questions in the copy of their data', app.privacy_export(:'re') -> 'questions' @> '[{"listing": "Sample tile saw, complete"}]', true);
select app.account_erase(:'re');
select test.eq('and they go with the account', (select count(*) from app.listing_question where asker_id = :'re'), 0::bigint);
