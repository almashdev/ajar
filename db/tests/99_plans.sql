-- Lister plans (YP-23): Plus raises the listing limit and lowers the commission from the next quote; a failed renewal
-- moves the lister to Free after the grace days without touching their listings; Admin gives a plan by hand.
select test.suite('lister_plans');
update app.setting set value = 'false' where key = 'require_lister_approval';
select app.api('account_register', '{"email": "planlister@example.test", "name": "Pat Plan", "password_hash": "x"}') ->> 'id' as lister \gset
update app.account set email_verified_at = now(), lister_status = 'approved' where id = :'lister';
select test.mk_staff('PlAdm', 'admin') as adm \gset
create function pg_temp.mk(p_lister uuid, p_title text) returns uuid language plpgsql as $$
declare v uuid; begin
  v := (app.api('listing_start', jsonb_build_object('account_id', p_lister)) ->> 'id')::uuid;
  perform app.api('listing_save', jsonb_build_object('account_id', p_lister, 'id', v, 'fields', jsonb_build_object('title', p_title, 'category_id', 'sports', 'place_id', 'toronto', 'condition', 'good', 'price_day', '100',
    'description', 'Well kept, cleaned after each rental and complete with everything shown in the photos.')));
  insert into app.listing_photo (listing_id, storage_key, content_type, bytes) values (v, 'listing/pl/' || replace(v::text, '-', '') || '.jpg', 'image/jpeg', 1000);
  perform app.api('listing_submit', jsonb_build_object('account_id', p_lister, 'id', v));
  return v;
end $$;
select pg_temp.mk(:'lister', 'Kayak number ' || g) from generate_series(1, 10) g;
select test.throws('Free holds 10 listings', format($$select app.api('listing_start', '{"account_id": "%s"}')$$, :'lister'), 'holds 10 listings');
select id as l1 from app.listing where account_id = :'lister' order by created_at limit 1 \gset
select test.eq('Free pays the usual commission', (app.quote(l, current_date + 3, current_date + 3) ->> 'commission_bps')::integer, app.setting_int('lister_commission_percent') * 100) from app.listing l where l.id = :'l1';
select app.api('purchase_begin', jsonb_build_object('account_id', :'lister', 'kind', 'lister_plan', 'package', 'plus', 'token_sha256', encode(sha256('plans-1'::bytea), 'hex'))) ->> 'reference' as ref \gset
update app.payment_request set status = 'paid' where reference = :'ref';
select test.eq('Plus is live', (app.lister_plan(:'lister')).id, 'plus');
select test.ok('Plus raises the listing limit', (app.api('listing_start', jsonb_build_object('account_id', :'lister')) ->> 'id') is not null);
select test.eq('and takes 2 points off the commission from the next quote', (app.quote(l, current_date + 3, current_date + 3) ->> 'commission_bps')::integer, app.setting_int('lister_commission_percent') * 100 - 200) from app.listing l where l.id = :'l1';
select test.eq('Plus brings 7 featured days a month', app.plan_featured_left(:'lister'), 7);
select app.api('purchase_begin', jsonb_build_object('account_id', :'lister', 'kind', 'featured', 'pay', 'plan', 'listing_id', :'l1', 'days', '5'));
select test.ok('plan days feature a listing', app.featured_at(:'l1') and app.plan_featured_left(:'lister') = 2);
select test.throws('beyond the plan days is refused', format($$select app.api('purchase_begin', '{"account_id": "%s", "kind": "featured", "pay": "plan", "listing_id": "%s", "days": "3"}')$$, :'lister', :'l1'), '2 featured days left');
select test.throws('the same plan cannot be bought twice', format($$select app.api('purchase_begin', '{"account_id": "%s", "kind": "lister_plan", "package": "plus", "token_sha256": "%s"}')$$, :'lister', encode(sha256('plans-2'::bytea), 'hex')), 'already');
-- the renewal fails: the plan keeps working for the grace days, then ends gently
update app.subscription set period_end = now() - interval '1 minute' where account_id = :'lister';
select (app.api('plans_due', '{}') -> 'due' -> 0 ->> 'id') as sub \gset
select app.api('plan_renewed', jsonb_build_object('id', :'sub', 'ok', false, 'error', 'Your card was declined.'));
select test.eq('within the grace days Plus still applies', (app.lister_plan(:'lister')).id, 'plus');
update app.subscription set failed_at = now() - interval '8 days' where id = :'sub';
select app.api('plans_due', '{}');
select test.eq('after the grace days the lister is on Free', (app.lister_plan(:'lister')).id, 'free');
select test.eq('and every listing stays live', (select count(*) from app.listing where account_id = :'lister' and status = 'published')::integer, 10);
select test.eq('the commission is back to the usual', (app.quote(l, current_date + 3, current_date + 3) ->> 'commission_bps')::integer, app.setting_int('lister_commission_percent') * 100) from app.listing l where l.id = :'l1';
select app.door(:'adm', 'aal2', 'admin_do', 'plan_grant', jsonb_build_object('email', 'planlister@example.test', 'product', 'lister_pro', 'until', (current_date + 60)::text));
select test.eq('Admin gives Pro by hand with an end date', (app.lister_plan(:'lister')).id, 'pro');
select app.door(:'adm', 'aal2', 'admin_do', 'lister_package_set', '{"id": "plus", "price": "24", "listing_limit": "60", "commission_off": "2.5", "featured_days": "10"}');
select test.eq('Admin changes a plan', (select price_cents || '/' || listing_limit || '/' || commission_off_bps from app.lister_package where id = 'plus'), '2400/60/250');
select test.throws('the Free plan stays free', format($$select app.door(%L, 'aal2', 'admin_do', 'lister_package_set', '{"id": "free", "price": "5", "listing_limit": "10"}')$$, :'adm'), 'stays free');
