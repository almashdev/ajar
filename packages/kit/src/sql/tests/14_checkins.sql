-- kit checkins (checkins.sql.tmpl): the visits of a long stay, times, the checklist, the notices.
select test.suite('kit checkins');
set role service_role;
select test.eq('a long stay gets a visit a month', app.checkin_plan('00000000-0000-4000-8000-00000000c001', now() - interval '25 days', now() + interval '70 days'), 3);
select test.eq('a short stay gets none', app.checkin_plan('00000000-0000-4000-8000-00000000c002', now(), now() + interval '10 days'), 0);
reset role;
select test.eq('the first visit is due 30 days in', (select due_on - (now() at time zone 'America/Toronto')::date from app.checkin_visit where booking_id = '00000000-0000-4000-8000-00000000c001' and seq = 1), 5);
set role service_role;
select test.eq('the reminder goes once', (select count(*)::int from jsonb_array_elements(app.checkin_sweep()) x where x ->> 'kind' = 'reminder'), 1);
select test.eq('and not twice', (select count(*)::int from jsonb_array_elements(app.checkin_sweep()) x where x ->> 'kind' = 'reminder'), 0);
reset role;
select id as v1 from app.checkin_visit where booking_id = '00000000-0000-4000-8000-00000000c001' and seq = 1 \gset
set role service_role;
select test.ok('free times are offered', cardinality(app.checkin_slots(:'v1'::uuid)) > 0);
select test.throws('a time outside the window is refused', format($$select app.checkin_book('%1$s'::uuid, now() + interval '60 days', 'guest')$$, :'v1'), 'not free');
select test.eq('the guest picks a time', app.checkin_book(:'v1'::uuid, (app.checkin_slots(:'v1'::uuid))[1], 'guest') ->> 'status', 'booked');
select test.throws('every checklist item is answered', format($$select app.checkin_complete('%1$s'::uuid, gen_random_uuid(), '{"checklist": {"No new damage": true}, "photos": []}')$$, :'v1'), 'Answer every checklist item');
select test.throws('photos are needed', format($$select app.checkin_complete('%1$s'::uuid, gen_random_uuid(), '{"checklist": {"General condition is good": true, "No new damage": true, "Nothing needs maintenance": true}, "photos": ["checkin/a1.webp"]}')$$, :'v1'), 'at least 4 photos');
select test.eq('the visit is done', app.checkin_complete(:'v1'::uuid, gen_random_uuid(), '{"checklist": {"General condition is good": true, "No new damage": false, "Nothing needs maintenance": true}, "photos": ["checkin/a1.webp", "checkin/a2.webp", "checkin/a3.webp", "checkin/a4.webp"], "damage_found": true}') ->> 'status', 'done');
select test.eq('a shorter stay cancels the later visits', app.checkin_plan('00000000-0000-4000-8000-00000000c001', now() - interval '25 days', now() + interval '20 days'), 0);
reset role;
select test.eq('the done visit stays done', (select status from app.checkin_visit where id = :'v1'::uuid), 'done');
set role service_role;
select test.eq('the queue lists it', (select count(*)::int from jsonb_array_elements(app.checkin_queue() -> 'visits') x where x ->> 'bucket' = 'done'), 1);
reset role;
set role anon;
select test.throws('a browser role cannot plan', $$select app.checkin_plan(gen_random_uuid(), now(), now() + interval '60 days')$$, 'permission denied');
reset role;
