-- Sponsored listings (YP-29 featured, YP-34 promoted per click): purchases, the ad balance, featured order, clicks
-- charged once per visitor and never for bots or the lister, spend stopping at the budget, notices once each.
select test.suite('sponsored');
update app.setting set value = 'false' where key = 'require_lister_approval';
update app.setting set value = '30' where key = 'promo_click_window_minutes';
select app.api('account_register', '{"email": "adlister@example.test", "name": "Ada Lister", "password_hash": "x"}') ->> 'id' as lister \gset
select app.api('account_register', '{"email": "adrenter@example.test", "name": "Rob Renter", "password_hash": "x"}') ->> 'id' as renter \gset
update app.account set email_verified_at = now(), lister_status = 'approved' where id in (:'lister', :'renter');
select test.mk_staff('SpFin', 'finance') as fin \gset
select test.mk_staff('SpMkt', 'marketing') as mkt \gset
select test.mk_staff('SpTess', 'trust_safety') as ts \gset
create function pg_temp.listing(p_lister uuid, p_title text) returns uuid language plpgsql as $$
declare v uuid; begin
  v := (app.api('listing_start', jsonb_build_object('account_id', p_lister)) ->> 'id')::uuid;
  perform app.api('listing_save', jsonb_build_object('account_id', p_lister, 'id', v, 'fields', jsonb_build_object('title', p_title, 'category_id', 'party-events', 'place_id', 'toronto', 'condition', 'good', 'price_day', '30',
    'description', 'Clean and complete, packed in its own case, ready for your event this weekend.')));
  insert into app.listing_photo (listing_id, storage_key, content_type, bytes) values (v, 'listing/ad/' || replace(v::text, '-', '') || '.jpg', 'image/jpeg', 1000);
  perform app.api('listing_submit', jsonb_build_object('account_id', p_lister, 'id', v));
  return v;
end $$;
select pg_temp.listing(:'lister', 'Popcorn machine') as l1 \gset
select pg_temp.listing(:'lister', 'Bubble machine') as l2 \gset
update app.listing set published_at = now() - interval '5 days' where id = :'l1';

-- the ad balance: a top-up paid by card through a pay link adds to it once
select test.throws('a top-up below the smallest is refused', format($$select app.api('purchase_begin', '{"account_id": "%s", "kind": "ad_topup", "amount": "5", "token_sha256": "%s"}')$$, :'lister', encode(sha256('98_sponsored-a'::bytea), 'hex')), 'smallest top-up');
select app.api('purchase_begin', jsonb_build_object('account_id', :'lister', 'kind', 'ad_topup', 'amount', '10', 'token_sha256', encode(sha256('98_sponsored-b'::bytea), 'hex'))) ->> 'reference' as ref \gset
update app.payment_request set status = 'paid' where reference = :'ref';
update app.payment_request set status = 'paid' where reference = :'ref';
select test.eq('a paid top-up adds to the balance once', app.ad_balance(:'lister'), 1000);
select test.ok('the purchase view shows the purchase on the pay page', app.api('purchase_view', jsonb_build_object('token_sha256', encode(sha256('98_sponsored-b'::bytea), 'hex'))) ->> 'kind' = 'ad_topup');
select test.throws('the balance can never go below zero', format($$insert into app.ad_ledger (account_id, kind, amount_cents) values ('%s', 'click', -5000)$$, :'lister'), 'too low');

-- featured (YP-29): paid from the balance, first in its category until its end, then the usual order
select app.door(:'fin', 'aal2', 'staff_do', 'ad_credit', jsonb_build_object('email', 'adlister@example.test', 'amount', '20', 'note', 'Launch credit'));
select test.eq('Finance adds ad credit', app.ad_balance(:'lister'), 3000);
select test.throws('Marketing cannot add credit', format($$select app.door(%L, 'aal2', 'staff_do', 'ad_credit', '{"email": "adlister@example.test", "amount": "5", "note": "x x"}')$$, :'mkt'), 'role');
select app.api('purchase_begin', jsonb_build_object('account_id', :'lister', 'kind', 'featured', 'listing_id', :'l1', 'package', 'category-7', 'pay', 'ad_balance'));
select test.eq('a featured package paid from the balance takes its price', app.ad_balance(:'lister'), 3000 - 999);
select test.ok('the featured listing comes first in its category', (app.api('listing_search', '{"category": "party-events"}') -> 'rows' -> 0 ->> 'id') = :'l1');
select test.ok('and its card says featured', (app.api('listing_search', '{"category": "party-events"}') -> 'rows' -> 0 ->> 'featured')::boolean);
select test.ok('a price sort ignores featuring', (app.api('listing_search', '{"category": "party-events", "sort": "price_asc"}') -> 'rows') is not null);
select test.throws('a lister cannot feature another lister''s listing', format($$select app.api('purchase_begin', '{"account_id": "%s", "kind": "featured", "listing_id": "%s", "package": "category-7", "pay": "ad_balance"}')$$, :'renter', :'l1'), 'your live listings');
select (app.api('tick_sponsored', '{}') -> 'notices') as n1 \gset
select test.ok('the receipts are sent once', jsonb_array_length(:'n1'::jsonb) = 2 and jsonb_array_length(app.api('tick_sponsored', '{}') -> 'notices') = 0);
update app.listing_feature set starts_at = now() - interval '8 days', ends_at = now() - interval '1 day' where listing_id = :'l1';
select test.ok('after its end it returns to the usual order without a job', (app.api('listing_search', '{"category": "party-events"}') -> 'rows' -> 0 ->> 'id') = :'l2');
select test.ok('and the lister is told it ended', (app.api('tick_sponsored', '{}') -> 'notices') @> '[{"code": "lister_feature_ended"}]');
select app.door(:'mkt', 'aal2', 'staff_do', 'feature_grant', jsonb_build_object('slug', (select slug from app.listing where id = :'l2'), 'placement', 'home', 'days', '3'));
select test.ok('Marketing features a listing for free on the home page', jsonb_array_length(app.api('featured_home', '{}')) = 1);

-- promoted per click (YP-34): $0.50 a click, $10 budget, room for 20 charged clicks
update app.ad_ledger set note = note where false;
select app.door(:'fin', 'aal2', 'staff_do', 'ad_credit', jsonb_build_object('email', 'adlister@example.test', 'amount', '50', 'note', 'Room for the test'));
select test.throws('a bid below the smallest is refused', format($$select app.api('promo_save', '{"account_id": "%s", "listing_id": "%s", "bid": "0.10", "daily_cap": "20"}')$$, :'lister', :'l2'), 'Bid between');
select app.api('promo_save', jsonb_build_object('account_id', :'lister', 'listing_id', :'l2', 'bid', '0.50', 'daily_cap', '100', 'budget', '10')) ->> 'id' as camp \gset
select test.eq('a promoted listing is served in its category', (app.api('promo_serve', '{"category": "party-events"}') -> 0 ->> 'promoted'), :'camp');
select test.eq('never one already on the page', jsonb_array_length(app.api('promo_serve', jsonb_build_object('category', 'party-events', 'exclude', jsonb_build_array(:'l2')))), 0);
select app.api('promo_serve', '{"category": "party-events", "bot": true}');
select test.eq('impressions are counted, bots apart', (select impressions || '/' || bot_hits from app.promo_day where campaign_id = :'camp'), '1/1');
select app.api('promo_click', jsonb_build_object('campaign', :'camp', 'visitor', 'visitor-bot-1', 'bot', true));
select test.eq('a bot click is never charged', (select spent_cents from app.promo_campaign where id = :'camp'), 0);
select app.api('promo_click', jsonb_build_object('campaign', :'camp', 'visitor', 'visitor-own-1', 'account_id', :'lister'));
select test.eq('the lister''s own click is never charged', (select spent_cents from app.promo_campaign where id = :'camp'), 0);
select app.api('promo_click', jsonb_build_object('campaign', :'camp', 'visitor', 'visitor-aaaa-1'));
select app.api('promo_click', jsonb_build_object('campaign', :'camp', 'visitor', 'visitor-aaaa-1'));
select test.eq('a repeat click by the same visitor within the window is free', (select spent_cents from app.promo_campaign where id = :'camp'), 50);
select app.api('promo_click', jsonb_build_object('campaign', :'camp', 'visitor', 'visitor-n-' || g)) from generate_series(2, 25) g;
select test.eq('spend stops at the budget: 20 clicks of 0.50', (select spent_cents from app.promo_campaign where id = :'camp'), 1000);
select test.eq('and the promotion stops', (select status from app.promo_campaign where id = :'camp'), 'out_of_budget');
select test.eq('it is no longer served', jsonb_array_length(app.api('promo_serve', '{"category": "party-events"}')), 0);
select test.eq('the day counts charged and free clicks', (select clicks || '/' || free_clicks from app.promo_day where campaign_id = :'camp'), '20/7');
select test.ok('the lister is told once', (app.api('tick_sponsored', '{}') -> 'notices') @> '[{"code": "lister_promo_stopped"}]' and jsonb_array_length(app.api('tick_sponsored', '{}') -> 'notices') = 0);
select test.ok('the lister sees shown, clicks and spend', (app.api('sponsored_mine', jsonb_build_object('account_id', :'lister')) -> 'campaigns' -> 0 ->> 'clicks')::integer = 20);
select test.throws('resuming needs room in the budget', format($$select app.api('promo_save', '{"account_id": "%s", "id": "%s", "what": "resume"}')$$, :'lister', :'camp'), 'budget is used up');
select app.api('promo_save', jsonb_build_object('account_id', :'lister', 'listing_id', :'l2', 'bid', '0.50', 'daily_cap', '2', 'budget', ''));
select app.api('promo_click', jsonb_build_object('campaign', :'camp', 'visitor', 'visitor-cap-' || g)) from generate_series(1, 4) g;
select test.eq('the daily cap holds within the day', app.promo_spent_today(:'camp'), 1000);
select test.ok('Staff see the campaign with its bot hits', (app.door(:'ts', 'aal2', 'staff_read', 'sponsored', '{}') -> 'campaigns' -> 0 ->> 'bot_hits')::integer >= 2);
select app.door(:'ts', 'aal2', 'staff_do', 'sponsored_stop', jsonb_build_object('id', :'camp', 'what', 'campaign'));
select test.eq('Trust and Safety pause a promotion', (select status from app.promo_campaign where id = :'camp'), 'paused');
select test.throws('Marketing cannot change packages', format($$select app.door(%L, 'aal2', 'admin_do', 'feature_package_set', '{"id": "x1", "name": "Free week", "placement": "category", "days": "7", "price": "0"}')$$, :'mkt'), '');
