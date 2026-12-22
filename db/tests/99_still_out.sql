-- REQ-112 (reference platform REQ-1268): an item still out past its return time is not free on any later day until it is marked returned.
-- No new request, offer or acceptance goes through for it, and the refusal names the rental that is still out.
select test.suite('still out');
select test.mk_staff('so_sup', 'support');
insert into app.account (id, email, name, email_verified_at, lister_status, lister_type) values (test.id('so:lister'), 'so-lister@example.test', 'Lil Lister', now(), 'approved', 'individual'), (test.id('so:r1'), 'so-one@example.test', 'Rae One', now(), 'none', null), (test.id('so:r2'), 'so-two@example.test', 'Ray Two', now(), 'none', null);
insert into app.listing (id, account_id, status, slug, title, category_id, place_id, condition, description, price_day_cents, published_at)
  values (test.id('so:item'), test.id('so:lister'), 'published', 'so-test-saw', 'Saw for the still out test', 'tools', 'toronto', 'good', 'A saw for the still out test, ready to go.', 5000, now());
create function pg_temp.d(n integer) returns date language sql as $$ select (now() at time zone 'America/Toronto')::date + n $$;
create function pg_temp.free(a integer, b integer) returns integer language sql as $$ select app.units_free(l, pg_temp.d(a), pg_temp.d(b), null, null, null) from app.listing l where id = test.id('so:item') $$;
insert into app.rent_request (id, listing_id, renter_id, lister_id, start_date, end_date, status, price_day_cents, subtotal_cents)
  values (test.id('so:late'), test.id('so:item'), test.id('so:r1'), test.id('so:lister'), pg_temp.d(-4), pg_temp.d(-1), 'active', 5000, 20000);
select test.eq('a late item is not free next week', pg_temp.free(7, 8), 0);
select test.eq('nor today', pg_temp.free(0, 0), 0);
select test.eq('staff see why', (select x ->> 'reason' from jsonb_array_elements(app.door(test.id('staff:so_sup'), 'aal2', 'staff_read', 'availability', jsonb_build_object('from', pg_temp.d(7), 'to', pg_temp.d(8)))) x where x ->> 'id' = test.id('so:item')::text), 'still_out');
-- a request that was waiting cannot be accepted, and the refusal names the late rental
insert into app.rent_request (id, listing_id, renter_id, lister_id, start_date, end_date, status, price_day_cents, subtotal_cents)
  values (test.id('so:next'), test.id('so:item'), test.id('so:r2'), test.id('so:lister'), pg_temp.d(7), pg_temp.d(8), 'new', 5000, 10000);
select test.throws('accepting the next rental is refused by name', format($$select app.api('request_answer', %L)$$, jsonb_build_object('account_id', test.id('so:lister'), 'id', test.id('so:next'), 'action', 'accept')), 'still out on rental ' || (select number from app.rent_request where id = test.id('so:late')));
-- a rental that is out and not late blocks its own days only
update app.rent_request set end_date = pg_temp.d(2) where id = test.id('so:late');
select test.eq('an item out on time is free after its days', pg_temp.free(7, 8), 1);
select test.eq('and taken on them', pg_temp.free(1, 1), 0);
-- marked returned: free at once
update app.rent_request set end_date = pg_temp.d(-1), status = 'returned' where id = test.id('so:late');
select test.eq('returned, it is free again', pg_temp.free(7, 8), 1);
