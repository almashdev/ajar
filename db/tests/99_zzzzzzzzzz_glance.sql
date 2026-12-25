-- 0168 (REQ-120): the phone that shows a person's widget and card is the signed-in person's; the facts are ids, numbers, states,
-- days and counts; a card is given once; a change is looked at on the next minute; a phone that changes hands keeps nothing.
select test.suite('glance');
create function pg_temp.d() returns date language sql as $$ select (now() at time zone 'America/Toronto')::date $$;
create function pg_temp.open(p_key text, p_id uuid, p_token text, p_start text default repeat('ab', 32)) returns jsonb language sql as $$
  select app.api('glance_open', jsonb_build_object(p_key, p_id, 'token', p_token, 'platform', 'ios', 'app', '1.1.0', 'start', p_start, 'draws', true, 'who', 'staff:' || gen_random_uuid())) $$;
create function pg_temp.due() returns bigint language sql as $$ select count(*) from jsonb_array_elements(app.api('glance_due', '{"limit": 100}')) x where x ->> 'token' ~ '^glance-' $$;
select test.mk_account('Glenda') as gl, test.mk_account('Rory') as ro, test.mk_staff('Glance Tess', 'trust_safety') as ts \gset
select test.mk_listing(:'gl', 'Glance tent') as lst \gset
insert into app.rent_request (listing_id, renter_id, lister_id, start_date, end_date, status, price_day_cents, subtotal_cents)
  values (:'lst', :'ro', :'gl', pg_temp.d(), pg_temp.d() + 2, 'confirmed', 6000, 18000) returning id as rq, number as nr \gset

select test.throws('nobody signed in, nothing to see', $$select app.api('glance_open', '{"token": "glance-nobody-aaaaaaaaaaaaaaa"}')$$, 'Sign in');
select pg_temp.open('account_id', :'ro', 'glance-renter-aaaaaaaaaaaaaaaa') as o \gset
select test.eq('the renter sees their pickup, with the number and no more', (:'o'::jsonb #> '{facts,rentals}'), jsonb_build_array(jsonb_build_object('pic', null, 'id', :'rq', 'number', :'nr', 'status', 'confirmed', 'handoff', (select handoff from app.rent_request where id = :'rq'), 'side', 'renter', 'day', pg_temp.d(), 'at', null)));
select test.eq('whose phone it is comes from the sign-in, never from the phone', (select who from app.glance_phone where token = 'glance-renter-aaaaaaaaaaaaaaaa'), 'member:' || :'ro');
select test.eq('the lister sees the same rental from their side', pg_temp.open('account_id', :'gl', 'glance-lister-aaaaaaaaaaaaaaaa') #>> '{facts,rentals,0,side}', 'lister');
select test.eq('the team sees counts', (pg_temp.open('staff_id', :'ts', 'glance-staff-aaaaaaaaaaaaaaaaa') #>> '{facts,role}'), 'trust_safety');
select test.ok('and a team phone is never sent a card', (select start_token is null from app.glance_phone where token = 'glance-staff-aaaaaaaaaaaaaaaaa'));

select test.eq('the minute tick looks at both phones', pg_temp.due(), 2::bigint);
select test.eq('and not again at once', pg_temp.due(), 0::bigint);
select app.api('glance_result', jsonb_build_object('results', jsonb_build_array(jsonb_build_object('token', 'glance-renter-aaaaaaaaaaaaaaaa', 'event', 'start', 'key', 'pickup:' || :'rq', 'hash', 'h', 'outcome', 'sent'))));
update app.rent_request set status = 'active', picked_up_at = now() where id = :'rq';
select test.eq('picked up: both sides are looked at on the next minute', pg_temp.due(), 2::bigint);
select test.eq('now it is the return that counts', app.api('glance_facts', jsonb_build_object('who', 'member:' || :'ro')) #>> '{rentals,0,day}', (pg_temp.d() + 2)::text);
select app.api('glance_card', jsonb_build_object('account_id', :'gl', 'token', 'glance-renter-aaaaaaaaaaaaaaaa', 'over', 'swiped')) as other \gset
select test.eq('another person cannot speak for this phone', :'other'::jsonb ->> 'ok', 'false');
select app.api('glance_card', jsonb_build_object('account_id', :'ro', 'token', 'glance-renter-aaaaaaaaaaaaaaaa', 'over', 'swiped'));
select test.eq('swiped away, the card stays on the list of given ones', pg_temp.open('account_id', :'ro', 'glance-renter-aaaaaaaaaaaaaaaa') -> 'seen' ->> 0, 'pickup:' || :'rq');
update app.rent_request set status = 'returned', returned_at = now() where id = :'rq';
select test.eq('back: nothing left to show', app.api('glance_facts', jsonb_build_object('who', 'member:' || :'ro')) -> 'rentals', '[]'::jsonb);

-- a rental asked for: the lister has to answer, then the renter
insert into app.rent_request (listing_id, renter_id, lister_id, start_date, end_date, status, price_day_cents, subtotal_cents)
  values (:'lst', :'ro', :'gl', pg_temp.d() + 20, pg_temp.d() + 21, 'new', 6000, 12000) returning id as rq2 \gset
select test.eq('a new request waits for the lister only', (select jsonb_array_length(app.glance_facts('member:' || :'gl') -> 'asks') || ':' || jsonb_array_length(app.glance_facts('member:' || :'ro') -> 'asks')), '1:0');
update app.rent_request set status = 'accepted' where id = :'rq2';
select test.eq('accepted, it waits for the renter', (select jsonb_array_length(app.glance_facts('member:' || :'gl') -> 'asks') || ':' || jsonb_array_length(app.glance_facts('member:' || :'ro') -> 'asks')), '0:1');

-- the phone changes hands, and signing out everywhere
select app.api('push_register', jsonb_build_object('account_id', :'ro', 'platform', 'ios', 'token', 'glance-renter-aaaaaaaaaaaaaaaa'));
select app.push_notify(:'ro', null, 'account', 'For Rory only', '', '/account', 'x');
select app.api('push_register', jsonb_build_object('account_id', :'ro', 'platform', 'ios', 'token', 'glance-renter-aaaaaaaaaaaaaaaa'));
select test.eq('the same person again: the alert still waits', (select count(*) from app.push_outbox o join app.push_device d on d.id = o.device_id where d.token = 'glance-renter-aaaaaaaaaaaaaaaa' and o.status = 'queued'), 1::bigint);
select app.api('push_register', jsonb_build_object('account_id', :'gl', 'platform', 'ios', 'token', 'glance-renter-aaaaaaaaaaaaaaaa'));
select test.eq('another person signs in on it: alerts of the one before are gone', (select count(*) from app.push_outbox o join app.push_device d on d.id = o.device_id where d.token = 'glance-renter-aaaaaaaaaaaaaaaa'), 0::bigint);
select pg_temp.open('account_id', :'gl', 'glance-renter-aaaaaaaaaaaaaaaa');
select test.eq('and so are the cards', (select count(*) from app.glance_card where token = 'glance-renter-aaaaaaaaaaaaaaaa'), 0::bigint);
insert into app.account_session (token_hash, account_id, expires_at) values (repeat('c1', 32), :'gl', now() + interval '1 day'), (repeat('c2', 32), :'gl', now() + interval '1 day');
delete from app.account_session where token_hash = repeat('c1', 32);
select test.eq('signed out on one device: the phones stay', (select count(*) from app.glance_phone where who = 'member:' || :'gl'), 2::bigint);
delete from app.account_session where account_id = :'gl';
select test.eq('signed out everywhere: no phone keeps the cards', (select count(*) from app.glance_phone where who = 'member:' || :'gl'), 0::bigint);
select app.api('glance_forget', '{"token": "glance-renter-aaaaaaaaaaaaaaaa"}');
select test.eq('nobody is signed in on a phone: no alert goes to it', (select count(*) from app.push_device where token = 'glance-renter-aaaaaaaaaaaaaaaa'), 0::bigint);
update app.account set suspended_at = now() where id = :'ro';
select test.eq('a suspended person has nothing to show', app.glance_facts('member:' || :'ro') -> 'asks', '[]'::jsonb);
-- a team member: the sign-in runs out, the hub signs them out, they leave the team
select app.api('push_register', jsonb_build_object('staff_id', :'ts', 'platform', 'ios', 'token', 'glance-team-bbbbbbbbbbbbbbbb'));
select app.api('glance_forget', '{"token": "glance-team-bbbbbbbbbbbbbbbb", "expired": true}');
select test.eq('the sign-in of a team member ran out: alerts go on', (select count(*) from app.push_device where token = 'glance-team-bbbbbbbbbbbbbbbb'), 1::bigint);
select app.api('int_revoke', jsonb_build_object('staff_id', :'ts'));
select test.eq('signed out by the hub: no alert goes to their phone', (select count(*) from app.push_device where staff_id = :'ts'), 0::bigint);
select test.eq('and no phone keeps their numbers', (select count(*) from app.glance_phone where who = 'staff:' || :'ts'), 0::bigint);
select app.api('push_register', jsonb_build_object('staff_id', :'ts', 'platform', 'ios', 'token', 'glance-team-bbbbbbbbbbbbbbbb'));
update app.staff set active = false where id = :'ts';
select test.eq('left the team: the same', (select count(*) from app.push_device where staff_id = :'ts'), 0::bigint);
select test.eq('nor does someone who left the team', app.glance_facts('staff:' || :'ts') ->> 'kind', 'none');
select pg_temp.open('account_id', :'gl', 'glance-many-' || lpad(i::text, 20, '0')) from generate_series(1, 12) i;
select test.eq('ten phones a person', (select count(*) from app.glance_phone where who = 'member:' || :'gl'), 10::bigint);
