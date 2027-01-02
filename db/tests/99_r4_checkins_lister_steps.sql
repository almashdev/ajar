-- 0086: monthly check-ins on long rentals and the lister step pipeline (kit checkins and steps, wired for Ajar).
select test.suite('r4_checkins_lister_steps');
select app.api('account_register', '{"email": "r4lister@example.test", "name": "Lena Four", "password_hash": "x"}') ->> 'id' as l \gset
select app.api('account_register', '{"email": "r4renter@example.test", "name": "Rory Four", "password_hash": "x"}') ->> 'id' as r \gset
update app.account set email_verified_at = now(), lister_status = 'approved' where id in (:'l', :'r');
select (app.api('listing_start', jsonb_build_object('account_id', :'l')) ->> 'id') as item \gset
select app.api('listing_save', jsonb_build_object('account_id', :'l', 'id', :'item', 'fields', jsonb_build_object('title', 'Projector with screen and cables', 'category_id', 'tools', 'place_id', 'toronto', 'condition', 'good', 'price_day', '20',
  'description', 'Bright projector, a pull-up screen and every cable. Cleaned after each rental.')));
update app.listing set status = 'published', published_at = now() where id = :'item';
insert into app.rent_request (number, listing_id, renter_id, lister_id, start_date, end_date, status, price_day_cents, subtotal_cents)
  values ('AJ-R4-1', :'item', :'r', :'l', (now() at time zone 'America/Toronto')::date - 25, (now() at time zone 'America/Toronto')::date + 70, 'active', 2000, 190000) returning id as q \gset

select test.eq('the renter is emailed to pick a time', (select x ->> 'code' from jsonb_array_elements(app.api('checkins_due') -> 'notices') x where x -> 'to' ->> 0 = 'r4renter@example.test'), 'renter_checkin_due');
select test.eq('a visit a month', (select count(*)::int from app.checkin_visit where booking_id = :'q' and status = 'due'), 3);
select app.api('checkin_view', jsonb_build_object('account_id', :'r', 'id', :'q')) as v \gset
select test.eq('the renter sees the free times', jsonb_array_length(:'v'::jsonb -> 'next' -> 'slots') > 0, true);
select :'v'::jsonb -> 'next' ->> 'id' as visit, :'v'::jsonb -> 'next' -> 'slots' ->> 0 as slot \gset
select test.throws('the lister does not pick for the renter', format($$select app.api('checkin_pick', '{"account_id": "%s", "visit": "%s", "at": "%s"}')$$, :'l', :'visit', :'slot'), 'not found');
select test.eq('the renter picks a time and both are emailed', jsonb_array_length(app.api('checkin_pick', jsonb_build_object('account_id', :'r', 'visit', :'visit', 'at', :'slot')) -> 'notices'), 2);
select test.throws('the renter does not add the lister''s photos', format($$select app.api('checkin_photo_add', '{"account_id": "%s", "id": "%s", "key": "checkin/x/a1.jpg", "content_type": "image/jpeg", "bytes": 10}')$$, :'r', :'visit'), 'not found');
select app.api('checkin_photo_add', jsonb_build_object('account_id', :'l', 'id', :'visit', 'key', 'checkin/r4/a' || n || '.jpg', 'content_type', 'image/jpeg', 'bytes', 10)) from generate_series(1, 2) n;
select test.eq('the lister finishes the checklist', app.api('checkin_complete', jsonb_build_object('account_id', :'l', 'id', :'visit', 'notes', 'The screen has a small tear',
  'checklist', (select jsonb_object_agg(i, i <> 'No new damage') from unnest((select checklist from app.checkin_setting)) i))) ->> 'status', 'done');
select test.eq('a problem gives Trust and safety a To do', (select role from app.todo where subject = 'checkin:' || :'visit' and done_at is null), 'trust_safety');
select test.mk_staff('R4Sup', 'support') as sup \gset
select test.mk_staff('R4Fin', 'finance') as fin \gset
select test.mk_staff('R4Adm', 'admin') as adm \gset
select test.eq('Support sees the queue', jsonb_array_length(app.door(:'sup', 'aal2', 'staff_read', 'checkin_queue', '{}') -> 'visits') >= 1, true);
select test.ok('the check-in list keeps notes, photos and checklists on the visit page', not exists (select 1 from jsonb_array_elements(app.door(:'sup', 'aal2', 'staff_read', 'checkin_queue', '{}') -> 'visits') v where v ?| array['notes', 'photos', 'checklist', 'done_by']));
select test.throws('Finance does not', format($$select app.door(%L, 'aal2', 'staff_read', 'checkin_queue', '{}')$$, :'fin'), null);

-- the lister pipeline
select app.api('account_register', '{"email": "r4new@example.test", "name": "Nia New", "password_hash": "x"}') ->> 'id' as n \gset
update app.account set email_verified_at = now(), lister_status = 'pending' where id = :'n';
select (app.api('listing_start', jsonb_build_object('account_id', :'n')) ->> 'id') as draft \gset
select app.api('lister_steps_due');
select test.eq('a pending profile waits on Trust and safety', app.step_track('lister', :'draft') ->> 'stage', 'approved');
select test.eq('who get a To do', (select role from app.todo where subject = 'lister_step:' || :'draft' || ':approved' and done_at is null), 'trust_safety');
update app.account set lister_status = 'approved' where id = :'n';
select test.eq('then the lister fills in the details and is emailed', (select x ->> 'code' from jsonb_array_elements(app.api('lister_steps_due') -> 'notices') x), 'lister_step_your_turn');
select test.eq('the lister reads what is missing', jsonb_array_length(app.api('lister_steps', jsonb_build_object('account_id', :'n', 'id', :'draft')) -> 'stages' -> 2 -> 'blockers') > 0, true);
select test.eq('nobody else reads it', app.api('lister_steps', jsonb_build_object('account_id', :'r', 'id', :'draft')), null);
select test.eq('Support nudge the lister', app.door(:'sup', 'aal2', 'staff_do', 'lister_nudge', jsonb_build_object('listing_id', :'draft')) -> 'notices' -> 0 ->> 'code', 'lister_step_nudge');
select test.throws('one nudge a day', format($$select app.door(%L, 'aal2', 'staff_do', 'lister_nudge', '{"listing_id": "%s"}')$$, :'sup', :'draft'), 'Wait before');
select test.throws('Support cannot override a step', format($$select app.door(%L, 'aal2', 'admin_do', 'lister_step_override', '{"listing_id": "%s", "code": "photos", "status": "not_needed", "note": "A digital rental"}')$$, :'sup', :'draft'), null);
select test.eq('an Admin marks photos not needed', app.door(:'adm', 'aal2', 'admin_do', 'lister_step_override', jsonb_build_object('listing_id', :'draft', 'code', 'photos', 'status', 'not_needed', 'note', 'A service, not an item')) -> 'stages' -> 3 ->> 'state', 'not_needed');
select test.eq('the board lists it with its next action', (select x ->> 'next_action' from jsonb_array_elements(app.door(:'sup', 'aal2', 'staff_read', 'lister_board', '{}') -> 'rows') x where x ->> 'subject_id' = :'draft'),
  'Add the title, category, condition, a description, the price per day and the pickup area');
select test.eq('browser roles cannot run it', has_function_privilege('anon', 'app.api_lister_steps_due(jsonb)', 'execute') or has_function_privilege('authenticated', 'app.step_sweep()', 'execute'), false);
select test.eq('a check-in photo opens for the renter', app.api('media_access', jsonb_build_object('key', 'checkin/r4/a1.jpg', 'account_id', :'r')) ->> 'ok', 'true');
select test.eq('not for another member', app.api('media_access', jsonb_build_object('key', 'checkin/r4/a1.jpg', 'account_id', :'n')) ->> 'ok', 'false');
select test.eq('never publicly', app.api('media_access', jsonb_build_object('key', 'checkin/r4/a1.jpg')) ->> 'ok', 'false');
select test.eq('other files are answered as before', app.api('media_access', jsonb_build_object('key', 'listing/none/x.jpg')) ->> 'ok', 'false');
