-- White-label stores: a lister's own store on <handle>.ajar.rent, their own domain only when verified and paid, the
-- monthly plan (paid, renewed, failed with grace days, cancelled back to the subdomain), rentals made on a store and
-- rental terms that never name Ajar there.
select test.suite('stores');
update app.setting set value = 'false' where key = 'require_lister_approval';
select app.api('account_register', '{"email": "storelister@example.test", "name": "Sam Store", "password_hash": "x"}') ->> 'id' as lister \gset
select app.api('account_register', '{"email": "storerenter@example.test", "name": "Rita Renter", "password_hash": "x"}') ->> 'id' as renter \gset
update app.account set email_verified_at = now(), lister_status = 'approved' where id in (:'lister', :'renter');
select test.mk_staff('StAdm', 'admin') as adm \gset
select test.mk_staff('StMkt', 'marketing') as mkt \gset
select (app.api('listing_start', jsonb_build_object('account_id', :'lister')) ->> 'id') as l \gset
select app.api('listing_save', jsonb_build_object('account_id', :'lister', 'id', :'l', 'fields', jsonb_build_object('title', 'Folding party tables', 'category_id', 'party-events', 'place_id', 'toronto', 'condition', 'good', 'price_day', '20',
  'description', 'Six folding tables, two metres long, wiped clean after every rental and easy to carry.')));
insert into app.listing_photo (listing_id, storage_key, content_type, bytes) values (:'l', 'listing/st/' || replace(:'l', '-', '') || '.jpg', 'image/jpeg', 1000);
select app.api('listing_submit', jsonb_build_object('account_id', :'lister', 'id', :'l')) ->> 'slug' as slug \gset
insert into app.shop (account_id, handle, name, bio) values (:'lister', 'sams-tables', 'Sam''s Tables', 'Tables and chairs for parties.');

select test.throws('the store needs the lister''s own shop', format($$select app.api('store_save', '{"account_id": "%s", "store_on": true}')$$, :'renter'), 'shop page first');
select app.api('store_save', jsonb_build_object('account_id', :'lister', 'store_on', true, 'color', '#7a1fa2', 'tagline', 'Tables for every party'));
select test.eq('an open store lives on its free subdomain', app.api('store_site', '{"host": "sams-tables.ajar.rent"}') ->> 'origin', 'https://sams-tables.ajar.rent');
select test.ok('it may get a certificate', (app.api('store_tls_allowed', '{"host": "sams-tables.ajar.rent"}') ->> 'ok')::boolean);
select test.ok('an unknown host may not', not (app.api('store_tls_allowed', '{"host": "nobody.ajar.rent"}') ->> 'ok')::boolean);
select test.ok('the store opens only its owner''s listings', (app.api('store_listing_ok', jsonb_build_object('host', 'sams-tables.ajar.rent', 'slug', :'slug')) ->> 'ok')::boolean);
select test.throws('a domain naming the marketplace is refused', format($$select app.api('store_save', '{"account_id": "%s", "custom_domain": "my.ajar.rent"}')$$, :'lister'), 'Enter your domain');
select app.api('store_save', jsonb_build_object('account_id', :'lister', 'custom_domain', 'https://Rentals.Example.com/'));
select test.eq('the domain is kept plain and waits for its DNS', (select custom_domain || ' ' || domain_status from app.shop where account_id = :'lister'), 'rentals.example.com pending');
select app.api('store_domain_result', jsonb_build_object('account_id', :'lister', 'domain', 'rentals.example.com', 'ok', true));
select test.ok('a verified domain without the plan is not served', app.api('store_site', '{"host": "rentals.example.com"}') is null and not (app.api('store_tls_allowed', '{"host": "rentals.example.com"}') ->> 'ok')::boolean);

-- the plan: the first month by card (a purchase), then renewals from the card on file
select app.api('purchase_begin', jsonb_build_object('account_id', :'lister', 'kind', 'store_plan', 'token_sha256', encode(sha256('99_stores-c'::bytea), 'hex'))) ->> 'reference' as ref \gset
update app.payment_request set status = 'paid' where reference = :'ref';
select test.ok('a paid plan serves the own domain', app.api('store_site', '{"host": "rentals.example.com"}') ->> 'origin' = 'https://rentals.example.com' and (app.api('store_tls_allowed', '{"host": "rentals.example.com"}') ->> 'ok')::boolean);
select test.ok('the first month gets a receipt', (app.api('tick_sponsored', '{}') -> 'notices') @> '[{"code": "lister_plan_receipt"}]');
update app.subscription set period_end = now() - interval '1 minute' where account_id = :'lister';
select (app.api('plans_due', '{}') -> 'due' -> 0 ->> 'id') as sub \gset
select test.ok('a due plan is renewed by the tick', :'sub' is not null);
select app.api('plan_renewed', jsonb_build_object('id', :'sub', 'ok', false, 'error', 'Your card was declined.'));
select test.ok('a failed renewal keeps the domain for the grace days', app.api('store_site', '{"host": "rentals.example.com"}') is not null);
update app.subscription set failed_at = now() - interval '8 days' where id = :'sub';
select test.ok('past the grace days the plan ends and the lister is told', (app.api('plans_due', '{}') -> 'notices') @> '[{"code": "lister_plan_ended"}]');
select test.ok('the store is back on its subdomain', app.api('store_site', '{"host": "rentals.example.com"}') is null and app.api('store_site', '{"host": "sams-tables.ajar.rent"}') is not null);
select app.api('purchase_begin', jsonb_build_object('account_id', :'lister', 'kind', 'store_plan', 'token_sha256', encode(sha256('99_stores-e'::bytea), 'hex'))) ->> 'reference' as ref2 \gset
update app.payment_request set status = 'paid' where reference = :'ref2';
select app.api('plan_cancel', jsonb_build_object('account_id', :'lister', 'product', 'store_domain'));
update app.subscription set period_end = now() - interval '1 minute' where account_id = :'lister' and status <> 'ended';
select test.ok('a cancelled plan is not renewed', jsonb_array_length(app.api('plans_due', '{}') -> 'due') = 0);
select test.ok('cancel puts the store back on its subdomain at the end of the month', app.api('store_site', '{"host": "rentals.example.com"}') is null);
select test.throws('Marketing cannot grant a plan', format($$select app.door(%L, 'aal2', 'admin_do', 'plan_grant', '{"email": "storelister@example.test", "product": "store_domain", "until": "2027-01-01"}')$$, :'mkt'), '');
select app.door(:'adm', 'aal2', 'admin_do', 'plan_grant', jsonb_build_object('email', 'storelister@example.test', 'product', 'store_domain', 'until', (current_date + 30)::text));
select test.ok('Admin grants the plan by hand with an end date', app.api('store_site', '{"host": "rentals.example.com"}') is not null and jsonb_array_length(app.api('plans_due', '{}') -> 'due') = 0);

-- a rental made on the store: its emails and its rental terms carry the store, never Ajar
select (app.api('request_create', jsonb_build_object('slug', :'slug', 'account_id', :'renter', 'start', (current_date + 5)::text, 'end', (current_date + 6)::text)) ->> 'id') as q \gset
select app.api('request_store_set', jsonb_build_object('host', 'sams-tables.ajar.rent', 'id', :'q', 'account_id', :'renter'));
select test.eq('the rental belongs to the store', app.api('email_brand', jsonb_build_object('request_id', :'q')) ->> 'name', 'Sam''s Tables');
select test.ok('its rental terms never name Ajar', (select string_agg(f.value, ' ') from app.rent_request q, jsonb_each_text(app.rental_terms_fields(q)) f where q.id = :'q') !~ 'Ajar');
select test.ok('the current rental terms text has no fixed Ajar', (select body from app.agreement_version where kind = 'rental_terms' order by version desc limit 1) !~ 'Ajar');
select test.ok('the renter sees their rentals in the store', jsonb_array_length(app.api('store_my_rentals', jsonb_build_object('account_id', :'renter', 'host', 'sams-tables.ajar.rent'))) = 1);
select app.door(:'adm', 'aal2', 'staff_do', 'store_set', jsonb_build_object('account_id', :'lister', 'on', false));
select test.ok('Admin closes a store and it stops at once', app.api('store_site', '{"host": "sams-tables.ajar.rent"}') is null);
