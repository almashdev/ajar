-- 0090 parity desks: unanswered, messages, live, deposits.
select test.suite('parity_desks');
update app.setting set value = 'false' where key in ('require_lister_approval', 'id_check_on', 'payout_auto');
select app.api('account_register', '{"email": "pdlister@example.test", "name": "Pia Lister", "password_hash": "x"}') ->> 'id' as l \gset
select app.api('account_register', '{"email": "pdrenter@example.test", "name": "Rob Renter", "password_hash": "x"}') ->> 'id' as r \gset
update app.account set email_verified_at = now(), lister_status = 'approved' where id in (:'l', :'r');
select (app.api('listing_start', jsonb_build_object('account_id', :'l')) ->> 'id') as li \gset
select app.api('listing_save', jsonb_build_object('account_id', :'l', 'id', :'li', 'fields', jsonb_build_object('title', 'Desk test ladder', 'category_id', 'tools', 'place_id', 'toronto', 'condition', 'good', 'price_day', '50',
  'description', 'Clean, checked after every rental and ready to go. Pickup near the subway.')));
update app.listing set status = 'published', published_at = now() where id = :'li';
select test.mk_staff('PdAdm', 'admin') as adm \gset
select test.mk_staff('PdSup', 'support') as sup \gset
select test.mk_staff('PdMkt', 'marketing') as mkt \gset

insert into app.rent_request (number, listing_id, renter_id, lister_id, start_date, end_date, status, price_day_cents, subtotal_cents, total_cents, deposit_cents)
  values ('AJ-PD-1', :'li', :'r', :'l', current_date + 5, current_date + 6, 'new', 5000, 10000, 12000, 10000) returning id as q1 \gset
select test.ok('a new request nobody answered is unanswered', app.door(:'sup', 'aal2', 'staff_read', 'unanswered')::text like '%AJ-PD-1%');
insert into app.rent_request_message (request_id, from_role, body, at) values (:'q1', 'renter', 'Is it still free that weekend?', now() - interval '3 hours');
select test.ok('the message shows in the inbox as needing a reply', (select (j ->> 'needs_reply')::boolean from jsonb_array_elements(app.door(:'sup', 'aal2', 'staff_read', 'messages')) j where j ->> 'number' = 'AJ-PD-1'));
insert into app.rent_request_message (request_id, from_role, body, staff_only, at) values (:'q1', 'staff', 'A private note.', true, now());
select test.ok('a private staff note is not the last message', (select j ->> 'last_body' from jsonb_array_elements(app.door(:'sup', 'aal2', 'staff_read', 'messages')) j where j ->> 'number' = 'AJ-PD-1') = 'Is it still free that weekend?');
insert into app.rent_request_message (request_id, from_role, body, at) values (:'q1', 'staff', 'Yes, it is free.', now());
select test.ok('after a staff answer it no longer needs a reply', not (select (j ->> 'needs_reply')::boolean from jsonb_array_elements(app.door(:'sup', 'aal2', 'staff_read', 'messages')) j where j ->> 'number' = 'AJ-PD-1'));
update app.rent_request set status = 'accepted', answered_at = now() where id = :'q1';
select test.ok('an answered request leaves the unanswered list', app.door(:'sup', 'aal2', 'staff_read', 'unanswered')::text not like '%AJ-PD-1%');
insert into app.lead (source, message) values ('contact form', 'Do you rent trailers?');
select test.ok('a new lead nobody owns is unanswered', app.door(:'sup', 'aal2', 'staff_read', 'unanswered')::text like '%contact form%');

insert into app.rent_request (number, listing_id, renter_id, lister_id, start_date, end_date, status, price_day_cents, subtotal_cents, total_cents, deposit_cents)
  values ('AJ-PD-2', :'li', :'r', :'l', (now() at time zone 'America/Toronto')::date - 2, (now() at time zone 'America/Toronto')::date - 1, 'active', 5000, 10000, 12000, 10000),
         ('AJ-PD-3', :'li', :'r', :'l', (now() at time zone 'America/Toronto')::date, (now() at time zone 'America/Toronto')::date + 1, 'confirmed', 5000, 10000, 12000, 10000);
select test.ok('an active rental past its last day is late', app.door(:'sup', 'aal2', 'staff_read', 'live') -> 'late' @> '[{"number":"AJ-PD-2"}]'::jsonb);
select test.ok('a confirmed rental starting today is a pickup', app.door(:'sup', 'aal2', 'staff_read', 'live') -> 'pickups' @> '[{"number":"AJ-PD-3"}]'::jsonb);

insert into app.payment (reference, party_id, kind, status, amount_cents, intent_id) values ('AJ-PD-2', :'r', 'hold', 'authorized', 10000, 'pi_pd_hold') returning id as hold \gset
update app.rent_request set deposit_payment_id = :'hold' where number = 'AJ-PD-2';
select test.ok('a held deposit is on the deposits desk, not ready while the rental is active', (select not (j ->> 'ready')::boolean from jsonb_array_elements(app.door(:'adm', 'aal2', 'staff_read', 'deposits')) j where j ->> 'number' = 'AJ-PD-2'));
update app.rent_request set status = 'returned' where number = 'AJ-PD-2';
select test.ok('after the return it is ready to release', (select (j ->> 'ready')::boolean from jsonb_array_elements(app.door(:'adm', 'aal2', 'staff_read', 'deposits')) j where j ->> 'number' = 'AJ-PD-2'));
update app.rent_request set deposit_released_at = now() where number = 'AJ-PD-2';
select test.ok('a released deposit leaves the desk', app.door(:'adm', 'aal2', 'staff_read', 'deposits')::text not like '%AJ-PD-2%');
select test.throws('a stranger cannot read a desk', $$select app.door('00000000-0000-0000-0000-00000000dead', 'aal2', 'staff_read', 'live')$$);
select test.eq('the hub can open all four desks', (select count(*) from app.hub_door_allow where call = 'staff_read' and name in ('unanswered', 'messages', 'live', 'deposits')), 4::bigint);
