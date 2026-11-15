-- YP-24 catalog, YP-25 quote requests, YP-26 price rules, YP-27 compare, YP-28 collections, slider and recommendations.
select test.suite('market_tools');
update app.setting set value = 'false' where key = 'require_lister_approval';
select app.api('account_register', '{"email": "mtlister@example.test", "name": "Mira Tool", "password_hash": "x"}') ->> 'id' as ml \gset
update app.account set email_verified_at = now(), lister_status = 'approved' where id = :'ml';
select app.api('account_register', '{"email": "mtlister2@example.test", "name": "Nico Two", "password_hash": "x"}') ->> 'id' as ml2 \gset
update app.account set email_verified_at = now(), lister_status = 'approved' where id = :'ml2';
select app.api('account_register', '{"email": "mtrenter@example.test", "name": "Rosa Quote", "password_hash": "x"}') ->> 'id' as mr \gset
update app.account set email_verified_at = now() where id = :'mr';
select test.mk_staff('MtMkt', 'marketing') as mkt \gset
select test.mk_staff('MtSup', 'support') as sup \gset

-- YP-24: a listing from the catalog, a request for a new item, Marketing answers
select id as drill from app.catalog_item where name like 'Cordless drill%' \gset
select app.api('catalog_use', jsonb_build_object('account_id', :'ml', 'item_id', :'drill')) ->> 'id' as d1 \gset
select test.eq('a listing from the catalog takes its name', (select title from app.listing where id = :'d1'), 'Cordless drill driver, 18 volt');
select test.eq('and its low price', (select price_day_cents from app.listing where id = :'d1'), 1500);
select test.eq('and remembers the item', (select catalog_item_id from app.listing where id = :'d1'), :'drill'::uuid);
select test.throws('a renter cannot ask for catalog items', format($$select app.api('catalog_request', '{"account_id": "%s", "name": "Tile saw", "category_id": "tools"}')$$, :'mr'), 'approved listers');
select test.throws('an item already in the catalog is refused', format($$select app.api('catalog_request', '{"account_id": "%s", "name": "four person dome tent", "category_id": "outdoor-camping"}')$$, :'ml'), 'in the catalog already');
select app.api('catalog_request', jsonb_build_object('account_id', :'ml', 'name', 'Wet tile saw', 'category_id', 'tools', 'specs', 'Seven inch wet tile saw with a stand.', 'price_low', '30', 'price_high', '55')) as creq \gset
select test.eq('the team is emailed about the request', :'creq'::jsonb -> 'notices' -> 0 ->> 'code', 'staff_catalog_request');
select test.ok('a to do waits for Marketing', exists (select 1 from app.todo where subject = 'catalog:' || (:'creq'::jsonb ->> 'id') and role = 'marketing' and done_at is null));
select test.throws('Support cannot decide catalog requests', format($$select app.door(%L, 'aal2', 'staff_do', 'catalog_decide', '{"id": "%s", "approve": true}')$$, :'sup', :'creq'::jsonb ->> 'id'), 'role');
select test.throws('a decline needs a reason', format($$select app.door(%L, 'aal2', 'staff_do', 'catalog_decide', '{"id": "%s", "approve": false}')$$, :'mkt', :'creq'::jsonb ->> 'id'), 'reason');
select test.eq('approving tells the lister', app.door(:'mkt', 'aal2', 'staff_do', 'catalog_decide', jsonb_build_object('id', :'creq'::jsonb ->> 'id', 'approve', true)) -> 'notices' -> 0 ->> 'code', 'lister_catalog_decided');
select test.eq('the approved item is in the catalog', (select status from app.catalog_item where id = (:'creq'::jsonb ->> 'id')::uuid), 'active');
select test.throws('a stock photo key is built by the server', format($$select app.door(%L, 'aal2', 'staff_do', 'catalog_photo_add', '{"item_id": "%s", "key": "../x.jpg", "content_type": "image/jpeg", "bytes": 10}')$$, :'mkt', :'drill'), 'not saved');

-- listings to work with
update app.listing set status = 'published', slug = 'mt-drill-one', place_id = 'toronto', published_at = now() where id = :'d1';
select app.api('catalog_use', jsonb_build_object('account_id', :'ml2', 'item_id', :'drill')) ->> 'id' as d2 \gset
update app.listing set status = 'published', slug = 'mt-drill-two', place_id = 'toronto', price_day_cents = 2000, units = 3, published_at = now() where id = :'d2';

-- YP-26: price rules, a cap and a floor
select test.eq('no rule, no change', (app.quote((select l from app.listing l where id = :'d1'), current_date + 30, current_date + 30) ->> 'subtotal_cents')::integer, 1500);
select test.throws('a rule needs a percent that is not 0', format($$select app.api('price_rule_save', '{"account_id": "%s", "name": "Nothing", "kind": "weekday", "weekdays": "6", "percent": "0"}')$$, :'ml'), 'not 0');
select app.api('price_rule_save', jsonb_build_object('account_id', :'ml', 'name', 'Summer', 'kind', 'season', 'start_date', current_date + 20, 'end_date', current_date + 40, 'percent', '20', 'listing_id', :'d1'));
select test.eq('a season rule raises the day price', (app.quote((select l from app.listing l where id = :'d1'), current_date + 30, current_date + 30) ->> 'subtotal_cents')::integer, 1800);
select test.eq('and the quote says by how much', app.quote((select l from app.listing l where id = :'d1'), current_date + 30, current_date + 30) ->> 'price_adjust_percent', '20');
select test.eq('outside the season the price is plain', (app.quote((select l from app.listing l where id = :'d1'), current_date + 50, current_date + 50) ->> 'subtotal_cents')::integer, 1500);
select test.throws('another lister''s listing is refused', format($$select app.api('price_rule_save', '{"account_id": "%s", "name": "Mine", "kind": "lead", "lead_min_days": "0", "lead_max_days": "2", "percent": "10", "listing_id": "%s"}')$$, :'ml2', :'d1'), 'not found');
select test.throws('Support cannot set team rules', format($$select app.door(%L, 'aal2', 'staff_do', 'price_rule_save', '{"name": "Rush", "kind": "lead", "lead_min_days": "0", "lead_max_days": "2", "percent": "300"}')$$, :'sup'), 'role');
select app.door(:'mkt', 'aal2', 'staff_do', 'price_rule_save', jsonb_build_object('name', 'Last minute tools', 'kind', 'lead', 'lead_min_days', '0', 'lead_max_days', '60', 'percent', '300', 'category_id', 'tools')) as tr \gset
select test.eq('listers with live listings in the category are told', :'tr'::jsonb -> 'notices' -> 0 ->> 'code', 'lister_price_rule_team');
select test.eq('the cap holds the rise (100 percent)', (app.quote((select l from app.listing l where id = :'d2'), current_date + 50, current_date + 50) ->> 'subtotal_cents')::integer, 4000);
update app.price_rule set percent = -90 where id = (:'tr'::jsonb ->> 'id')::uuid;
select test.eq('the floor holds the fall (minus 50 percent)', (app.quote((select l from app.listing l where id = :'d2'), current_date + 50, current_date + 50) ->> 'subtotal_cents')::integer, 1000);
select test.eq('the lister''s season comes before the team''s rule on its days', app.quote((select l from app.listing l where id = :'d1'), current_date + 30, current_date + 30) ->> 'price_adjust_percent', '-50');
select app.door(:'mkt', 'aal2', 'staff_do', 'price_rule_save', jsonb_build_object('id', :'tr'::jsonb ->> 'id', 'remove', true));
select test.eq('an agreed price is never moved by rules', (app.quote((select l from app.listing l where id = :'d1'), current_date + 30, current_date + 31, 1, null, 2500) ->> 'subtotal_cents')::integer, 2500);

-- YP-25: a quote request to the listers of the category, replies, the renter accepts one
select test.throws('a quote request needs details', format($$select app.api('rfq_create', '{"account_id": "%s", "category_id": "tools", "title": "Drills", "details": "short", "start": "%s"}')$$, :'mr', current_date + 3), 'Describe');
select app.api('rfq_create', jsonb_build_object('account_id', :'mr', 'category_id', 'tools', 'place_id', 'toronto', 'title', 'Two drills for a weekend build', 'details', 'Two cordless drills with spare batteries for a deck build over the weekend.',
  'quantity', '2', 'start', current_date + 3, 'end', current_date + 4)) as rfq \gset
select test.eq('it goes to the listers of the category', (:'rfq'::jsonb ->> 'listers')::bigint, least(25, (select count(distinct l.account_id) from app.listing l join app.account o on o.id = l.account_id where l.status = 'published' and l.category_id = 'tools' and l.account_id <> :'mr' and o.suspended_at is null and o.deleted_at is null)));
select test.ok('both listers here are among them', (select count(*) from app.quote_invite where quote_request_id = (:'rfq'::jsonb ->> 'id')::uuid and lister_id in (:'ml', :'ml2')) = 2);
select test.eq('the listers are emailed', :'rfq'::jsonb -> 'notices' -> 1 ->> 'code', 'lister_rfq_new');
select test.eq('the renter gets a receipt', :'rfq'::jsonb -> 'notices' -> 0 ->> 'code', 'renter_rfq_sent');
select test.throws('a lister cannot quote with another lister''s listing', format($$select app.api('rfq_reply', '{"account_id": "%s", "id": "%s", "listing_id": "%s", "price": "60"}')$$, :'ml2', :'rfq'::jsonb ->> 'id', :'d1'), 'your live listings');
select test.eq('a reply tells the renter', app.api('rfq_reply', jsonb_build_object('account_id', :'ml2', 'id', :'rfq'::jsonb ->> 'id', 'listing_id', :'d2', 'price', '70', 'note', 'Both come with two batteries.')) -> 'notices' -> 0 ->> 'code', 'renter_rfq_reply');
select app.api('rfq_reply', jsonb_build_object('account_id', :'ml', 'id', :'rfq'::jsonb ->> 'id', 'listing_id', :'d1', 'price', '55'));
select test.eq('the renter sees both replies, lowest first', (app.api('rfq_mine', jsonb_build_object('account_id', :'mr')) -> 'quotes' -> 0 -> 'replies' -> 0 ->> 'price_cents')::integer, 5500);
select test.eq('a reply masks contact details', (select note from app.quote_reply where lister_id = :'ml2'), 'Both come with two batteries.');
select id as rp2 from app.quote_reply where lister_id = :'ml2' \gset
select app.api('rfq_accept', jsonb_build_object('account_id', :'mr', 'id', :'rfq'::jsonb ->> 'id', 'reply_id', :'rp2')) as acc \gset
select test.eq('accepting makes a rental waiting for payment', (select status from app.rent_request where id = (:'acc'::jsonb ->> 'request_id')::uuid), 'accepted');
select test.eq('at the quoted price', (select subtotal_cents from app.rent_request where id = (:'acc'::jsonb ->> 'request_id')::uuid), 7000);
select test.eq('for the quantity asked', (select units from app.rent_request where id = (:'acc'::jsonb ->> 'request_id')::uuid), 2);
select test.eq('the renter is asked to sign and pay', :'acc'::jsonb -> 'notices' -> 0 ->> 'code', 'rent_request_accepted');
select test.eq('the chosen lister is told', :'acc'::jsonb -> 'notices' -> 1 ->> 'code', 'lister_rfq_accepted');
select test.eq('the other lister is told it went elsewhere', :'acc'::jsonb -> 'notices' -> 2 ->> 'code', 'lister_rfq_closed');
select test.throws('a closed request takes no more replies', format($$select app.api('rfq_reply', '{"account_id": "%s", "id": "%s", "listing_id": "%s", "price": "50"}')$$, :'ml', :'rfq'::jsonb ->> 'id', :'d1'), 'closed');
select app.api('rfq_create', jsonb_build_object('account_id', :'mr', 'category_id', 'tools', 'title', 'A tile saw for a day', 'details', 'One wet tile saw for a bathroom floor, one day.', 'start', current_date + 5)) ->> 'id' as rfq2 \gset
update app.quote_request set expires_at = now() - interval '1 minute' where id = :'rfq2';
select test.ok('the tick closes it and tells the renter', exists (select 1 from jsonb_array_elements(app.api('tick_trust', '{}') -> 'notices') n where n ->> 'code' = 'renter_rfq_expired'));
select test.ok('Support see quote requests', jsonb_array_length(app.door(:'sup', 'aal2', 'staff_read', 'quotes', '{}')) >= 2);

-- YP-27: compare
select test.eq('compare returns the listings in the order given', app.api('compare', '{"slugs": ["mt-drill-two", "mt-drill-one"]}') -> 0 ->> 'slug', 'mt-drill-two');
select test.throws('a fifth listing is refused', $$select app.api('compare', '{"slugs": ["aaa", "bbb", "ccc", "ddd", "eee"]}')$$, 'up to 4');

-- YP-28: collections, the slider and recommendations
select test.throws('Support cannot curate', format($$select app.door(%L, 'aal2', 'staff_do', 'collection_save', '{"title": "Deck build kit"}')$$, :'sup'), 'role');
select test.throws('an unknown listing address is refused', format($$select app.door(%L, 'aal2', 'staff_do', 'collection_save', '{"title": "Deck build kit", "listings": "https://ajar.rent/listing/no-such-thing"}')$$, :'mkt'), 'no-such-thing');
select app.door(:'mkt', 'aal2', 'staff_do', 'collection_save', jsonb_build_object('title', 'Deck build kit', 'status', 'live', 'listings', E'https://ajar.rent/listing/mt-drill-one\nmt-drill-two')) as col \gset
select test.eq('a collection gets its address from the title', :'col'::jsonb ->> 'slug', 'deck-build-kit');
select test.eq('listers in a live collection are told', jsonb_array_length(:'col'::jsonb -> 'notices'), 2);
select test.eq('saving again tells nobody twice', jsonb_array_length(app.door(:'mkt', 'aal2', 'staff_do', 'collection_save', jsonb_build_object('id', :'col'::jsonb ->> 'id', 'listings', 'mt-drill-two')) -> 'notices'), 0);
select test.eq('the public page lists its live listings', jsonb_array_length(app.api('collection_get', '{"slug": "deck-build-kit"}') -> 'listings'), 1);
select test.eq('live collections with listings are listed', app.api('collections', '{}') -> 0 ->> 'slug', 'deck-build-kit');
select app.door(:'mkt', 'aal2', 'staff_do', 'slide_save', jsonb_build_object('title', 'Build a deck this spring', 'collection_id', :'col'::jsonb ->> 'id'));
select test.eq('the slide links to its collection', app.api('home_slides', '{}') -> 0 ->> 'href', '/collections/deck-build-kit');
select app.door(:'mkt', 'aal2', 'staff_do', 'slide_save', jsonb_build_object('title', 'Not yet', 'link_path', '/rent', 'starts_on', current_date + 10));
select test.eq('a slide waits for its first day', jsonb_array_length(app.api('home_slides', '{}')), 1);
select test.throws('a listing cannot suggest itself', format($$select app.door(%L, 'aal2', 'staff_do', 'reco_save', '{"listing": "mt-drill-one", "recos": "mt-drill-one"}')$$, :'mkt'), 'same listing');
select app.door(:'mkt', 'aal2', 'staff_do', 'reco_save', '{"listing": "mt-drill-one", "recos": "mt-drill-two"}');
select test.eq('the listing page shows the suggestion', app.api('listing_recos', '{"slug": "mt-drill-one"}') -> 0 ->> 'slug', 'mt-drill-two');
update app.collection set status = 'draft' where slug = 'deck-build-kit';
select test.eq('a draft collection is not public', app.api('collection_get', '{"slug": "deck-build-kit"}'), null::jsonb);
