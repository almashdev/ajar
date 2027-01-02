-- Screens that keep up (REQ-150, 0294): the live key, calendar invites on rental emails, serial numbers, and the staff summaries.
select test.suite('screen gaps');
create function pg_temp.at(p_day integer, p_time time) returns timestamptz language sql stable as $$ select ((date_trunc('week', app.toronto_today())::date + 21 + p_day) + p_time) at time zone 'America/Toronto' $$;
insert into app.account (id, email, name, email_verified_at, lister_status, lister_type, created_at) values
  (test.id('sg:lister'), 'sg-lou@example.test', 'Lou Lister', now(), 'approved', 'individual', now() - interval '90 days'),
  (test.id('sg:renter'), 'sg-ray@example.test', 'Ray Renter', now(), 'none', null, now() - interval '90 days'),
  (test.id('sg:other'), 'sg-oli@example.test', 'Oli Other', now(), 'approved', 'individual', now() - interval '90 days');
insert into app.listing (id, account_id, status, slug, title, category_id, place_id, condition, description, price_day_cents, published_at, pickup_address, pickup_postal, units)
  select test.id('sg:item'), test.id('sg:lister'), 'published', 'sg-item', 'Camera body', 'tools', (select id from app.place where lat is not null order by id limit 1), 'good', 'A camera body with two batteries.', 4000, now(), '1 Sample Street', 'M5V 0A0', 2;
insert into app.rent_request (id, number, listing_id, renter_id, lister_id, start_date, end_date, status, price_day_cents, subtotal_cents, total_cents)
  values (test.id('sg:r'), 'AJ-890001', test.id('sg:item'), test.id('sg:renter'), test.id('sg:lister'), app.toronto_today() + 5, app.toronto_today() + 7, 'accepted', 4000, 12000, 13000);

-- ---- the live key
create function pg_temp.key(p_who text) returns text language sql as $$ select app.api('live_key', jsonb_build_object('id', test.id(p_who))) #>> '{}' $$;
create temp table k as select pg_temp.key('sg:renter') as r, pg_temp.key('sg:lister') as l, pg_temp.key('sg:other') as o;
select test.ok('nothing new: the same key', (select r = pg_temp.key('sg:renter') and l = pg_temp.key('sg:lister') from k));
insert into app.rent_request_message (request_id, from_role, body, at) values (test.id('sg:r'), 'lister', 'Hello Ray', now() + interval '1 second');
select test.ok('a message changes it for both sides, and for nobody else', (select r <> pg_temp.key('sg:renter') and l <> pg_temp.key('sg:lister') and o = pg_temp.key('sg:other') from k));
update k set r = pg_temp.key('sg:renter');
insert into app.rent_request_message (request_id, from_role, body, staff_only, at) values (test.id('sg:r'), 'staff', 'Our own note', true, now() + interval '2 seconds');
select test.ok('a note of staff only does not', (select r = pg_temp.key('sg:renter') from k));
insert into app.account_update (account_id, code, title, created_at) values (test.id('sg:renter'), 'notice', 'News', now() + interval '3 seconds');
select test.ok('an update does', (select r <> pg_temp.key('sg:renter') from k));
select test.ok('it is a key and no more', pg_temp.key('sg:renter') ~ '^[0-9a-f]{32}$');

-- ---- calendar invites
create function pg_temp.mail(p_to text, p_code text, p_id uuid default test.id('sg:r')) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform app.api('notify', jsonb_build_object('rows', jsonb_build_array(jsonb_build_object('to', p_to, 'subject', 'S', 'html', 'H', 'text', 'T', 'category', 'transactional', 'code', p_code, 'request_id', p_id, 'request_url', 'https://ajar.example.test/account/requests/' || p_id))));
  select coalesce(invite, '{}') into v from app.notification_outbox where to_address = p_to order by created_at desc, ctid desc limit 1;
  return v;
end $$;
select test.eq('a request that is not booked carries no invite', pg_temp.mail('sg-ray@example.test', 'rent_request_accepted'), '{}'::jsonb);
update app.rent_request set status = 'confirmed' where id = test.id('sg:r');
create temp table inv as select pg_temp.mail('sg-ray@example.test', 'renter_payment_receipt') as v;
select test.ok('booked: the renter gets an invite of whole days', (select v ->> 'method' = 'REQUEST' and (v ->> 'sequence')::int = 0 and (v ->> 'all_day')::boolean and v ->> 'start' = (app.toronto_today() + 5)::text and v ->> 'end' = (app.toronto_today() + 7)::text and v ->> 'url' like '%/account/requests/%' from inv));
select test.ok('with no address and no phone in it', (select v::text !~ 'Sample Street|M5V|@example' from inv));
select test.eq('the next email about it repeats nothing', pg_temp.mail('sg-ray@example.test', 'rental_pickup_soon'), '{}'::jsonb);
select test.ok('the lister has an invite of their own', (select pg_temp.mail('sg-lou@example.test', 'lister_booking_confirmed') ->> 'uid' <> v ->> 'uid' from inv));
select test.eq('somebody who is not in the rental gets none', pg_temp.mail('sg-oli@example.test', 'rental_pickup_soon'), '{}'::jsonb);
update app.rent_request set end_date = end_date + 2 where id = test.id('sg:r');
select test.ok('moved days: the same event, one number up', (select w ->> 'uid' = v ->> 'uid' and (w ->> 'sequence')::int = 1 and w ->> 'end' = (app.toronto_today() + 9)::text from inv, pg_temp.mail('sg-ray@example.test', 'rental_changed') w));
update app.rent_request set status = 'cancelled', cancelled_at = now(), cancelled_by = 'renter' where id = test.id('sg:r');
select test.ok('cancelled: it comes off the calendar', (select w ->> 'method' = 'CANCEL' and w ->> 'uid' = v ->> 'uid' and (w ->> 'sequence')::int = 2 from inv, pg_temp.mail('sg-ray@example.test', 'renter_booking_cancelled') w));
select test.eq('once', pg_temp.mail('sg-ray@example.test', 'renter_refund_issued'), '{}'::jsonb);
select test.ok('the sender gets it with the email', exists (select 1 from jsonb_array_elements(app.api('outbox_due', '{"limit": 50}') -> 'rows') x where x -> 'invite' ->> 'method' = 'CANCEL') or exists (select 1 from app.notification_outbox where invite ->> 'method' = 'CANCEL' and status = 'queued'));
insert into app.rent_request (id, number, listing_id, renter_id, lister_id, start_date, end_date, start_at, end_at, hours, status, price_day_cents, subtotal_cents, total_cents)
  values (test.id('sg:h'), 'AJ-890002', test.id('sg:item'), test.id('sg:renter'), test.id('sg:lister'), app.toronto_today() + 20, app.toronto_today() + 20, (app.toronto_today() + 20 + time '10:00') at time zone 'America/Toronto', (app.toronto_today() + 20 + time '14:00') at time zone 'America/Toronto', 4, 'confirmed', 4000, 12000, 13000);
select test.ok('a rental of hours has its hours', (select not (w ->> 'all_day')::boolean and (w ->> 'end')::timestamptz - (w ->> 'start')::timestamptz = interval '4 hours' from pg_temp.mail('sg-ray@example.test', 'renter_payment_receipt', test.id('sg:h')) w));
update app.setting set value = 'false' where key = 'calendar_invites_on';
select test.eq('switched off: no invite', pg_temp.mail('sg-lou@example.test', 'lister_booking_confirmed', test.id('sg:h')), '{}'::jsonb);
update app.setting set value = 'true' where key = 'calendar_invites_on';
select test.ok('the log is closed to browsers', not has_table_privilege('authenticated', 'app.calendar_invite', 'select') and not has_table_privilege('anon', 'app.calendar_invite', 'select'));

-- ---- serial numbers
select code as c1 from app.listing_unit where listing_id = test.id('sg:item') and n = 1 \gset
select code as c2 from app.listing_unit where listing_id = test.id('sg:item') and n = 2 \gset
create function pg_temp.unit(p_who text, p_code text, p_serial text) returns jsonb language sql as $$ select app.api('unit_serial_set', jsonb_build_object('account_id', test.id(p_who), 'code', p_code, 'serial', p_serial, 'read', 'camera')) $$;
select test.eq('kept in capitals, as it is printed', pg_temp.unit('sg:lister', :'c1', '  ab-12  34 ') ->> 'serial', 'AB-12 34');
select test.throws('not on the item of somebody else', format($$select pg_temp.unit('sg:other', %L, 'AB1234')$$, :'c1'), 'one of your own');
select test.throws('words are no serial number', format($$select pg_temp.unit('sg:lister', %L, 'call me: now!')$$, :'c1'), '3 to 40');
select test.ok('the lister sees it on the labels page', exists (select 1 from jsonb_array_elements(app.api('units_mine', jsonb_build_object('account_id', test.id('sg:lister')))) x where x ->> 'serial' = 'AB-12 34' and x ->> 'serial_read' = 'camera'));
create function pg_temp.scan(p_who text, p_stage text, p_serial text) returns jsonb language sql as $$ select app.api('handover_serial_set', jsonb_build_object('account_id', test.id(p_who), 'id', test.id('sg:h'), 'stage', p_stage, 'serial', p_serial, 'read', 'typed')) $$;
select test.eq('the same number with other dashes is the same', pg_temp.scan('sg:renter', 'pickup', 'ab1234') ->> 'same', 'true');
select test.eq('another number is said, not stopped', pg_temp.scan('sg:lister', 'pickup', 'ZZ9999') ->> 'same', 'false');
select test.ok('it never tells the renter which number the lister saved', pg_temp.scan('sg:renter', 'pickup', 'QQ0000')::text !~ 'AB-12');
select test.throws('somebody else cannot write it', $$select pg_temp.scan('sg:other', 'pickup', 'AB1234')$$, 'not found');
select pg_temp.unit('sg:lister', :'c1', '');
update app.rent_request set status = 'active' where id = test.id('sg:h');
select test.eq('at the return the number of the pickup counts too', pg_temp.scan('sg:lister', 'return', 'zz-9999') ->> 'same', 'true');
select test.ok('it stays in the check', exists (select 1 from app.handover h where h.request_id = test.id('sg:h') and h.stage = 'return' and app.handover_json(h) ->> 'serial' = 'ZZ-9999'));
update app.handover set completed_at = now() where request_id = test.id('sg:h') and stage = 'return';
select test.throws('a finished check does not change', $$select pg_temp.scan('sg:lister', 'return', 'AA1111')$$, 'complete');

-- ---- the summaries of staff
create temp table off as select id from app.staff where active;
update app.staff set active = false where active;
insert into app.staff (id, email, name, role, active) select test.id('sg:' || r), 'sg-' || r || '@example.test', initcap(left(r, 3)) || ' Team', r, true from unnest(array['admin', 'support', 'trust_safety', 'finance', 'marketing']) r;
update app.setting set value = '8' where key = 'digest_hour';
update app.rent_request set created_at = pg_temp.at(0, '09:00') where id = test.id('sg:h');
insert into app.lead (name, email, source, form, created_at) values ('Ann', 'sg-ann@example.test', 'website', 'contact', pg_temp.at(0, '10:00'));
select test.ok('both are off on release', not app.setting_bool('staff_evening_digest_on') and not app.setting_bool('staff_weekly_digest_on'));
select test.eq('so nobody gets one', app.staff_digests_due(pg_temp.at(0, '18:05')), '[]'::jsonb);
update app.setting set value = 'true' where key in ('staff_evening_digest_on', 'staff_weekly_digest_on');
select test.eq('not before its hour', app.staff_digests_due(pg_temp.at(1, '15:00')), '[]'::jsonb);
create temp table eve as select x from jsonb_array_elements(app.staff_digests_due(pg_temp.at(0, '18:05'))) x;
select test.ok('in the evening each role with something to hear gets one', (select count(*) >= 3 and bool_and(x ->> 'code' = 'staff_evening_digest') and bool_or(x #>> '{to,0}' = 'sg-marketing@example.test') from eve));
select test.ok('with its own lines: marketing hears of leads and no refunds', (select x #> '{data,lines}' @> '[{"key": "leads", "n": 1}]' and x::text !~ 'refunds' from eve where x #>> '{data,role}' = 'marketing'));
select test.ok('numbers only: no name and no address of a customer', not exists (select 1 from eve where x::text ~ 'sg-ann|sg-ray|Renter'));
select test.eq('once a day', app.staff_digests_due(pg_temp.at(0, '18:40')), '[]'::jsonb);
create temp table wk as select x from jsonb_array_elements(app.staff_digests_due(pg_temp.at(7, '08:10'))) x;
select test.ok('on Monday morning the week, next to the week before', (select count(*) >= 3 and bool_and(x ->> 'code' = 'staff_weekly_digest') from wk) and (select x #> '{data,lines}' @> '[{"key": "leads", "n": 1, "before": 0}]' from wk where x #>> '{data,role}' = 'marketing'));
select test.eq('and not on a Tuesday', app.staff_digests_due(pg_temp.at(8, '08:10')), '[]'::jsonb);
select test.ok('every role has lines, and each has words', (select bool_and(cardinality(app.staff_digest_keys(r, w)) > 0) from unnest(array['admin', 'support', 'trust_safety', 'finance', 'marketing']) r, unnest(array[true, false]) w));
update app.setting set value = 'false' where key in ('staff_evening_digest_on', 'staff_weekly_digest_on');
update app.staff set active = false where email like 'sg-%';
update app.staff set active = true where id in (select id from off);
