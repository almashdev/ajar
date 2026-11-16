-- The risk panel and fraud removal (row 28), and the rates and fees admin (row 29).
select test.suite('yp_risk_rates');
update app.setting set value = 'false' where key = 'id_check_on';
update app.setting set value = 'false' where key = 'require_lister_approval';
select test.mk_staff('RkTs', 'trust_safety') as ts \gset
select test.mk_staff('RkFin', 'finance') as fin \gset
select test.mk_staff('RkSup', 'support') as sup \gset
select app.api('account_register', '{"email": "rkl@example.test", "name": "Lou Lists", "password_hash": "x"}') ->> 'id' as l \gset
select app.api('account_register', '{"email": "rkc@example.test", "name": "Cid Copies", "password_hash": "x"}') ->> 'id' as c \gset
select app.api('account_register', '{"email": "rkr@example.test", "name": "Rae Rents", "password_hash": "x"}') ->> 'id' as r \gset
update app.account set email_verified_at = now() where id in (:'l', :'c');
create function pg_temp.d(n integer) returns text language sql as $$ select ((now() at time zone 'America/Toronto')::date + n)::text $$;
create function pg_temp.mk(p_acct uuid) returns uuid language plpgsql as $$
declare v uuid;
begin
  v := (app.api('listing_start', jsonb_build_object('account_id', p_acct)) ->> 'id')::uuid;
  perform app.api('listing_save', jsonb_build_object('account_id', p_acct, 'id', v, 'fields', jsonb_build_object('title', 'Pressure washer with a long hose', 'category_id', 'tools', 'place_id', 'toronto', 'condition', 'good',
    'price_day', '40', 'description', 'Strong electric pressure washer for decks, patios and siding.', 'pickup_address', '1 Test Street', 'pickup_postal', 'M5V 1A1')));
  insert into app.listing_photo (listing_id, storage_key, content_type, bytes) values (v, 'listing/rk/' || replace(v::text, '-', '') || '.jpg', 'image/jpeg', 1000);
  perform app.api('listing_submit', jsonb_build_object('account_id', p_acct, 'id', v));
  update app.listing set status = 'published', published_at = coalesce(published_at, now()) where id = v;
  return v;
end $$;
select pg_temp.mk(:'l') as l1 \gset
select pg_temp.mk(:'c') as c1 \gset
select app.api('request_create', jsonb_build_object('slug', (select slug from app.listing where id = :'c1'), 'account_id', :'r', 'start', pg_temp.d(4), 'end', pg_temp.d(5))) ->> 'id' as q \gset

-- the panel
select app.door(:'ts', 'aal2', 'staff_read', 'account_risk', jsonb_build_object('id', :'r')) as rr \gset
select test.ok('a new renter with an unconfirmed email is flagged', (select count(*) from jsonb_array_elements(:'rr'::jsonb -> 'flags') x where x ->> 'code' in ('new', 'email')) = 2);
select test.ok('the timeline shows the request', exists (select 1 from jsonb_array_elements(:'rr'::jsonb -> 'timeline') x where x ->> 'what' like 'Asked to rent%'));
select test.ok('a copied listing is flagged on both listers', (app.account_risk(:'c') -> 'flags') @> '[{"code": "duplicates"}]' and (app.account_risk(:'l') -> 'flags') @> '[{"code": "duplicates"}]');
select test.ok('the queue lists flagged people', exists (select 1 from jsonb_array_elements(app.door(:'sup', 'aal2', 'staff_read', 'risk_queue', '{}')) x where x ->> 'id' = :'c'));
select test.throws('Finance cannot read the panel', format($$select app.door(%L, 'aal2', 'staff_read', 'account_risk', '{"id": "%s"}')$$, :'fin', :'r'), 'role');

-- suspensions are logged; fraud removal
select app.door(:'ts', 'aal2', 'ops_do', 'account_suspend', jsonb_build_object('id', :'l', 'on', true, 'reason', 'Checking a report'));
select app.door(:'ts', 'aal2', 'ops_do', 'account_suspend', jsonb_build_object('id', :'l', 'on', false));
select test.ok('the timeline shows the suspension and its lifting', (select count(*) from jsonb_array_elements(app.account_risk(:'l') -> 'timeline') x where x ->> 'what' in ('Suspended', 'Suspension lifted')) = 2);
select test.throws('Support cannot remove an account', format($$select app.door(%L, 'aal2', 'staff_do', 'account_fraud', '{"id": "%s", "reason": "copies"}')$$, :'sup', :'c'), 'role');
select test.throws('a reason is needed', format($$select app.door(%L, 'aal2', 'staff_do', 'account_fraud', '{"id": "%s"}')$$, :'ts', :'c'), 'Say why');
select app.door(:'ts', 'aal2', 'staff_do', 'account_fraud', jsonb_build_object('id', :'c', 'reason', 'Copied listings and fake photos')) as fr \gset
select test.ok('the person is suspended and marked', (select suspended_at is not null and fraud_at is not null and fraud_by = :'ts'::uuid from app.account where id = :'c'));
select test.ok('their listings come down', not exists (select 1 from app.listing where account_id = :'c' and status <> 'archived'));
select test.eq('the unpaid request is cancelled', (select status from app.rent_request where id = :'q'), 'cancelled');
select test.eq('the result counts it', (:'fr'::jsonb ->> 'cancelled')::integer, 1);
select test.ok('it is in the audit log', exists (select 1 from app.audit_log where action = 'account.fraud' and subject = :'c'));
select test.throws('removing twice is refused', format($$select app.door(%L, 'aal2', 'staff_do', 'account_fraud', '{"id": "%s", "reason": "again"}')$$, :'ts', :'c'), 'already');

-- rates and fees admin
select test.throws('Support cannot change fees', format($$select app.door(%L, 'aal2', 'staff_do', 'fees_default_set', '{"renter_percent": "12"}')$$, :'sup'), 'role');
select test.throws('a fee above 50 percent is refused', format($$select app.door(%L, 'aal2', 'staff_do', 'fees_default_set', '{"renter_percent": "60"}')$$, :'fin'), '0 to 50');
select app.setting_int('renter_fee_percent') as rf0 \gset
select app.door(:'fin', 'aal2', 'staff_do', 'fees_default_set', jsonb_build_object('renter_min', '9'));
select test.eq('the smallest renter fee is saved', app.setting_int('renter_fee_min_cents'), 900);
select test.ok('a small rental pays the smallest fee', (app.quote((select l from app.listing l where id = :'l1'), (pg_temp.d(4))::date, (pg_temp.d(4))::date) ->> 'renter_fee_cents')::integer >= 900);
select test.eq('the preview adds both sides', (app.door(:'sup', 'aal2', 'staff_read', 'fee_preview', '{"amount": "1000"}') ->> 'ajar_earns_cents')::integer,
  greatest(round(100000 * app.renter_fee_bps_for(null, null) / 10000.0)::integer, 900) + round(100000 * app.commission_bps_for(null, null) / 10000.0)::integer);
select app.door(:'fin', 'aal2', 'staff_do', 'tax_rule_set', '{"id": "hst_fee", "percent": "13", "active": true}');
select test.ok('fee changes show in the history', jsonb_array_length(app.door(:'sup', 'aal2', 'staff_read', 'rental_rules', '{}') -> 'history') >= 2);
select app.door(:'fin', 'aal2', 'staff_do', 'fees_default_set', jsonb_build_object('renter_min', '0'));
