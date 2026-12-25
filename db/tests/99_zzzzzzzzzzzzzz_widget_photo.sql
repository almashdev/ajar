-- 0177: the widget's photo is the first ready photo of a public listing, and nothing else.
select test.suite('widget photo');
select test.mk_account('Wilma') as wl, test.mk_account('Wren') as wr \gset
select test.mk_listing(:'wl', 'Widget tent') as lst \gset
insert into app.rent_request (listing_id, renter_id, lister_id, start_date, end_date, status, price_day_cents, subtotal_cents)
  values (:'lst', :'wr', :'wl', (now() at time zone 'America/Toronto')::date, (now() at time zone 'America/Toronto')::date + 2, 'confirmed', 6000, 18000), (:'lst', :'wr', :'wl', (now() at time zone 'America/Toronto')::date + 20, (now() at time zone 'America/Toronto')::date + 21, 'new', 6000, 12000);
create function pg_temp.pic(p_who text, p_what text) returns text language sql as $$ select app.glance_facts('member:' || p_who) #>> array[p_what, '0', 'pic'] $$;
select test.eq('a draft shows no photo', pg_temp.pic(:'wr', 'rentals'), null);
update app.listing set status = 'published' where id = :'lst';
delete from app.listing_photo where listing_id = :'lst';
select test.eq('no photo, no picture', pg_temp.pic(:'wr', 'rentals'), null);
insert into app.listing_photo (listing_id, sort, storage_key, content_type, bytes, status) values (:'lst', 0, 'listing/widget/first.jpg', 'image/jpeg', 10, 'processing'), (:'lst', 1, 'listing/widget/second.jpg', 'image/jpeg', 10, 'ready'), (:'lst', 2, 'listing/widget/third.jpg', 'image/jpeg', 10, 'ready');
select test.eq('the renter sees the first ready photo', pg_temp.pic(:'wr', 'rentals'), 'listing/widget/second.jpg');
select test.eq('the lister too, on a new request', pg_temp.pic(:'wl', 'asks'), 'listing/widget/second.jpg');
update app.listing set status = 'paused' where id = :'lst';
select test.eq('a listing that is not public shows no photo', pg_temp.pic(:'wr', 'rentals'), null);
