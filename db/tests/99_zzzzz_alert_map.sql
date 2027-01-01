-- almash REQ-120 (0150): every notice to a member has a decided phone alert, and a tap opens the page the notice names.
\set cat `cat emails/catalogue.json`
select test.suite('phone alert map');
create temp table am as select e ->> 'code' code from jsonb_array_elements((:'cat'::jsonb) -> 'emails') e where e ->> 'category' = 'transactional';
select test.eq('every notice to a member names its alert topic or why it has none (names any other)', (select string_agg(code, ', ') from am where code not in (select code from app.push_code)), null);
select test.eq('the map lists no notice that is gone (names any other)', (select string_agg(code, ', ') from app.push_code where code not in (select code from am)), null);
select test.eq('every topic is one the person can switch off (names any other)', (select string_agg(distinct topic, ', ') from app.push_code where topic <> all (app.push_topics_all(false))), null);
drop table am;
select app.api('account_register', '{"email": "alertmap@example.test", "name": "Mapp Renter", "password_hash": "x"}') ->> 'id' as who \gset
select app.api('push_register', jsonb_build_object('account_id', :'who', 'platform', 'ios', 'token', 'tok-alertmap-ios-aaaaaaaaaaaa'));
create function pg_temp.say(c text, l text) returns jsonb language sql as $$
  select app.api('notify', jsonb_build_object('rows', jsonb_build_array(jsonb_build_object('to', 'alertmap@example.test', 'code', c, 'subject', 'Subject of ' || c, 'note', 'Call 416 555 0144', 'html', '<p>x</p>', 'text', 'x', 'link', l)))) $$;
create function pg_temp.got(w uuid, c text) returns setof app.push_outbox language sql as $$ select o.* from app.push_outbox o join app.push_device d on d.id = o.device_id where d.account_id = w and o.payload ->> 'tag' = c $$;
select pg_temp.say('renter_refund_issued', '/account/requests/1');
select test.eq('a refund reaches the phone once and opens its page', (select string_agg(topic || ' ' || (payload ->> 'url'), ',') from pg_temp.got(:'who', 'renter_refund_issued')), 'money /account/requests/1');
select test.ok('the alert carries no phone number', (select payload::text !~ '555[ -]?01' from pg_temp.got(:'who', 'renter_refund_issued')));
select pg_temp.say('renter_payment_failed', '/account/requests/1');
select test.ok('a failed payment is urgent', (select urgent from pg_temp.got(:'who', 'renter_payment_failed')));
select pg_temp.say('account_password_reset', '/update-password');
select test.eq('a password link never goes to the lock screen', (select count(*) from pg_temp.got(:'who', 'account_password_reset')), 0::bigint);
select pg_temp.say('rent_request_accepted', '/account/requests/1');
select test.eq('an event with its own alert is not alerted twice', (select count(*) from pg_temp.got(:'who', 'rent_request_accepted')), 0::bigint);
select app.api('push_set_topics', jsonb_build_object('account_id', :'who', 'topics', '["bookings"]'::jsonb));
select pg_temp.say('renter_saved_price_drop', '/account/saved');
select test.eq('a topic that is off stays quiet', (select count(*) from pg_temp.got(:'who', 'renter_saved_price_drop')), 0::bigint);
select test.ok('a booking made at once never tells the lister to answer a request', pg_get_functiondef('app.push_on_request()'::regprocedure) like '%new.status <> ''new'' then return new%');
