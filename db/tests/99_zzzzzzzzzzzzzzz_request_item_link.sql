-- 0179: staff get the item's address only while the listing is on the site.
select test.suite('request item link');
select test.mk_account('Lina') as li, test.mk_account('Remy') as re \gset
select test.mk_listing(:'li', 'Link tent') as lst \gset
update app.listing set status = 'published' where id = :'lst';
insert into app.rent_request (listing_id, renter_id, lister_id, start_date, end_date, price_day_cents, subtotal_cents) values (:'lst', :'re', :'li', current_date + 5, current_date + 6, 6000, 12000) returning id as rq \gset
select test.eq('on the site: its address', (select app.request_staff_json(q) ->> 'slug' from app.rent_request q where q.id = :'rq'), (select slug from app.listing where id = :'lst'));
update app.listing set status = 'paused' where id = :'lst';
select test.eq('paused: no address, the title stays', (select coalesce(app.request_staff_json(q) ->> 'slug', '-') || ':' || (app.request_staff_json(q) ->> 'title') from app.rent_request q where q.id = :'rq'), '-:Link tent');
