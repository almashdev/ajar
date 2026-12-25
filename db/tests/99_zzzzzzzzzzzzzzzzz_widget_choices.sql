-- 0183 (platform REQ-120): a rental that is out is in the facts of the widget, also behind more than six that start sooner.
select test.suite('widget choices');
select test.mk_account('widgetlister') as wi, test.mk_account('widgetrenter') as ch \gset
select test.mk_listing(:'wi', 'Widget ladder') as l1, test.mk_listing(:'wi', 'Widget tent') as l2 \gset
insert into app.rent_request (listing_id, renter_id, lister_id, start_date, end_date, status, price_day_cents, subtotal_cents)
  select :'l1', :'ch', :'wi', d + 2 * g, d + 2 * g, 'confirmed', 1000, 1000 from generate_series(1, 7) g, (select (now() at time zone 'America/Toronto')::date as d) t;
insert into app.rent_request (listing_id, renter_id, lister_id, start_date, end_date, status, price_day_cents, subtotal_cents)
  select :'l2', :'ch', :'wi', d - 1, d + 40, 'active', 1000, 41000 from (select (now() at time zone 'America/Toronto')::date as d) t;
select test.eq('eight rentals, all of them', jsonb_array_length(app.glance_facts('member:' || :'wi') -> 'rentals'), 8);
select test.eq('the one that is out is there, last by day', app.glance_facts('member:' || :'wi') #>> '{rentals,7,status}', 'active');
