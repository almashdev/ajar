-- Add-ons with hour to month prices, the price per month ladder, turnaround days between trips and the lister's own
-- terms for all items, signed with the rental agreement.
select test.suite('yp_addons');
update app.setting set value = 'false' where key = 'id_check_on';
update app.setting set value = 'false' where key = 'require_lister_approval';
select app.api('account_register', '{"email": "yal@example.test", "name": "Ada Lends", "password_hash": "x"}') ->> 'id' as l \gset
select app.api('account_register', '{"email": "yar@example.test", "name": "Ray Rents", "password_hash": "x"}') ->> 'id' as r \gset
update app.account set email_verified_at = now() where id in (:'l', :'r');
create function pg_temp.d(n integer) returns text language sql as $$ select ((now() at time zone 'America/Toronto')::date + n)::text $$;
select (app.api('listing_start', jsonb_build_object('account_id', :'l')) ->> 'id') as lid \gset
select app.api('listing_save', jsonb_build_object('account_id', :'l', 'id', :'lid', 'fields', jsonb_build_object('title', 'Mountain bike with front suspension', 'category_id', 'tools', 'place_id', 'toronto', 'condition', 'good',
  'price_day', '20', 'price_week', '100', 'price_month', '300', 'description', 'A sturdy trail bike for weekend rides, tuned and ready to go.', 'pickup_address', '1 Test Street', 'pickup_postal', 'M5V 1A1')));
insert into app.listing_photo (listing_id, storage_key, content_type, bytes) values (:'lid', 'listing/ya/' || replace(:'lid', '-', '') || '.jpg', 'image/jpeg', 1000);
select app.api('listing_submit', jsonb_build_object('account_id', :'l', 'id', :'lid'));
update app.listing set status = 'published', published_at = coalesce(published_at, now()) where id = :'lid';
select slug as slug from app.listing where id = :'lid' \gset

-- the ladder: months, weeks, days, and a remainder capped at the next period up
select test.eq('10 days are a week and 3 days', app.period_cents(10, 2000, 10000, 30000), 16000);
select test.eq('6 days never cost more than a week', app.period_cents(6, 2000, 10000, null), 10000);
select test.eq('45 days are a month, two weeks and a day', app.period_cents(45, 2000, 10000, 30000), 30000 + 22000);
select test.eq('29 days never cost more than a month', app.period_cents(29, 2000, 10000, 30000), 30000);
select test.eq('the quote uses the month price', (app.api('quote', jsonb_build_object('slug', :'slug', 'start', pg_temp.d(5), 'end', pg_temp.d(34))) ->> 'subtotal_cents')::integer, 30000);

-- add-ons: the lister's list, checks, and the renter's price
select test.throws('an add-on needs a price', format($$select app.api('listing_addon_save', '{"account_id": "%s", "id": "%s", "name": "Helmet"}')$$, :'l', :'lid'), 'at least one price');
select test.throws('only the owner edits add-ons', format($$select app.api('listing_addon_save', '{"account_id": "%s", "id": "%s", "name": "Helmet", "day": "5"}')$$, :'r', :'lid'), 'not found');
select app.api('listing_addon_save', jsonb_build_object('account_id', :'l', 'id', :'lid', 'name', 'Helmet', 'day', '5', 'week', '20', 'max_qty', '2')) ->> 'id' as helmet \gset
select app.api('listing_addon_save', jsonb_build_object('account_id', :'l', 'id', :'lid', 'name', 'Tune-up', 'rental', '15', 'required', true)) ->> 'id' as tune \gset
select app.api('listing_addon_save', jsonb_build_object('account_id', :'l', 'id', :'lid', 'name', 'Guide', 'hour', '30')) ->> 'id' as guide \gset
select test.eq('the lister sees three add-ons', jsonb_array_length(app.api('listing_addons', jsonb_build_object('account_id', :'l', 'id', :'lid')) -> 'rows'), 3);
select test.eq('the listing page offers them', jsonb_array_length(app.api('listing_get', jsonb_build_object('slug', :'slug')) -> 'addons'), 3);
select test.throws('more than the most allowed is refused', format($$select app.api('quote', '{"slug": "%s", "start": "%s", "end": "%s", "addons": {"%s": "3"}}')$$, :'slug', pg_temp.d(5), pg_temp.d(6), :'helmet'), 'at most 2');
select test.throws('an hourly add-on is refused on a day rental', format($$select app.api('quote', '{"slug": "%s", "start": "%s", "end": "%s", "addons": {"%s": "1"}}')$$, :'slug', pg_temp.d(5), pg_temp.d(6), :'guide'), 'by the hour');
select app.api('quote', jsonb_build_object('slug', :'slug', 'start', pg_temp.d(5), 'end', pg_temp.d(13), 'addons', jsonb_build_object(:'helmet', '2'))) as qa \gset
select test.eq('the required tune-up and two helmets for 9 days (a week and 2 days) join the rental', (:'qa'::jsonb ->> 'addons_cents')::integer, 1500 + 2 * (2000 + 1000));
select test.eq('the rental price is shown apart', (:'qa'::jsonb ->> 'rental_cents')::integer, 10000 + 4000);
select test.eq('the subtotal carries both, so the fee applies to both', (:'qa'::jsonb ->> 'subtotal_cents')::integer, 14000 + 7500);

-- the request keeps the add-ons through re-quotes; commission is on the whole rental price
select app.api('request_create', jsonb_build_object('slug', :'slug', 'account_id', :'r', 'start', pg_temp.d(5), 'end', pg_temp.d(13), 'addons', jsonb_build_object(:'helmet', '2'))) as rq \gset
select (:'rq'::jsonb ->> 'id') as q \gset
select test.eq('the request stores the add-on lines', jsonb_array_length((select addons from app.rent_request where id = :'q')), 2);
select test.eq('and their total', (select addons_cents from app.rent_request where id = :'q'), 7500);
select test.eq('the subtotal includes the add-ons', (select subtotal_cents from app.rent_request where id = :'q'), 21500);
select test.ok('commission is on the whole rental price', (select commission_cents from app.rent_request where id = :'q') = round(21500 * (select commission_bps from app.rent_request where id = :'q') / 10000.0));
select test.eq('both rental views show the add-ons', jsonb_array_length(app.api('request_view', jsonb_build_object('account_id', :'l', 'id', :'q')) -> 'addons'), 2);
select app.api('request_answer', jsonb_build_object('account_id', :'l', 'id', :'q', 'action', 'accept'));
select test.eq('accepting keeps the add-ons in the price', (select subtotal_cents from app.rent_request where id = :'q'), 21500);

-- turnaround days hold the item after each return
select test.eq('no turnaround: the day after the return is free', app.units_free((select l from app.listing l where id = :'lid'), (pg_temp.d(14))::date, (pg_temp.d(14))::date), 1);
select app.api('listing_rental_set', jsonb_build_object('account_id', :'l', 'id', :'lid', 'fields', jsonb_build_object('turnaround_days', '2')));
select test.eq('two days are held after the return', app.units_free((select l from app.listing l where id = :'lid'), (pg_temp.d(15))::date, (pg_temp.d(15))::date), 0);
select test.eq('the third day is free', app.units_free((select l from app.listing l where id = :'lid'), (pg_temp.d(16))::date, (pg_temp.d(16))::date), 1);
select test.eq('a rental ending right before the next one leaves no room to clean', app.units_free((select l from app.listing l where id = :'lid'), (pg_temp.d(2))::date, (pg_temp.d(4))::date), 0);
select test.throws('turnaround has a ceiling', format($$select app.api('listing_rental_set', '{"account_id": "%s", "id": "%s", "fields": {"turnaround_days": "9"}}')$$, :'l', :'lid'), 'at most');
select app.api('listing_rental_set', jsonb_build_object('account_id', :'l', 'id', :'lid', 'fields', jsonb_build_object('turnaround_days', '0')));

-- the lister's own terms for all items, signed with the agreement
select test.throws('contact details stay out of terms', format($$select app.api('lister_terms', '{"account_id": "%s", "terms": "Call 416 555 0123"}')$$, :'l'), 'phone numbers');
select app.api('lister_terms', jsonb_build_object('account_id', :'l', 'terms', 'Wash the bike before you bring it back.'));
select test.eq('the listing page shows them', app.api('listing_get', jsonb_build_object('slug', :'slug')) ->> 'store_terms', 'Wash the bike before you bring it back.');
select test.ok('they are in the agreement the renter signs', app.rental_terms_fields((select q from app.rent_request q where id = :'q')) ->> 'lister_terms' like 'Wash the bike%');
delete from app.listing_addon where listing_id = :'lid';
