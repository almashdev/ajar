-- 0171: staff read the questions on listings and take one off the page; the lister cannot bring it back.
select test.suite('questions desk');
insert into app.staff (id, email, name, role) values (gen_random_uuid(), 'qd-trust@example.test', 'Quinn Trust', 'trust_safety'), (gen_random_uuid(), 'qd-support@example.test', 'Quinn Support', 'support'), (gen_random_uuid(), 'qd-market@example.test', 'Quinn Market', 'marketing');
select id as ts from app.staff where email = 'qd-trust@example.test' \gset
select id as su from app.staff where email = 'qd-support@example.test' \gset
select id as mk from app.staff where email = 'qd-market@example.test' \gset
select l.id as li, l.account_id as lo from app.listing l where l.status = 'published' and l.slug is not null order by l.created_at limit 1 \gset
select id as asker from app.account where id <> :'lo' and suspended_at is null and deleted_at is null limit 1 \gset
insert into app.listing_question (listing_id, asker_id, body, answer, status, answered_at) values (:'li', :'asker', 'Does it come with a bag, desk test?', 'Yes, it does.', 'answered', now()) returning id as q \gset
create function pg_temp.shown(p_listing uuid) returns bigint language sql as $$ select count(*) from jsonb_array_elements(app.questions_json(p_listing, null)) x where x ->> 'body' like '%desk test%' $$;
select test.eq('support reads the questions', (select count(*) from jsonb_array_elements(app.door(:'su', 'aal2', 'staff_read', 'questions', '{}')) x where x ->> 'id' = :'q'), 1::bigint);
select test.throws('marketing does not', format($$select app.door(%L, 'aal2', 'staff_read', 'questions', '{}')$$, :'mk'), 'role cannot');
select test.throws('support does not take one off', format($$select app.door(%L, 'aal2', 'staff_do', 'question_hide', '{"id": "%s"}')$$, :'su', :'q'), 'role cannot');
select test.eq('it stands on the page', pg_temp.shown(:'li'), 1::bigint);
select app.door(:'ts', 'aal2', 'staff_do', 'question_hide', jsonb_build_object('id', :'q', 'hide', true));
select test.eq('Trust and Safety takes it off', pg_temp.shown(:'li'), 0::bigint);
select test.throws('the lister cannot bring it back with an answer', format($$select app.api('question_answer', '{"account_id": "%s", "id": "%s", "answer": "Here again"}')$$, :'lo', :'q'), 'took this question off');
select app.door(:'ts', 'aal2', 'staff_do', 'question_hide', jsonb_build_object('id', :'q', 'hide', false));
select test.eq('shown again with its answer', pg_temp.shown(:'li'), 1::bigint);
select app.api('question_answer', jsonb_build_object('account_id', :'lo', 'id', :'q', 'action', 'hide'));
select test.throws('what the lister took away, staff do not take over', format($$select app.door(%L, 'aal2', 'staff_do', 'question_hide', '{"id": "%s", "hide": true}')$$, :'ts', :'q'), 'not found');
select test.throws('what the lister took away, staff do not bring back', format($$select app.door(%L, 'aal2', 'staff_do', 'question_hide', '{"id": "%s", "hide": false}')$$, :'ts', :'q'), 'not found');
