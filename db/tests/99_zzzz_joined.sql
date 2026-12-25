-- 0138: roles of the joined desks, the renter's pickup address, phone alerts, book pages out of search.
select test.suite('joined');
select test.eq('every staff name at the door has roles or is Admin only by choice', (select count(*) from (values ('etransfers'), ('gift_cards'), ('lead_email'), ('shop_note_do'), ('wanted_close'), ('item_pages'), ('page_refresh')) v(n) where not exists (select 1 from app.door_role d where d.name = v.n)), 0::bigint);
select test.eq('Finance records an e-Transfer, Support does not', (select roles::text from app.door_role where name = 'etransfer_record'), '{finance}');

select app.api('account_register', '{"email": "jnl@example.test", "name": "Jn Lister", "password_hash": "x"}') ->> 'id' as l \gset
select app.api('account_register', '{"email": "jnr@example.test", "name": "Jn Renter", "password_hash": "x"}') ->> 'id' as r \gset
insert into app.listing (account_id, title, category_id, place_id, price_day_cents, status, published_at, slug, pickup_address, pickup_postal, description)
  values (:'l', 'Joined tent', 'tools', 'toronto', 3000, 'published', now(), 'joined-tent-1', '9 Sample Road', 'M5V 1A1', 'A tent.') returning id as lid \gset
insert into app.rent_request (listing_id, lister_id, renter_id, start_date, end_date, price_day_cents, subtotal_cents, total_cents, handoff) values (:'lid', :'l', :'r', current_date + 5, current_date + 6, 3000, 3000, 3000, 'pickup') returning id as q \gset
select test.ok('before booking the renter does not see the address', (app.api('request_view', jsonb_build_object('id', :'q', 'account_id', :'r')) #>> '{pickup,address}') is null);
insert into app.push_device (account_id, platform, token) values (:'r', 'android', repeat('joined-token-1', 12));
update app.rent_request set status = 'needs_info' where id = :'q';
select test.eq('a question reaches the renter''s phone', (select count(*) from app.push_outbox where payload ->> 'title' = 'The lister has a question'), 1::bigint);
update app.rent_request set status = 'offered' where id = :'q';
select test.eq('so does an offer', (select count(*) from app.push_outbox where payload ->> 'title' = 'You have an offer'), 1::bigint);
update app.rent_request set status = 'confirmed' where id = :'q';
select test.eq('once booked the renter sees where to pick it up', app.api('request_view', jsonb_build_object('id', :'q', 'account_id', :'r')) #>> '{pickup,address}', '9 Sample Road');
select test.ok('the lister gets no such field', (app.api('request_view', jsonb_build_object('id', :'q', 'account_id', :'l')) #>> '{pickup,address}') is null);

insert into app.seo_item (slug, name, category_id, kind, facts) values ('joined-book', 'Joined book', 'tools', 'book', '{"author": "A", "subject": ["a", "b", "c", "d", "e", "f"]}');
select test.eq('a book page counts no facts, so it stays out of search', (select app.seo_fact_count(i) from app.seo_item i where slug = 'joined-book'), 0);
delete from app.seo_item where slug = 'joined-book';
