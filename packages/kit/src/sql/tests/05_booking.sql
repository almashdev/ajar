-- kit booking core: request, one offer per request, booked when accepted, conflicts, expiry to a lead.
select test.suite('kit booking');
select test.mk_staff('BookAnn'), test.mk_staff('BookBob');
create temp table bv (k text primary key, v text);
grant all on bv to public;
set role service_role;
select test.throws('the server role cannot write a booking directly', $$insert into app.booking (resource_id, starts_at, ends_at, amount_cents) values (gen_random_uuid(), now(), now() + interval '1 hour', 0)$$, 'permission denied');
reset role;

select test.throws('a request needs a way to answer', $$select app.booking_request_create(jsonb_build_object('resource_id', test.id('res:1'), 'starts_at', now() + interval '1 day', 'ends_at', now() + interval '2 days'))$$, 'email or a phone');
select test.throws('the end is after the start', $$select app.booking_request_create(jsonb_build_object('resource_id', test.id('res:1'), 'contact_email', 'a@example.test', 'starts_at', now() + interval '2 days', 'ends_at', now() + interval '1 day'))$$, 'after the start');
select test.throws('not in the past', $$select app.booking_request_create(jsonb_build_object('resource_id', test.id('res:1'), 'contact_email', 'a@example.test', 'starts_at', now() - interval '2 days', 'ends_at', now() + interval '1 day'))$$, 'has passed');
insert into bv select 'r1', app.booking_request_create(jsonb_build_object('resource_id', test.id('res:1'), 'contact_name', 'Pat', 'contact_email', 'Pat@Example.test', 'starts_at', date_trunc('day', now()) + interval '10 days', 'ends_at', date_trunc('day', now()) + interval '12 days')) ->> 'id';
select test.eq('a request is open, its email in lower case', (select status || ':' || contact_email from app.booking_request where id = (select v::uuid from bv where k = 'r1')), 'open:pat@example.test');

-- claims
select test.lives('a staff member claims it', $$select app.booking_request_claim(test.id('staff:BookAnn'), (select v::uuid from bv where k = 'r1'))$$);
select test.throws('a colleague cannot take it meanwhile', $$select app.booking_request_claim(test.id('staff:BookBob'), (select v::uuid from bv where k = 'r1'))$$, 'colleague');
select test.throws('nor send an offer on it', $$select app.booking_offer_send(test.id('staff:BookBob'), (select v::uuid from bv where k = 'r1'), '{"amount_cents": 100}')$$, 'colleague');

-- one offer per request
insert into bv select 'o1', app.booking_offer_send(test.id('staff:BookAnn'), (select v::uuid from bv where k = 'r1'), '{"amount_cents": 40000, "terms": {"deposit_cents": 5000}}') ->> 'id';
select test.eq('the request is offered', (select status from app.booking_request where id = (select v::uuid from bv where k = 'r1')), 'offered');
insert into bv select 'o2', app.booking_offer_send(test.id('staff:BookAnn'), (select v::uuid from bv where k = 'r1'), '{"amount_cents": 38000}') ->> 'id';
select test.eq('a changed offer replaces the last: one live offer, version 2',
  (select string_agg(version || ':' || status, ',' order by version) from app.booking_offer where request_id = (select v::uuid from bv where k = 'r1')), '1:superseded,2:sent');
select test.throws('the table itself refuses a second live offer', $$insert into app.booking_offer (request_id, version, created_by, amount_cents, starts_at, ends_at, expires_at)
  select request_id, 3, created_by, 1, starts_at, ends_at, expires_at from app.booking_offer where version = 2$$, 'booking_offer_one_live');

-- accepting
select test.throws('the replaced offer cannot be accepted', $$select app.booking_offer_accept((select v::uuid from bv where k = 'o1'), 1)$$, 'has changed');
select test.throws('nor the new one as an older version', $$select app.booking_offer_accept((select v::uuid from bv where k = 'o2'), 1)$$, 'has changed');
insert into bv select 'b1', app.booking_offer_accept((select v::uuid from bv where k = 'o2'), 2) ->> 'booking_id';
select test.eq('booked the moment it is accepted, at the offer''s price',
  (select b.status || ':' || b.amount_cents || ':' || q.status || ':' || o.status from app.booking b join app.booking_request q on q.id = b.request_id join app.booking_offer o on o.id = b.offer_id where b.id = (select v::uuid from bv where k = 'b1')), 'booked:38000:booked:accepted');
select test.eq('accepting again is the same booking', app.booking_offer_accept((select v::uuid from bv where k = 'o2'), 2) ->> 'booking_id', (select v from bv where k = 'b1'));
select test.throws('a booked request takes no new offer', $$select app.booking_offer_send(test.id('staff:BookAnn'), (select v::uuid from bv where k = 'r1'), '{"amount_cents": 1}')$$, 'closed');

-- conflicts
insert into bv select 'r2', app.booking_request_create(jsonb_build_object('resource_id', test.id('res:1'), 'contact_phone', '+14165550100', 'starts_at', date_trunc('day', now()) + interval '11 days', 'ends_at', date_trunc('day', now()) + interval '13 days'));
select test.eq('a request for a taken time is kept and says what it conflicts with', (select jsonb_array_length(v::jsonb -> 'conflicts') from bv where k = 'r2'), 1);
select test.throws('no offer for a taken time', $$select app.booking_offer_send(test.id('staff:BookBob'), (select (v::jsonb ->> 'id')::uuid from bv where k = 'r2'), '{"amount_cents": 100}')$$, 'already booked');
select test.lives('another time may be offered', $$select app.booking_offer_send(test.id('staff:BookBob'), (select (v::jsonb ->> 'id')::uuid from bv where k = 'r2'), jsonb_build_object('amount_cents', 100,
  'starts_at', date_trunc('day', now()) + interval '12 days', 'ends_at', date_trunc('day', now()) + interval '13 days'))$$);
select test.eq('back to back is not a conflict', jsonb_array_length(app.booking_conflicts(test.id('res:1'), date_trunc('day', now()) + interval '12 days', date_trunc('day', now()) + interval '13 days')), 0);
-- the time is taken between the offer and the acceptance
select test.lives('staff block that time meanwhile', $$select app.booking_create(test.id('staff:BookAnn'), jsonb_build_object('resource_id', test.id('res:1'), 'placeholder', true,
  'starts_at', date_trunc('day', now()) + interval '12 days 6 hours', 'ends_at', date_trunc('day', now()) + interval '12 days 8 hours'))$$);
select test.throws('the customer cannot accept into a taken time', $$select app.booking_offer_accept((select id from app.booking_offer where request_id = (select (v::jsonb ->> 'id')::uuid from bv where k = 'r2') and status = 'sent'), 1)$$, 'already booked');
select test.eq('the refused acceptance left the offer open and no booking', (select o.status || ':' || (select count(*) from app.booking b where b.offer_id = o.id) from app.booking_offer o where o.request_id = (select (v::jsonb ->> 'id')::uuid from bv where k = 'r2')), 'sent:0');
select test.throws('a booking cannot be moved onto another', $$select app.booking_move(test.id('staff:BookAnn'), (select v::uuid from bv where k = 'b1'), jsonb_build_object('ends_at', date_trunc('day', now()) + interval '12 days 7 hours'))$$, 'already booked');
select test.lives('another resource is free', $$select app.booking_move(test.id('staff:BookAnn'), (select v::uuid from bv where k = 'b1'), jsonb_build_object('resource_id', test.id('res:2')))$$);
select test.lives('a cancelled booking frees its time', $$select app.booking_cancel(test.id('staff:BookAnn'), (select id from app.booking where status = 'placeholder'), 'repair done')$$);
select test.lives('and the customer can then accept', $$select app.booking_offer_accept((select id from app.booking_offer where request_id = (select (v::jsonb ->> 'id')::uuid from bv where k = 'r2') and status = 'sent'), 1)$$);
select test.throws('the table refuses an overlap whatever writes it', $$insert into app.booking (resource_id, starts_at, ends_at, amount_cents)
  select resource_id, starts_at + interval '1 hour', ends_at + interval '1 hour', 0 from app.booking where status = 'booked' limit 1$$, 'already booked');

-- expiry: the offer runs out, the request expires and becomes a lead once
insert into bv select 'r3', app.booking_request_create(jsonb_build_object('resource_id', test.id('res:3'), 'contact_name', 'Lee', 'contact_email', 'lee@example.test', 'starts_at', now() + interval '20 days', 'ends_at', now() + interval '21 days')) ->> 'id';
insert into bv select 'o3', app.booking_offer_send(test.id('staff:BookAnn'), (select v::uuid from bv where k = 'r3'), '{"amount_cents": 9000, "expires_in": "-1 minute"}') ->> 'id';
select test.throws('an offer past its time cannot be accepted', $$select app.booking_offer_accept((select v::uuid from bv where k = 'o3'), 1)$$, 'expired');
select test.eq('the tick expires it', app.booking_expire(), 1);
select test.eq('offer and request are expired', (select o.status || ':' || q.status || ':' || q.closed_reason from app.booking_offer o join app.booking_request q on q.id = o.request_id where o.id = (select v::uuid from bv where k = 'o3')), 'expired:expired:offer expired');
select test.eq('the expired request became a lead for sales', (select l.email || ':' || l.source from app.lead l join app.booking_request q on q.lead_id = l.id where q.id = (select v::uuid from bv where k = 'r3')), 'lee@example.test:expired_offer');
select test.eq('the tick again does nothing', app.booking_expire(), 0);
select test.lives('a new offer reopens an expired request', $$select app.booking_offer_send(test.id('staff:BookBob'), (select v::uuid from bv where k = 'r3'), '{"amount_cents": 8000}')$$);
select test.eq('reopened, version 2', (select q.status || ':' || (select max(version) from app.booking_offer o where o.request_id = q.id) from app.booking_request q where q.id = (select v::uuid from bv where k = 'r3')), 'offered:2');
select test.lives('staff withdraw the offer and decline', $$select app.booking_offer_withdraw(test.id('staff:BookBob'), (select id from app.booking_offer where request_id = (select v::uuid from bv where k = 'r3') and status = 'sent'), true, 'not available')$$);
select test.eq('declined', (select status from app.booking_request where id = (select v::uuid from bv where k = 'r3')), 'declined');
select test.eq('no second lead for the same request', (select count(*) from app.lead where source = 'expired_offer'), 1::bigint);
