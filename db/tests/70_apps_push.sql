-- R1A: phone alerts and the account deletion request of the store apps.
select test.suite('apps and push');
-- the suite runs at any hour: the night rule for phone alerts (0229) has its own test
update app.setting set value = '0' where key in ('push_night_from', 'push_night_until');
select app.api('account_register', '{"email": "pushlister@example.test", "name": "Lina Lister", "password_hash": "x"}') ->> 'id' as lister \gset
select app.api('account_register', '{"email": "pushrenter@example.test", "name": "Rami Renter", "password_hash": "x"}') ->> 'id' as renter \gset
update app.account set email_verified_at = now(), lister_status = 'approved' where id in (:'lister', :'renter');
select test.mk_staff('Tess', 'trust_safety') as tess \gset
select test.mk_staff('Suki', 'support') as suki \gset

select test.throws('a phone registers only for a signed-in person', $$select app.api('push_register', '{"platform": "ios", "token": "tok-ios-aaaaaaaaaaaaaaaaaaaa"}')$$, 'Sign in');
select test.throws('only iPhone and Android register', format($$select app.api('push_register', '{"account_id": "%s", "platform": "web", "token": "tok-web-aaaaaaaaaaaaaaaaaaaa"}')$$, :'lister'), 'could not be set up');
select app.api('push_register', jsonb_build_object('account_id', :'lister', 'platform', 'ios', 'token', 'tok-lister-ios-aaaaaaaaaaaa', 'device', 'iPhone'));
select app.api('push_register', jsonb_build_object('account_id', :'renter', 'platform', 'android', 'token', 'tok-renter-and-aaaaaaaaaaaa', 'device', 'Android phone'));
select app.api('push_register', jsonb_build_object('staff_id', :'suki', 'platform', 'ios', 'token', 'tok-staff-ios-aaaaaaaaaaaaa'));
select app.api('push_state', jsonb_build_object('account_id', :'lister', 'token', 'tok-lister-ios-aaaaaaaaaaaa')) as st \gset
select test.ok('the state names this phone, the customer topics and every topic on by default', (:'st'::jsonb ->> 'this_device')::boolean and jsonb_array_length(:'st'::jsonb -> 'all') = 10 and jsonb_array_length(:'st'::jsonb -> 'topics') = 10 and :'st'::jsonb ->> 'role' = 'customer');
select test.eq('staff have their own topics', app.api('push_state', jsonb_build_object('staff_id', :'suki')) -> 'all', '["requests", "leads", "alerts", "visitors"]'::jsonb);

-- a rent request alerts the lister; the answer alerts the renter
select app.api('listing_start', jsonb_build_object('account_id', :'lister')) ->> 'id' as lst \gset
select app.api('listing_save', jsonb_build_object('account_id', :'lister', 'id', :'lst', 'fields', '{"title": "Party tent ten by twenty", "category_id": "party-events", "place_id": "toronto", "condition": "good", "price_day": "60", "description": "A white party tent with side walls, stakes and a carry bag, clean and complete."}'::jsonb));
insert into app.listing_photo (listing_id, storage_key, content_type, bytes) values (:'lst', 'listing/pushtest/a.jpg', 'image/jpeg', 1000);
update app.setting set value = 'false' where key = 'require_lister_approval';
select app.api('listing_submit', jsonb_build_object('account_id', :'lister', 'id', :'lst')) ->> 'slug' as slug \gset
select app.api('request_create', jsonb_build_object('slug', :'slug', 'account_id', :'renter', 'start', (current_date + 9)::text, 'end', (current_date + 10)::text, 'message', 'For a birthday. Call 416 555 0144')) as rq \gset
select test.eq('a rent request queues one alert for the lister''s phone', (select count(*) from app.push_outbox o join app.push_device d on d.id = o.device_id where d.account_id = :'lister' and o.topic = 'requests'), 1::bigint);
select test.ok('the alert opens the request and carries no contact details', (select o.payload ->> 'url' = '/account/requests/' || (:'rq'::jsonb ->> 'id') and o.payload::text !~ '416.?555|@' from app.push_outbox o join app.push_device d on d.id = o.device_id where d.account_id = :'lister' and o.topic = 'requests'));
select test.eq('the first message travels with the request: no second alert', (select count(*) from app.push_outbox o join app.push_device d on d.id = o.device_id where d.account_id = :'lister'), 1::bigint);
select app.api('request_answer', jsonb_build_object('account_id', :'lister', 'id', :'rq'::jsonb ->> 'id', 'action', 'accept'));
select test.eq('the answer alerts the renter', (select o.payload ->> 'title' from app.push_outbox o join app.push_device d on d.id = o.device_id where d.account_id = :'renter' and o.topic = 'offers'), 'Your request was accepted');
select app.door(:'suki', 'aal2', 'ops_do', 'request_confirm', jsonb_build_object('id', :'rq'::jsonb ->> 'id'));
select test.eq('a confirmed rental alerts both sides', (select count(*) from app.push_outbox where topic = 'bookings'), 2::bigint);

-- topics: a person's choice is kept; an alert for a topic that is off is not queued
select test.throws('topics come from the list', format($$select app.api('push_set_topics', '{"account_id": "%s", "topics": ["requests", "lottery"]}')$$, :'renter'), 'from the list');
select app.api('push_set_topics', jsonb_build_object('account_id', :'renter', 'topics', '["bookings"]'::jsonb));
select test.eq('a topic that is off queues nothing', app.push_notify(:'renter', null, 'messages', 'New message', 'x', '/account'), 0);
select test.eq('a topic that is on queues one', app.push_notify(:'renter', null, 'bookings', 'Confirmed', 'x', 'https://evil.example.test/x'), 1);
select test.eq('an address outside the site becomes the home page', (select payload ->> 'url' from app.push_outbox order by id desc limit 1), '/');

-- staff alerts reach staff phones
insert into app.alert (staff_id, code, tier, title, body, url, grp) values (:'suki', 'lead_unassigned', 'urgent', 'A new lead has no owner', 'Take it or assign it.', '/staff/leads', 'leads');
select test.ok('an urgent staff alert is queued as urgent for the staff phone', exists (select 1 from app.push_outbox o join app.push_device d on d.id = o.device_id where d.staff_id = :'suki' and o.urgent and o.topic = 'alerts'));

-- the sender: due rows carry the token; outcomes are applied; a removed app loses its device
select app.api('push_due', '{"limit": 50}') as due \gset
select test.ok('due alerts carry the phone token and the payload', jsonb_array_length(:'due'::jsonb -> 'rows') >= 5 and :'due'::jsonb #>> '{rows,0,token}' is not null and :'due'::jsonb #>> '{rows,0,payload,title}' is not null);
select test.eq('rows handed out are not handed out again at once', jsonb_array_length(app.api('push_due', '{"limit": 50}') -> 'rows'), 0);
select app.api('push_result', jsonb_build_object('results', (select jsonb_agg(jsonb_build_object('id', r ->> 'id', 'outcome', case when r ->> 'token' like 'tok-renter%' then 'gone' else 'sent' end)) from jsonb_array_elements(:'due'::jsonb -> 'rows') r)));
select test.ok('sent alerts are marked and the phone remembers', (select count(*) from app.push_outbox where status = 'sent') >= 2 and (select last_sent_at is not null from app.push_device where account_id = :'lister'));
select test.eq('a phone whose app was removed is forgotten', (select count(*) from app.push_device where account_id = :'renter'), 0::bigint);
select test.eq('turning alerts off removes the phone', (app.api('push_unregister', jsonb_build_object('account_id', :'lister', 'token', 'tok-lister-ios-aaaaaaaaaaaa')) ->> 'n')::integer, 1);
select test.eq('another person cannot remove a phone that is not theirs', (app.api('push_unregister', jsonb_build_object('account_id', :'lister', 'token', 'tok-staff-ios-aaaaaaaaaaaaa')) ->> 'n')::integer, 0);

-- account deletion asked from the app
select app.api('account_deletion_request', jsonb_build_object('account_id', :'renter', 'reason', 'Moving away, write me at rami@example.test')) as dr \gset
select test.ok('the request is recorded once, with a to-do for the team', (:'dr'::jsonb ->> 'new')::boolean and exists (select 1 from app.todo where subject = 'deletion:' || :'renter' and done_at is null) and (select reason from app.account_deletion_request where account_id = :'renter') like '%[hidden]%');
select test.ok('asking twice is still one request', not (app.api('account_deletion_request', jsonb_build_object('account_id', :'renter')) ->> 'new')::boolean and (select count(*) from app.account_deletion_request where account_id = :'renter') = 1);
select test.ok('the state shows the request and the open rental', (app.api('account_deletion_state', jsonb_build_object('account_id', :'renter')) ->> 'requested_at') is not null and (app.api('account_deletion_state', jsonb_build_object('account_id', :'renter')) ->> 'open_rentals')::integer = 1);
select app.api('account_deletion_withdraw', jsonb_build_object('account_id', :'renter'));
select test.ok('taking it back closes the to-do', (app.api('account_deletion_state', jsonb_build_object('account_id', :'renter')) ->> 'requested_at') is null and not exists (select 1 from app.todo where subject = 'deletion:' || :'renter' and done_at is null));
set role service_role;
select test.eq('the server role cannot read phone tokens directly', test.visible('select 1 from app.push_device'), -1::bigint);
reset role;
