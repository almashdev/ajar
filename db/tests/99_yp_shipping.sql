-- YP-40 shipping profiles and delivery priced by distance.
select test.suite('yp_shipping');
update app.setting set value = 'false' where key = 'require_lister_approval';
select app.api('account_register', '{"email": "yshl@example.test", "name": "Sol Ships", "password_hash": "x"}') ->> 'id' as l \gset
select app.api('account_register', '{"email": "yshr@example.test", "name": "Tia Gets", "password_hash": "x"}') ->> 'id' as r \gset
update app.account set email_verified_at = now() where id in (:'l', :'r');
create function pg_temp.d(n integer) returns text language sql as $$ select ((now() at time zone 'America/Toronto')::date + n)::text $$;
select (app.api('listing_start', jsonb_build_object('account_id', :'l')) ->> 'id') as lid \gset
select app.api('listing_save', jsonb_build_object('account_id', :'l', 'id', :'lid', 'fields', jsonb_build_object('title', 'Projector and screen for movie nights', 'category_id', 'tools', 'place_id', 'toronto', 'condition', 'good', 'price_day', '30', 'description', 'Bright projector with a 100 inch pull-up screen, cables and a small speaker, packed in one case.')));
insert into app.listing_photo (listing_id, storage_key, content_type, bytes) values (:'lid', 'listing/ysh/' || replace(:'lid', '-', '') || '.jpg', 'image/jpeg', 1000);
select app.api('listing_submit', jsonb_build_object('account_id', :'l', 'id', :'lid')) ->> 'slug' as slug \gset
update app.listing set pickup_lat = 43.6532, pickup_lng = -79.3832 where id = :'lid';
insert into app.ca_address (province, num, street, city, postal, lat, lng) values ('ON', '1', 'Test Near St', 'Toronto', 'M4Y 9Z9', 43.6700, -79.3850), ('ON', '1', 'Test Far Rd', 'Ottawa', 'K1A 9Z9', 45.4215, -75.6972);

select test.throws('a weight table must climb', format($$select app.api('ship_profile_save', '{"account_id": "%s", "name": "Parcels", "kind": "weight", "weight_table": [{"up_to_kg": 5, "price": "12"}, {"up_to_kg": 3, "price": "9"}]}')$$, :'l'), 'above the last');
select app.api('ship_profile_save', jsonb_build_object('account_id', :'l', 'name', 'Parcels', 'kind', 'weight', 'lead_days', 3, 'weight_table', '[{"up_to_kg": 5, "price": "12"}, {"up_to_kg": 20, "price": "24.50"}]'::jsonb)) ->> 'id' as sp \gset
select test.eq('the profile is listed', app.api('ship_profiles', jsonb_build_object('account_id', :'l')) #>> '{rows,0,name}', 'Parcels');
select test.throws('another lister cannot use it', format($$select app.api('listing_handoff', '{"account_id": "%s", "id": "%s", "ship_profile_id": "%s"}')$$, :'r', :'lid', :'sp'), 'not found');
select app.api('listing_handoff', jsonb_build_object('account_id', :'l', 'id', :'lid', 'ship_profile_id', :'sp', 'weight_kg', '8', 'delivery_km', '25', 'delivery_base', '10', 'delivery_per_km', '1.50'));
select test.eq('shipping uses the weight row', (app.api('handoff_quote', jsonb_build_object('slug', :'slug', 'method', 'shipping')) ->> 'cents')::integer, 2450);
select test.eq('one parcel per unit', (app.api('handoff_quote', jsonb_build_object('slug', :'slug', 'method', 'shipping', 'units', 2)) ->> 'cents')::integer, 4900);
select test.eq('delivery is base plus distance', (app.api('handoff_quote', jsonb_build_object('slug', :'slug', 'method', 'delivery', 'postal', 'm4y9z9')) ->> 'cents')::integer, 1000 + ceil(1.9 * 150)::integer);
select test.throws('too far for delivery', format($$select app.api('handoff_quote', '{"slug": "%s", "method": "delivery", "postal": "K1A 9Z9"}')$$, :'slug'), 'delivers within 25 km');
select test.throws('an unknown postal code is refused', format($$select app.api('handoff_quote', '{"slug": "%s", "method": "delivery", "postal": "X0X 0X0"}')$$, :'slug'), 'could not place');
select test.throws('shipping respects the lead time', format($$select app.api('request_create', '{"slug": "%s", "account_id": "%s", "start": "%s", "end": "%s", "handoff": "shipping", "handoff_address": "12 Bay St, Toronto"}')$$, :'slug', :'r', pg_temp.d(1), pg_temp.d(2)), 'Shipping takes 3 days');
select test.throws('an address is needed', format($$select app.api('request_create', '{"slug": "%s", "account_id": "%s", "start": "%s", "end": "%s", "handoff": "shipping"}')$$, :'slug', :'r', pg_temp.d(5), pg_temp.d(6)), 'Write the address');
select app.api('request_create', jsonb_build_object('slug', :'slug', 'account_id', :'r', 'start', pg_temp.d(5), 'end', pg_temp.d(6), 'handoff', 'shipping', 'handoff_address', '12 Bay St, Toronto')) as c \gset
select test.eq('the request says shipping', :'c'::jsonb ->> 'handoff', 'shipping');
select test.eq('the fee joins the total', (select total_cents - subtotal_cents - renter_fee_cents - tax_cents from app.rent_request where id = (:'c'::jsonb ->> 'id')::uuid), 2450);
select test.eq('and goes to the lister in full', (select lister_earnings_cents from app.rent_request where id = (:'c'::jsonb ->> 'id')::uuid), (select subtotal_cents - commission_cents + 2450 from app.rent_request where id = (:'c'::jsonb ->> 'id')::uuid));
select test.eq('the rental view shows the way it comes', app.api('request_view', jsonb_build_object('account_id', :'r', 'id', :'c'::jsonb ->> 'id')) #>> '{handoff,method}', 'shipping');
select test.throws('nothing to ship before payment', format($$select app.api('request_ship', '{"account_id": "%s", "id": "%s", "tracking": "1Z999"}')$$, :'l', :'c'::jsonb ->> 'id'), 'once the rental is paid');
update app.rent_request set status = 'confirmed' where id = (:'c'::jsonb ->> 'id')::uuid;
select test.throws('shipping needs tracking', format($$select app.api('request_ship', '{"account_id": "%s", "id": "%s"}')$$, :'l', :'c'::jsonb ->> 'id'), 'tracking number');
select test.ok('the renter hears it shipped', app.api('request_ship', jsonb_build_object('account_id', :'l', 'id', :'c'::jsonb ->> 'id', 'tracking', '1Z999AA10123456784')) -> 'notices' @> '[{"code": "renter_rental_shipped"}]');
select app.api('request_create', jsonb_build_object('slug', :'slug', 'account_id', :'r', 'start', pg_temp.d(10), 'end', pg_temp.d(10))) ->> 'id' as p0 \gset
select test.eq('pickup stays free', (select handoff || ':' || handoff_cents from app.rent_request where id = :'p0'), 'pickup:0');
select app.api('ship_profile_save', jsonb_build_object('account_id', :'l', 'id', :'sp', 'name', 'Parcels', 'kind', 'flat', 'flat', '20', 'lead_days', 3, 'regions', 'on, qc'));
select test.eq('a province on the list ships', (app.api('handoff_quote', jsonb_build_object('slug', :'slug', 'method', 'shipping', 'postal', 'H2X 1Y4')) ->> 'cents')::integer, 2000);
select test.throws('a province off the list is refused', format($$select app.api('handoff_quote', '{"slug": "%s", "method": "shipping", "postal": "V6B 1A1"}')$$, :'slug'), 'does not ship to BC');
select app.api('ship_profile_save', jsonb_build_object('account_id', :'l', 'id', :'sp', 'action', 'delete'));
select test.throws('a listing without a profile does not ship', format($$select app.api('handoff_quote', '{"slug": "%s", "method": "shipping"}')$$, :'slug'), 'does not ship');
delete from app.ca_address where postal in ('M4Y 9Z9', 'K1A 9Z9');
