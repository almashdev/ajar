-- Ajar is the marketplace (the rental terms say who a rental is between) and fees on both ends: the renter's service
-- fee and the lister's commission per category with a per-lister override, set by Admin or Finance only.
select test.suite('fees_platform');
update app.setting set value = 'false' where key = 'require_lister_approval';
select test.ok('the rental terms say Ajar is not a party to the rental', (select body from app.agreement_version where kind = 'rental_terms' and version = 2) like '%Ajar is the marketplace%not a party to the rental%' and pg_get_functiondef('app.rental_terms_fields(app.rent_request)'::regprocedure) like '%Ajar is the marketplace%not a party to the rental%');
select test.ok('the FAQ says who the renter rents from', exists (select 1 from app.content where kind = 'faq' and slug = 'who-rents-the-item' and body like '%owners rent their own items%'));
select test.ok('the app alert no longer says the team confirms', position('We confirm' in pg_get_functiondef('app.push_on_request()'::regprocedure)) = 0);

select app.api('account_register', '{"email": "feelister@example.test", "name": "Fay Lister", "password_hash": "x"}') ->> 'id' as lister \gset
update app.account set email_verified_at = now(), lister_status = 'approved' where id = :'lister';
select test.mk_staff('Fin', 'finance') as fin \gset
select test.mk_staff('Max', 'marketing') as mkt \gset
select (app.api('listing_start', jsonb_build_object('account_id', :'lister')) ->> 'id') as l \gset
select app.api('listing_save', jsonb_build_object('account_id', :'lister', 'id', :'l', 'fields', jsonb_build_object('title', 'Pressure washer', 'category_id', 'tools', 'place_id', 'toronto', 'condition', 'good', 'price_day', '100',
  'description', 'Strong pressure washer with two nozzles and a long hose, cleaned after every rental.')));
insert into app.listing_photo (listing_id, storage_key, content_type, bytes) values (:'l', 'listing/fees/' || replace(:'l', '-', '') || '.jpg', 'image/jpeg', 1000);
select app.api('listing_submit', jsonb_build_object('account_id', :'lister', 'id', :'l')) ->> 'slug' as slug \gset
create function pg_temp.q() returns jsonb language sql as $$ select app.quote(l, current_date + 3, current_date + 3) from app.listing l where l.title = 'Pressure washer' $$;
select test.eq('the default renter fee is the setting', (pg_temp.q() ->> 'renter_fee_cents')::integer, round(10000 * app.setting_int('renter_fee_percent') / 100.0)::integer);
select test.throws('Marketing cannot change a fee', format($$select app.door(%L, 'aal2', 'staff_do', 'commission_set', '{"category": "tools", "side": "renter", "percent": "5"}')$$, :'mkt'), 'role');
select app.door(:'fin', 'aal2', 'staff_do', 'commission_set', '{"category": "tools", "side": "renter", "percent": "5"}');
select app.door(:'fin', 'aal2', 'staff_do', 'commission_set', '{"category": "tools", "side": "lister", "percent": "12"}');
select test.eq('a category renter fee applies to the quote', (pg_temp.q() ->> 'renter_fee_cents')::integer, 500);
select test.eq('and the quote keeps the rate it used', (pg_temp.q() ->> 'renter_fee_bps')::integer, 500);
select test.eq('a category commission applies to the lister side', (pg_temp.q() ->> 'commission_cents')::integer, 1200);
select app.door(:'fin', 'aal2', 'staff_do', 'commission_set', '{"email": "feelister@example.test", "side": "renter", "percent": "2.5"}');
select app.door(:'fin', 'aal2', 'staff_do', 'commission_set', '{"email": "feelister@example.test", "side": "lister", "percent": "8"}');
select test.eq('a lister override wins over the category (renter fee)', (pg_temp.q() ->> 'renter_fee_cents')::integer, 250);
select test.eq('and for the commission', (pg_temp.q() ->> 'lister_earnings_cents')::integer, 9200);
select test.eq('the total is rental plus fee plus tax', (pg_temp.q() ->> 'total_cents')::integer, 10000 + 250 + (pg_temp.q() ->> 'tax_cents')::integer);
select test.ok('the Fees page lists the override', (app.door(:'fin', 'aal2', 'staff_read', 'rental_rules', '{}') -> 'overrides') @> jsonb_build_array(jsonb_build_object('email', 'feelister@example.test', 'renter_fee_bps', 250, 'commission_bps', 800)));
select test.throws('an unknown lister email is refused', format($$select app.door(%L, 'aal2', 'staff_do', 'commission_set', '{"email": "nobody@example.test", "side": "renter", "percent": "3"}')$$, :'fin'), 'No lister');
select test.throws('a rate above 50 percent is refused', format($$select app.door(%L, 'aal2', 'staff_do', 'commission_set', '{"category": "tools", "side": "renter", "percent": "60"}')$$, :'fin'), '0 to 50');
select app.door(:'fin', 'aal2', 'staff_do', 'commission_set', '{"email": "feelister@example.test", "side": "renter", "percent": ""}');
select test.eq('clearing the override falls back to the category', (pg_temp.q() ->> 'renter_fee_cents')::integer, 500);
select test.ok('the change is in the audit log', exists (select 1 from app.audit_log where action = 'fees.renter'));
select test.ok('the public quote never shows the commission', not ((app.api('quote', jsonb_build_object('slug', :'slug', 'start', (current_date + 3)::text, 'end', (current_date + 3)::text))) ? 'commission_cents'));
update app.category set renter_fee_bps = null, commission_bps = null where id = 'tools';
update app.account set renter_fee_bps = null, commission_bps = null where id = :'lister';
