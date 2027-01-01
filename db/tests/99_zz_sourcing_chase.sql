-- REQ-105 (Almash REQ-105), end to end in one region (Ottawa): rental businesses imported from an OpenStreetMap
-- answer (the committed fixture), free unclaimed accounts, claim emails held while sending is off, a renter's request,
-- no answer, the chase to the closest similar item again and again, the leads dashboard and the notices. The GTA rules
-- are checked on a Toronto fixture. This file runs last: the chase picks up every new request in the database.
select test.suite('sourcing and the lead chase');
\set ottawa `cat data/sourcing/ottawa-osm-fixture.json`
\set toronto `cat data/sourcing/toronto-osm-fixture.json`

-- settings default to off: no import on the tick, no email to a business
select test.eq('the import is on (owner decision Dec 22)', app.setting_bool('sourcing_on'), true);
select test.eq('for the Greater Toronto Area only', app.setting_bool('sourcing_gta_only'), true);
select test.ok('the first due place is in the GTA', (select gta from app.place where id = app.api('source_region_due') ->> 'place_id'));
update app.source_region r set next_run_at = now() + interval '7 days' from app.place pl where pl.id = r.place_id and pl.gta;
select test.ok('with the GTA done, no other place is due', app.api('source_region_due') = 'null'::jsonb or app.api('source_region_due') is null);
update app.setting set value = 'false' where key = 'sourcing_gta_only';
select test.ok('with the limit off, the rest of Ontario is due', (select not gta from app.place where id = app.api('source_region_due') ->> 'place_id'));
update app.setting set value = 'true' where key = 'sourcing_gta_only';
update app.setting set value = 'false' where key = 'sourcing_on';
select test.eq('business emails are off by default', app.setting_bool('sourced_claim_email_on'), false);
select test.ok('no place is due while the import is off', app.api('source_region_due') = 'null'::jsonb or app.api('source_region_due') is null);

-- GTA rules: boats in the GTA belong to Boook.ca, cars to the cars-for-rent page; elsewhere Ajar works as usual
select test.ok('a GTA boat request is routed', app.region_routed('boats-watercraft', 'toronto'));
select test.ok('an Ottawa boat request stays on Ajar', not app.region_routed('boats-watercraft', 'ottawa'));
select test.eq('the public route list names Boook.ca', app.api('region_routes') #>> '{0,site}', 'Boook.ca');
select app.api('source_import', jsonb_build_object('place_id', 'toronto', 'source', 'fixture', 'data', :'toronto'::jsonb)) as tor \gset
select test.eq('in the GTA the boat and car businesses are left to the other sites', (:'tor'::jsonb ->> 'routed')::integer, 2);
select test.eq('in the GTA the tool business is imported', (:'tor'::jsonb ->> 'businesses')::integer, 1);

select app.api('source_import', jsonb_build_object('place_id', 'burlington', 'source', 'fixture', 'data',
  '{"elements": [{"type": "node", "id": 9200, "lat": 43.2557, "lon": -79.8711, "tags": {"name": "Sample Hamilton Tools", "shop": "tool_hire"}}, {"type": "node", "id": 9201, "lat": 43.3255, "lon": -79.7990, "tags": {"name": "Sample Burlington Tools", "shop": "tool_hire"}}]}'::jsonb)) as burl \gset
select test.eq('a business past the edge of the GTA is left out', (select string_agg(source_ref, ',') from app.source_business where source_ref in ('node/9200', 'node/9201')), 'node/9201');
select app.api('source_import', jsonb_build_object('place_id', 'toronto', 'source', 'fixture', 'data',
  '{"elements": [{"type": "node", "id": 9210, "lat": 43.5890, "lon": -79.6441, "tags": {"name": "Sample Mississauga Tools", "shop": "tool_hire"}}, {"type": "node", "id": 9211, "tags": {"name": "Sample Nowhere Tools", "shop": "tool_hire"}}]}'::jsonb));
select test.eq('the town it is filed under counts it', (select businesses from app.source_region where place_id = 'mississauga'), 1);
select test.eq('a business found from Toronto is filed under its nearest town', (select b.place_id || '/' || a.place_id from app.source_business b join app.account a on a.id = b.account_id where b.source_ref = 'node/9210'), 'mississauga/mississauga');
select test.eq('one with no position stays with the place searched', (select place_id from app.source_business where source_ref = 'node/9211'), 'toronto');

select app.api('source_region_failed', jsonb_build_object('place_id', 'toronto', 'error', 'not reached'));
select test.ok('a place the map did not answer for is due again within the hour', (select next_run_at between now() + interval '59 minutes' and now() + interval '61 minutes' from app.source_region where place_id = 'toronto'));

-- only real businesses: a share dock without a network tag is skipped, a bike shop that rents and a rental shop are in
select app.api('source_import', jsonb_build_object('place_id', 'toronto', 'source', 'fixture', 'data', '{"elements": [
  {"type": "node", "id": 9220, "lat": 43.65, "lon": -79.38, "tags": {"name": "First St / Second St", "amenity": "bicycle_rental", "capacity": "19"}},
  {"type": "node", "id": 9221, "lat": 43.65, "lon": -79.38, "tags": {"name": "Sample Park", "amenity": "bicycle_rental", "operator": "Sample Bike Share", "website": "https://share.example.test"}},
  {"type": "node", "id": 9222, "lat": 43.65, "lon": -79.38, "tags": {"name": "Sample Cycle Shop", "shop": "bicycle", "service:bicycle:rental": "yes"}},
  {"type": "node", "id": 9223, "lat": 43.65, "lon": -79.38, "tags": {"name": "Sample Rent All", "shop": "rental"}},
  {"type": "node", "id": 9224, "lat": 43.65, "lon": -79.38, "tags": {"name": "Sample Car Rentals", "shop": "rental"}}]}'::jsonb));
select test.eq('docks and car rentals stay out, real shops come in', (select string_agg(b.source_ref || ' ' || i.title, ', ' order by b.source_ref) from app.source_business b join app.source_item i on i.business_id = b.id where b.source_ref ~ '^node/922'), 'node/9222 Bike rental, node/9223 General equipment rental');
select i.id as hid from app.source_item i join app.source_business b on b.id = i.business_id where b.source_ref = 'node/9223' \gset
update app.source_business set listed = false where source_ref = 'node/9223';
select test.eq('a hidden entry is on no page', jsonb_array_length(app.api('source_items', jsonb_build_object('item_id', :'hid'))), 0);
select app.api('source_import', jsonb_build_object('place_id', 'toronto', 'source', 'fixture', 'data', '{"elements": [{"type": "node", "id": 9223, "lat": 43.65, "lon": -79.38, "tags": {"name": "Sample Rent All", "shop": "rental"}}]}'::jsonb));
select test.eq('the next run lists it when it passes', jsonb_array_length(app.api('source_items', jsonb_build_object('item_id', :'hid'))), 1);

select test.ok('Centre, Services and Svc are one shop, another word is another shop (0126)', app.source_name_key('Sample''s Rental Centre') = app.source_name_key('SAMPLES RENTAL SVC') and app.source_name_key('Samples Rental Services') = app.source_name_key('Samples Rental') and app.source_name_key('Samples Rental') <> app.source_name_key('Samples Tent Rental'));
select test.ok('an advertising firm is not a rental shop (0126)', not app.source_is_business('{"name": "Sample Street Ads", "shop": "rental"}') and app.source_is_business('{"name": "Sample Adventures", "shop": "rental"}'));

-- Overture Maps (0125): doubtful entries are kept hidden, one shop is listed once, no email leaves, the towns' schedule is untouched
select next_run_at as reg_next from app.source_region where place_id = 'toronto' \gset
select app.api('source_import', '{"place_id": "toronto", "source": "overture", "data": {"elements": [
  {"type": "overture", "id": "t1", "lat": 43.70, "lon": -79.40, "listed": true, "tags": {"name": "Sample Tent Rentals Inc.", "shop": "rental", "rental": "party", "phone": "+1 555 010 0101", "email": "tents@example.test", "addr:city": "Toronto"}},
  {"type": "overture", "id": "t2", "lat": 43.77, "lon": -79.25, "listed": true, "tags": {"name": "Sample Tent Rentals", "shop": "rental", "rental": "party", "website": "https://www.tents.example.test/scarborough", "addr:city": "Scarborough"}},
  {"type": "overture", "id": "t3", "lat": 43.70, "lon": -79.41, "listed": true, "tags": {"name": "Another Name", "shop": "rental", "rental": "party", "phone": "(555) 010-0101", "addr:city": "Toronto"}},
  {"type": "overture", "id": "t4", "lat": 43.70, "lon": -79.42, "listed": false, "tags": {"name": "Sample Doubtful Holdings", "shop": "rental", "rental": "general", "email": "doubt@example.test"}},
  {"type": "overture", "id": "t5", "lat": 43.6501, "lon": -79.3801, "listed": true, "tags": {"name": "SAMPLE RENT ALL LTD", "shop": "rental", "rental": "tools", "phone": "555-010-0105"}},
  {"type": "overture", "id": "t6", "lat": 43.80, "lon": -79.26, "listed": true, "tags": {"name": "Sample Scarborough Booths", "shop": "rental", "rental": "photo_booth", "website": "https://facebook.com/a", "addr:city": "Scarborough"}},
  {"type": "overture", "id": "t7", "lat": 43.81, "lon": -79.27, "listed": true, "tags": {"name": "Sample Other Booths", "shop": "rental", "rental": "photo_booth", "website": "https://facebook.com/b", "addr:city": "Scarborough"}},
  {"type": "overture", "id": "t8", "lat": 43.2557, "lon": -79.8711, "listed": true, "tags": {"name": "Sample Hamilton Tents", "shop": "rental", "rental": "party", "addr:city": "Hamilton"}}]}}'::jsonb) as ov \gset
select test.eq('new shops, second entries and hidden ones are counted', (:'ov'::jsonb ->> 'new') || '/' || (:'ov'::jsonb ->> 'twins') || '/' || (:'ov'::jsonb ->> 'hidden'), '4/3/1');
select test.eq('each shop is listed once, in the town its address names', (select string_agg(source_ref || ' ' || place_id, ', ' order by source_ref) from app.source_business where source = 'overture' and listed), 'overture/t1 toronto, overture/t6 toronto, overture/t7 toronto');
select test.eq('a second entry fills the gaps of the first', (select website from app.source_business where source_ref = 'overture/t1'), 'https://www.tents.example.test/scarborough');
select test.eq('a shop the map already lists keeps its one entry and gains the phone', (select phone from app.source_business where source_ref = 'node/9223'), '555-010-0105');
select test.eq('only a listed business has a claim email, and it is held', (select string_agg(c.to_email || ' ' || c.status, ',') from app.source_claim_mail c join app.source_business b on b.id = c.business_id where b.source = 'overture'), 'tents@example.test held');
select test.eq('every new account is on a placeholder address', (select count(*) from app.source_business b join app.account a on a.id = b.account_id where b.source = 'overture' and not app.is_placeholder_email(a.email)), 0::bigint);
select test.eq('the doubtful one is on no page', (select count(*) from jsonb_array_elements(app.api('source_items', '{"place_id": "toronto"}')) x where x ->> 'business' = 'Sample Doubtful Holdings'), 0::bigint);
select test.eq('the map schedule of the town is untouched', (select next_run_at from app.source_region where place_id = 'toronto'), :'reg_next'::timestamptz);
-- the map brings in a shop Overture already listed: no second entry; and a removed shop stays removed whatever the source
select app.api('source_import', '{"place_id": "toronto", "source": "fixture", "data": {"elements": [{"type": "node", "id": 9230, "lat": 43.70, "lon": -79.40, "tags": {"name": "Sample Tent Rentals", "shop": "rental", "rental": "party"}}]}}'::jsonb);
select test.eq('the map adds no second entry', (select count(*) from app.source_business where source_ref = 'node/9230'), 0::bigint);
update app.source_business set opted_out_at = now() where source_ref = 'overture/t6';
select app.api('source_import', '{"place_id": "toronto", "source": "fixture", "data": {"elements": [{"type": "node", "id": 9231, "lat": 43.80, "lon": -79.26, "tags": {"name": "Sample Scarborough Booths", "shop": "rental", "rental": "party"}}]}}'::jsonb);
select test.eq('a removed shop does not come back from the other source', (select count(*) from app.source_business where source_ref = 'node/9231'), 0::bigint);
-- the next release: a claimed shop keeps its own words, and a shop the release no longer has is hidden
update app.source_business set claimed_at = now() where source_ref = 'overture/t1';
select app.api('source_import', '{"place_id": "toronto", "source": "overture", "data": {"elements": [
  {"type": "overture", "id": "t1", "lat": 43.70, "lon": -79.40, "listed": false, "tags": {"name": "Changed Name", "shop": "rental", "rental": "tools", "addr:city": "Toronto"}},
  {"type": "overture", "id": "t9", "lat": 43.72, "lon": -79.40, "listed": true, "tags": {"name": "Sample New Lifts", "shop": "rental", "rental": "equipment", "phone": "555-010-0109", "addr:city": "Toronto"}}]}}'::jsonb);
select test.eq('an import never changes a claimed shop', (select b.name || ' ' || b.listed || ' ' || count(i.id) from app.source_business b join app.source_item i on i.business_id = b.id where b.source_ref = 'overture/t1' group by b.id), 'Sample Tent Rentals Inc. true 1');
select test.eq('a shop gone from the release is hidden', (select listed from app.source_business where source_ref = 'overture/t7'), false);
select test.eq('the map lists are not touched by it', (select listed from app.source_business where source_ref = 'node/9223'), true);
update app.source_business set claimed_at = null where source_ref = 'overture/t1';
delete from app.source_claim_mail where to_email = 'tents@example.test';

-- import Ottawa
select app.api('source_import', jsonb_build_object('place_id', 'ottawa', 'source', 'fixture', 'data', :'ottawa'::jsonb)) as imp \gset
select test.eq('five named rental businesses are imported (the bike share dock and the unnamed place are skipped)', (:'imp'::jsonb ->> 'businesses')::integer, 5);
select test.eq('their inventory is imported', (select count(*) from app.source_item i join app.source_business b on b.id = i.business_id where b.place_id = 'ottawa'), 8::bigint);
select test.eq('running it again adds nothing', (app.api('source_import', jsonb_build_object('place_id', 'ottawa', 'source', 'fixture', 'data', :'ottawa'::jsonb)) ->> 'new')::integer, 0);
select test.eq('each business has its free account, unclaimed', (select count(*) from app.source_business b join app.account a on a.id = b.account_id where b.place_id = 'ottawa' and b.claimed_at is null and a.lister_type = 'business' and a.password_hash is null), 5::bigint);
select test.eq('every unclaimed business signs in with a placeholder, never its own email', (select count(*) from app.source_business b join app.account a on a.id = b.account_id where b.place_id = 'ottawa' and app.is_placeholder_email(a.email)), 5::bigint);
select app.api('notify', jsonb_build_object('rows', jsonb_build_array(jsonb_build_object('to', (select a.email from app.source_business b join app.account a on a.id = b.account_id where b.source_ref = 'node/9001'), 'subject', 'Test', 'html', 'x', 'text', 'x', 'code', 'lister_step_nudge')))) as nt \gset
select test.eq('any other email to its account is never sent', (select count(*) from app.notification_outbox where app.is_placeholder_email(to_address) and status = 'queued'), 0::bigint);
select test.ok('it is kept as suppressed', exists (select 1 from app.notification_outbox where app.is_placeholder_email(to_address) and status = 'suppressed'));
select test.eq('the three businesses with an email have a claim email waiting', (select count(*) from app.source_claim_mail c join app.source_business b on b.id = c.business_id where b.place_id = 'ottawa' and c.status = 'held'), 3::bigint);
select test.eq('with sending off, releasing sends nothing', jsonb_array_length(app.api('source_claim_release') -> 'notices'), 0);
select test.eq('and nothing addressed to a business is in the outbox', (select count(*) from app.notification_outbox o where o.to_address in (select email from app.source_business where email is not null)), 0::bigint);
select test.eq('the place shows its rental businesses', jsonb_array_length(app.api('source_items', '{"place_id": "ottawa"}')), 8);

-- 0142: the pass on is on, and reaches only people who are on Ajar. No message of any kind is ever queued to a shop that has not claimed.
create function pg_temp.told(p_ref text) returns bigint language sql as $$
  select (select count(*) from app.notification_outbox o where o.status <> 'suppressed' and o.to_address in (a.email, b.email)) + (select count(*) from app.account_update u where u.account_id = a.id) + (select count(*) from app.text_outbox t where t.account_id = a.id or t.to_phone = b.phone)
       + (select count(*) from app.push_outbox x join app.push_device d on d.id = x.device_id where d.account_id = a.id) + (select count(*) from app.notify_digest_item g where g.account_id = a.id)
    from app.source_business b join app.account a on a.id = b.account_id where b.source_ref = p_ref $$;
create function pg_temp.told_any() returns bigint language sql as $$ select coalesce(sum(pg_temp.told(source_ref)), 0) from app.source_business where claimed_at is null and source_ref <> 'node/9001x' $$;
delete from app.notification_outbox where app.is_placeholder_email(to_address);
delete from app.account_update u using app.source_business b where b.account_id = u.account_id and b.claimed_at is null;
-- even with a phone for alerts on the account, nothing is queued
insert into app.push_device (account_id, token, platform) select account_id, 'tok-unclaimed-shop-9001-long', 'android' from app.source_business where source_ref = 'node/9001';
select test.ok('the pass on is turned on by the release', app.setting_bool('chase_on'));
-- the requests other test files sent are older than the switch, so they stay where they are
update app.setting set updated_at = now() where key = 'chase_on';
select test.eq('while the shop emails stay off', app.setting_bool('sourced_claim_email_on'), false);
-- waking hours: a wait that starts in the evening ends the next morning
select test.eq('an hour asked at 20:30 ends at 8:30', app.waking_add('2026-07-06 20:30 America/Toronto', 60), '2026-07-07 08:30 America/Toronto'::timestamptz);
select test.eq('a request at 3 am starts at 8', app.waking_add('2026-07-06 03:00 America/Toronto', 60), '2026-07-06 09:00 America/Toronto'::timestamptz);
select test.eq('by day it is a plain hour', app.waking_add('2026-07-06 12:00 America/Toronto', 60), '2026-07-06 13:00 America/Toronto'::timestamptz);
update app.setting set value = '0' where key = 'chase_from_hour'; update app.setting set value = '24' where key = 'chase_to_hour';

select test.mk_account('Rhea') as rhea \gset
select i.id as kayak1 from app.source_item i join app.source_business b on b.id = i.business_id where b.source_ref = 'node/9001' and i.tag = 'kayak' \gset
-- a priced Ottawa kayak listing of a member, and a dearer one
select test.mk_account('Kip') as kip \gset
select test.mk_account('Dora') as dora \gset
update app.account set lister_status = 'approved', lister_type = 'individual' where id in (:'kip', :'dora');
select test.mk_listing(:'kip', 'Sit on top kayak with paddle', 3, 'boats-watercraft', 'ottawa', '40') as kl \gset
update app.listing set status = 'published', published_at = now(), slug = 'sit-on-top-kayak-ottawa' where id = :'kl';

select app.api('item_ask_create', jsonb_build_object('phone', '+16135550100', 'account_id', :'rhea', 'item_id', :'kayak1', 'start', current_date + 7, 'end', current_date + 8, 'message', 'Two days on the river, call 613-555-0142')) as ask \gset
select :'ask'::jsonb ->> 'id' as chain \gset
select test.eq('an unclaimed business is not emailed: the only notice tells the renter that our team contacts the shop (0156)', (select string_agg((n ->> 'code') || ' ' || (n #>> '{to,0}'), ',') from jsonb_array_elements(:'ask'::jsonb -> 'notices') n), 'renter_ask_team rhea@example.test');
select test.eq('an item says its kind, for its example picture (0156)', app.api('source_items', jsonb_build_object('item_id', :'kayak1')) #>> '{0,tag}', 'kayak');
select test.eq('nobody on Ajar has it yet', app.ask_reached(:'chain'::uuid), 0);
select test.ok('Support gets a To do to phone it', exists (select 1 from app.todo where subject = 'ask:' || :'chain' and role = 'support'));
select test.ok('staff see the shop and its phone for this renter', (select jsonb_array_length(c -> 'shops') > 0 from jsonb_array_elements(app.chase_counts() -> 'calls') c where c ->> 'chain_id' = :'chain') is not null);
select test.ok('the message is masked', (select message from app.item_ask where id = :'chain'::uuid) not like '%0142%');
select test.throws('the same days twice are refused', format($$select app.api('item_ask_create', '{"phone": "+16135550100", "account_id": "%s", "item_id": "%s", "start": "%s", "end": "%s"}')$$, :'rhea', :'kayak1', current_date + 7, current_date + 7), 'already asked');
select app.item_ask_chase(now()) as c1 \gset
select test.ok('a member with the item is asked at once, as a real rent request', (select request_id is not null and listing_id = :'kl'::uuid from app.item_ask where chain_id = :'chain'::uuid and hop = 1));
select test.ok('its lister gets the usual new request email', exists (select 1 from jsonb_array_elements(:'c1'::jsonb -> 'notices') n where n ->> 'code' = 'lister_rent_request_new' and n #>> '{to,0}' = 'kip@example.test'));
select test.ok('the renter is told who was asked', exists (select 1 from jsonb_array_elements(:'c1'::jsonb -> 'notices') n where n ->> 'code' = 'renter_request_passed' and n #>> '{to,0}' = 'rhea@example.test'));
select test.eq('the renter is not told that the shop had the request (0156)', (select n #>> '{data,first_told}' from jsonb_array_elements(:'c1'::jsonb -> 'notices') n where n ->> 'code' = 'renter_request_passed' and n #>> '{to,0}' = 'rhea@example.test'), 'false');
select test.eq('one person on Ajar has it now', app.ask_reached(:'chain'::uuid), 1);
select app.item_ask_chase(now() + interval '30 minutes');
select test.eq('before the wait nothing moves', (select count(*) from app.item_ask where chain_id = :'chain'::uuid), 2::bigint);
select app.item_ask_chase(now() + interval '61 minutes') as c2 \gset
select test.eq('unclaimed shops are never a step: with nobody left the chain ends', (:'c2'::jsonb ->> 'none_left')::integer, 1);
select test.ok('the renter hears it and Support has the To do', :'c2' like '%renter_none_left%' and exists (select 1 from app.todo where subject = 'chase:' || :'chain' and done_at is null));
select test.eq('it ends once, not each minute', (app.item_ask_chase(now() + interval '62 minutes') ->> 'none_left')::integer, 0);
select test.eq('nothing of any kind was queued to an unclaimed shop', pg_temp.told_any(), 0::bigint);
select test.eq('nor is one named in a notice', (select count(*) from app.source_business b, app.account a where a.id = b.account_id and b.claimed_at is null and (position(coalesce(b.email, '-none-') in :'c1' || :'c2') > 0 or position(a.email in :'c1' || :'c2') > 0)), 0::bigint);

-- staff phoned the shop next door: it said yes, the renter hears, the member is told it is taken
select i.id as shop2 from app.source_item i join app.source_business b on b.id = i.business_id where b.source_ref = 'node/9002' and i.category_id = 'boats-watercraft' limit 1 \gset
select app.door(test.mk_staff('Phia', 'support'), 'aal2', 'staff_do', 'lead_call', jsonb_build_object('chain_id', :'chain', 'item_id', :'shop2', 'answer', 'yes', 'note', 'Pick up at nine')) as call \gset
select test.eq('the renter gets the yes', :'call'::jsonb #>> '{notices,0,to,0}', 'rhea@example.test');
select test.ok('the open rent request to the member is closed as taken', (select a.status = 'taken' and q.status = 'cancelled' from app.item_ask a join app.rent_request q on q.id = a.request_id where a.chain_id = :'chain'::uuid and a.hop = 1));
select test.ok('the To dos are done', not exists (select 1 from app.todo where subject in ('chase:' || :'chain', 'ask:' || :'chain') and done_at is null));
select app.item_ask_chase(now() + interval '2 hours') as c3 \gset
select test.ok('the member is told once that it is taken', exists (select 1 from jsonb_array_elements(:'c3'::jsonb -> 'notices') n where n ->> 'code' = 'lister_request_taken' and n #>> '{to,0}' = 'kip@example.test') and app.item_ask_chase(now() + interval '2 hours')::text not like '%lister_request_taken%');
select test.eq('the unclaimed shops still got nothing', pg_temp.told_any(), 0::bigint);

select app.api('mail_event', '{"connected": true}'); -- 0154: the bounce and complaint reports are connected
update app.setting set value = case key when 'invite_from_hour' then '0' else '24' end::jsonb where key in ('invite_from_hour', 'invite_to_hour'); -- 0218: at any hour here
-- invitations: ready only with the public page the address stands on, and no note against it; capped a day; the sender has an address
update app.setting set value = 'true' where key = 'sourced_claim_email_on';
select test.eq('without our mailing address nothing goes', app.api('source_claim_release') ->> 'stopped', 'the mailing address is empty');
update app.setting set value = '"100 Sample Street, Toronto, Ontario M5V 0A0"' where key = 'invite_mail_address';
select test.eq('an address from the map alone is not ready', jsonb_array_length(app.api('source_claim_release') -> 'notices'), 0);
select app.source_mail_fact(b.id, c.to_email, 'https://shop.example.test/contact', false) from app.source_claim_mail c join app.source_business b on b.id = c.business_id where b.place_id = 'ottawa';
update app.source_claim_mail m set page_sure = page_email from app.source_business b where b.id = m.business_id and b.place_id = 'ottawa'; -- 0200: the shop wrote it there itself, at its own website
update app.source_business set website = 'https://s' || left(md5(id::text), 8) || '.example.test/' where place_id = 'ottawa' and email is not null;
update app.source_business set site_first = true where place_id = 'ottawa' and email is not null;
select app.source_mail_fact(id, email, 'https://shop.example.test/contact', true) from app.source_business where email = 'bikes@example.test';
select test.ok('a page that says no commercial email holds it', app.invite_counts() -> 'why' @> '[{"why": "the page asks for no commercial email"}]' and (app.invite_counts() ->> 'ready')::integer = 2);
select pg_get_functiondef('app.invite_turn(text,boolean,date)'::regprocedure) as real_turn \gset
create or replace function app.invite_turn(p_email text, p_second boolean, p_day date) returns boolean language sql immutable set search_path = app, pg_temp as 'select true'; -- 0209: every day is a turn here
update app.setting set value = '1' where key = 'invite_daily_cap';
select app.api('source_claim_release') as rel1 \gset
select test.eq('the day cap holds', jsonb_array_length(:'rel1'::jsonb -> 'notices') + jsonb_array_length(app.api('source_claim_release') -> 'notices'), 1);
update app.setting set value = '25' where key = 'invite_daily_cap';
select app.source_mail_fact(id, email, 'https://shop.example.test/contact', false) from app.source_business where email = 'bikes@example.test';
select app.api('source_claim_release') as rel \gset
select test.eq('the rest go', jsonb_array_length(:'rel'::jsonb -> 'notices'), 2);
:real_turn;
select test.eq('as the free account email', :'rel'::jsonb #>> '{notices,0,code}', 'business_claim_invite');
select (:'rel1'::jsonb -> 'notices') || (:'rel'::jsonb -> 'notices') as rels \gset
select n #>> '{data,token}' as boats_token, n #>> '{data,remove}' as boats_remove from jsonb_array_elements(:'rels'::jsonb) n where n #>> '{to,0}' = 'boats@example.test' \gset
select n #>> '{data,token}' as bikes_token, n #>> '{data,remove}' as bikes_remove from jsonb_array_elements(:'rels'::jsonb) n where n #>> '{to,0}' = 'bikes@example.test' \gset
update app.setting set value = 'false' where key = 'sourced_claim_email_on';
-- the open map shows another address after the link went out: the claim still belongs to the inbox that got the link
update app.source_business set email = 'someone-else@example.test' where source_ref = 'way/9003';
select test.eq('the claim page names the business', app.api('source_claim_peek', jsonb_build_object('token', :'boats_token')) ->> 'business', 'Sample Boat Rentals');
select test.ok('the removal link opens the page but cannot claim', (app.api('source_claim_peek', jsonb_build_object('token', :'boats_remove')) ->> 'can_claim') = 'false');
select test.throws('and is no way in', format($$select app.api('source_claim', '{"token": "%s"}')$$, :'boats_remove'), 'expired');
select test.ok('claiming confirms the email', (app.api('source_claim', jsonb_build_object('token', :'boats_token')) ->> 'account_id') = (select account_id::text from app.source_business where source_ref = 'way/9003'));
select test.throws('the claim link works once', format($$select app.api('source_claim', '{"token": "%s"}')$$, :'boats_token'), 'expired');
select test.eq('from now on it signs in with its own email', (select a.email from app.source_business b join app.account a on a.id = b.account_id where b.source_ref = 'way/9003'), 'boats@example.test');
select test.ok('the account is claimed and verified', (select b.claimed_at is not null and a.email_verified_at is not null from app.source_business b join app.account a on a.id = b.account_id where b.source_ref = 'way/9003'));
select account_id as boats_acc from app.source_business where source_ref = 'way/9003' \gset

-- a member's own listing: first ask at 40 a day; the claimed shop is next; a dearer listing only with the renter's yes
select test.mk_account('Ivo') as ivo \gset
select test.mk_listing(:'dora', 'Two person sea kayak', 3, 'boats-watercraft', 'ottawa', '95') as dl \gset
update app.listing set status = 'published', published_at = now(), slug = 'two-person-sea-kayak-ottawa' where id = :'dl';
select app.rental_create(jsonb_build_object('slug', 'sit-on-top-kayak-ottawa', 'account_id', :'ivo', 'start', current_date + 20, 'end', current_date + 21, 'how', 'request')) ->> 'id' as ireq \gset
select app.item_ask_chase(now() + interval '1 minute');
select test.eq('the chain starts with the request itself', (select base_cents from app.ask_chain where chain_id = :'ireq'::uuid), 4000::bigint);
select app.item_ask_chase(now() + interval '62 minutes') as d1 \gset
select test.eq('the claimed shop is asked next and emailed', (select n #>> '{to,0}' from jsonb_array_elements(:'d1'::jsonb -> 'notices') n where n ->> 'code' = 'lister_lead_new'), 'boats@example.test');
select app.item_ask_chase(now() + interval '123 minutes') as d2 \gset
select test.ok('only a dearer one is left: the renter is asked first, nobody else', :'d2' like '%renter_price_question%' and (select max(hop) from app.item_ask where chain_id = :'ireq'::uuid) = 1);
select test.eq('the question waits, it is not sent again', jsonb_array_length(app.item_ask_chase(now() + interval '4 hours') -> 'notices'), 0);
select test.throws('another person cannot answer it', format($$select app.api('ask_chain_do', '{"account_id": "%s", "chain_id": "%s", "do": "price_yes"}')$$, :'rhea', :'ireq'), 'not found');
select test.eq('the renter sees the question', (select c ->> 'state' from jsonb_array_elements(app.api('leads_mine', jsonb_build_object('account_id', :'ivo')) -> 'from_me') c where c ->> 'chain_id' = :'ireq'), 'price');
select app.api('ask_chain_do', jsonb_build_object('account_id', :'ivo', 'chain_id', :'ireq', 'do', 'price_yes'));
select app.item_ask_chase(now() + interval '4 hours');
select test.eq('after the yes the dearer one is asked', (select listing_id from app.item_ask where chain_id = :'ireq'::uuid and hop = 2), :'dl'::uuid);

-- the shop's page: its request with what it could earn, another price, the renter's answer
select app.api('leads_mine', jsonb_build_object('account_id', :'boats_acc')) as lp \gset
select test.ok('the lead page shows the request, about what it could earn and the items to finish', (:'lp'::jsonb #>> '{summary,waiting}')::integer = 1 and (:'lp'::jsonb #>> '{summary,could_earn_cents}')::bigint > 0 and jsonb_array_length(:'lp'::jsonb -> 'finish') > 0);
select id as ask3 from app.item_ask where chain_id = :'ireq'::uuid and hop = 1 \gset
select test.throws('an offer needs a price or days', format($$select app.api('item_ask_answer', '{"account_id": "%s", "id": "%s", "action": "offer"}')$$, :'boats_acc', :'ask3'), 'Write a price');
select app.api('item_ask_answer', jsonb_build_object('account_id', :'boats_acc', 'id', :'ask3', 'action', 'offer', 'price', '70,00')) as off \gset
select test.eq('70,00 is seventy dollars, not seven thousand', (select offer_cents from app.item_ask where id = :'ask3'::uuid), 7000);
select test.eq('the renter gets the offer', :'off'::jsonb #>> '{notices,0,code}', 'renter_lead_offer');
select app.item_ask_chase(now() + interval '9 hours');
select test.eq('an open offer pauses the chain', (select max(hop) from app.item_ask where chain_id = :'ireq'::uuid), 2);
select app.api('item_ask_decide', jsonb_build_object('account_id', :'ivo', 'id', :'ask3', 'accept', true)) as dec \gset
select test.eq('the shop hears the yes', :'dec'::jsonb #>> '{notices,0,code}', 'lister_offer_decided');
select test.eq('and both rent requests are closed as taken', (select string_agg(a.status || '/' || q.status, ',') from app.item_ask a join app.rent_request q on q.id = a.request_id where a.chain_id = :'ireq'::uuid), 'taken/cancelled,taken/cancelled');
select app.item_ask_chase(now() + interval '6 hours');
select test.eq('the chain stops once somebody answers', (select max(hop) from app.item_ask where chain_id = :'ireq'::uuid), 2);

-- first yes wins between two listers: the late yes is refused in plain words
select app.rental_create(jsonb_build_object('slug', 'sit-on-top-kayak-ottawa', 'account_id', :'ivo', 'start', current_date + 30, 'end', current_date + 31, 'how', 'request')) ->> 'id' as r1 \gset
select app.item_ask_chase(now() + interval '1 minute');
update app.ask_chain set any_price = true where chain_id = :'r1'::uuid;
select app.item_ask_chase(now() + interval '62 minutes'); select app.item_ask_chase(now() + interval '123 minutes');
select id as r1shop from app.item_ask where chain_id = :'r1'::uuid and item_id is not null \gset
select app.rent_request_answer(:'r1'::uuid, 'lister', :'kip'::uuid, 'accept');
select test.eq('the first lister still wins after the request was passed on', (select string_agg(status, ',' order by hop) from app.item_ask where chain_id = :'r1'::uuid), 'answered,taken,taken');
select test.throws('a later yes is refused in plain words', format($$select app.api('item_ask_answer', '{"account_id": "%s", "id": "%s", "action": "yes"}')$$, :'boats_acc', :'r1shop'), 'Another lister said yes first');
-- the renter stops it
select app.rental_create(jsonb_build_object('slug', 'sit-on-top-kayak-ottawa', 'account_id', :'rhea', 'start', current_date + 40, 'end', current_date + 41, 'how', 'request')) ->> 'id' as r2 \gset
select app.item_ask_chase(now() + interval '1 minute');
select app.api('ask_chain_do', jsonb_build_object('account_id', :'rhea', 'chain_id', :'r2', 'do', 'stop'));
select app.item_ask_chase(now() + interval '3 hours');
select test.eq('stopped: nobody else is asked and the first request stays', (select count(*) || '/' || min(status) from app.item_ask where chain_id = :'r2'::uuid), '1/waiting');
select app.api('ask_chain_do', jsonb_build_object('account_id', :'rhea', 'chain_id', :'r2', 'do', 'cancel'));
select test.eq('cancel everywhere closes the request', (select status from app.rent_request where id = :'r2'::uuid), 'cancelled');
-- at night nothing moves
update app.setting set value = '8' where key = 'chase_from_hour'; update app.setting set value = '21' where key = 'chase_to_hour';
select app.rental_create(jsonb_build_object('slug', 'sit-on-top-kayak-ottawa', 'account_id', :'rhea', 'start', current_date + 50, 'end', current_date + 51, 'how', 'request')) ->> 'id' as r3 \gset
select app.item_ask_chase(((current_date + 1)::timestamp + interval '3 hours') at time zone 'America/Toronto');
select test.eq('at 3 am nobody is asked', (select count(*) from app.item_ask where chain_id = :'r3'::uuid), 1::bigint);
select app.item_ask_chase(((current_date + 1)::timestamp + interval '10 hours') at time zone 'America/Toronto');
select test.eq('in the morning the next one is', (select count(*) from app.item_ask where chain_id = :'r3'::uuid), 2::bigint);
update app.setting set value = '0' where key = 'chase_from_hour'; update app.setting set value = '24' where key = 'chase_to_hour';

-- finish an item: one draft, found again
select i.id as fin from app.source_item i where i.business_id = (select id from app.source_business where source_ref = 'way/9003') order by i.tag limit 1 \gset
select app.api('lead_item_start', jsonb_build_object('account_id', :'boats_acc', 'item_id', :'fin')) ->> 'id' as draft \gset
select test.ok('an item becomes a draft with its name and town', (select l.title <> '' and l.category_id is not null and l.place_id = 'ottawa' and l.status = 'draft' from app.listing l where l.id = :'draft'::uuid));
select test.eq('pressed twice it is the same draft', app.api('lead_item_start', jsonb_build_object('account_id', :'boats_acc', 'item_id', :'fin')) ->> 'id', (select listing_id::text from app.source_item where id = :'fin'));
select test.throws('another account cannot', format($$select app.api('lead_item_start', '{"account_id": "%s", "item_id": "%s"}')$$, :'rhea', :'fin'), 'not found');

-- a claimed business is emailed for each new request, and its phone alert is queued once
insert into app.push_device (account_id, token, platform) values (:'boats_acc', 'tok-claimed-shop-9003-long', 'android');
select i.id as boat3 from app.source_item i join app.source_business b on b.id = i.business_id where b.source_ref = 'way/9003' and i.tag = 'boat' \gset
select test.eq('a claimed business gets the new request email', app.api('item_ask_create', jsonb_build_object('phone', '+16135550100', 'account_id', :'ivo', 'item_id', :'boat3', 'start', current_date + 9, 'end', current_date + 9)) #>> '{notices,0,code}', 'lister_lead_new');
select test.eq('and a phone alert', (select count(*) from app.push_outbox x join app.push_device d on d.id = x.device_id where d.account_id = :'boats_acc' and x.payload ->> 'title' like 'New request: %'), 1::bigint);

-- a business asks to be removed with the link that never expires: its items leave the site and its address is suppressed
select i.id as bike_item from app.source_item i join app.source_business b on b.id = i.business_id where b.email = 'bikes@example.test' order by i.tag limit 1 \gset
select app.api('item_ask_create', jsonb_build_object('phone', '+16135550100', 'account_id', :'ivo', 'item_id', :'bike_item', 'start', current_date + 10, 'end', current_date + 10)) as bask \gset
update app.source_business set claim_token_expires_at = now() - interval '1 day' where email = 'bikes@example.test';
select test.eq('a business can remove itself, also after the claim link expired', app.api('source_opt_out', jsonb_build_object('token', :'bikes_remove')) ->> 'ok', 'true');
select test.eq('and pressing it again is fine', app.api('source_opt_out', jsonb_build_object('token', :'bikes_remove')) ->> 'ok', 'true');
select test.eq('its items leave the place page', jsonb_array_length(app.api('source_items', '{"place_id": "ottawa"}')), 7);
select test.eq('a renter waiting on it is passed on, not left waiting', (select status from app.item_ask where id = (:'bask'::jsonb ->> 'id')::uuid), 'declined');
select app.item_ask_chase(now() + interval '7 hours') as c5 \gset
select test.ok('the chase moves that renter on or ends the chain once', (select ended_at is not null from app.item_ask where id = (:'bask'::jsonb ->> 'id')::uuid) or exists (select 1 from app.item_ask where chain_id = (:'bask'::jsonb ->> 'id')::uuid and hop = 1));
select test.eq('a chain the chase could not move on is ended, not picked again each minute', (app.item_ask_chase(now() + interval '7 hours') ->> 'none_left')::integer, 0);
select test.ok('its address is suppressed', exists (select 1 from app.email_suppression where address = 'bikes@example.test'));
select test.eq('the staff page counts the import', (app.door(test.mk_staff('Sam', 'support'), 'aal2', 'staff_read', 'sourcing') #>> '{totals,claimed}')::integer, 1);

-- map data is open to anyone: an address that is already a member's never ties the business to that member at import
select app.api('source_import', jsonb_build_object('place_id', 'ottawa', 'source', 'fixture', 'data',
  '{"elements": [{"type": "node", "id": 9100, "lat": 45.42, "lon": -75.69, "tags": {"name": "Sample Kip Paddles", "shop": "rental", "rental": "kayak", "email": "kip@example.test"}}]}'::jsonb)) as kipimp \gset
select test.ok('a member address gets a new unclaimed account', (select b.account_id <> :'kip'::uuid and b.claimed_at is null from app.source_business b where b.source_ref = 'node/9100'));
select app.source_mail_fact(b.id, b.email, 'https://paddles.example.test/', false) from app.source_business b where b.source_ref = 'node/9100';
select test.ok('a person''s address gets no invitation (0200)', app.invite_block(m) is not null) from app.source_claim_mail m join app.source_business b on b.id = m.business_id where b.source_ref = 'node/9100';
-- the link the team made after a call
select 'kip-raw-token-0200' as kip_token \gset
update app.source_business set claim_token_hash = app.token_hash(:'kip_token'), claim_token_expires_at = now() + interval '1 day' where source_ref = 'node/9100';
select test.eq('a claim from that inbox joins the business to the member', app.api('source_claim', jsonb_build_object('token', :'kip_token')) ->> 'account_id', :'kip');

update app.setting set value = '""' where key in ('invite_mail_address', 'mail_events_at');

-- a business that gains a public email on a later import has it on record, and its account stays on the placeholder until it claims
select app.api('source_import', jsonb_build_object('place_id', 'ottawa', 'source', 'fixture', 'data',
  '{"elements": [{"type": "node", "id": 9101, "lat": 45.42, "lon": -75.69, "tags": {"name": "Sample Late Canoes", "shop": "rental", "rental": "canoe"}}]}'::jsonb)) as late1 \gset
select app.api('source_import', jsonb_build_object('place_id', 'ottawa', 'source', 'fixture', 'data',
  '{"elements": [{"type": "node", "id": 9101, "lat": 45.42, "lon": -75.69, "tags": {"name": "Sample Late Canoes", "shop": "rental", "rental": "canoe", "email": "late@example.test"}}]}'::jsonb)) as late2 \gset
select test.ok('the email is on record and the account is still on the placeholder', (select b.email = 'late@example.test' and app.is_placeholder_email(a.email) from app.source_business b join app.account a on a.id = b.account_id where b.source_ref = 'node/9101'));

-- 0156: only shops that have not joined, far from every member: nobody on Ajar was asked, so no email says that nobody said yes
select app.api('source_import', '{"place_id": "ottawa", "source": "fixture", "data": {"elements": [{"type": "node", "id": 9290, "lat": 53.1, "lon": -110.2, "tags": {"name": "Sample Far Tools", "shop": "tool_hire"}}]}}'::jsonb);
select test.mk_account('Fay') as fay \gset
select app.api('item_ask_create', jsonb_build_object('phone', '+16135550100', 'account_id', :'fay', 'item_id', (select i.id from app.source_item i join app.source_business b on b.id = i.business_id where b.source_ref = 'node/9290' limit 1), 'start', (now() at time zone 'America/Toronto')::date + 7, 'end', (now() at time zone 'America/Toronto')::date + 8)) ->> 'id' as far \gset
select app.item_ask_chase(now() + interval '1 minute')::text || app.item_ask_chase(now() + interval '2 hours')::text || app.item_ask_chase(now() + interval '4 hours')::text as f1 \gset
select test.ok('the chain ends', (select told_none_at is not null from app.ask_chain where chain_id = :'far'::uuid));
select test.ok('with no word to the renter about people who were never asked', position('fay@example.test' in :'f1') = 0);
select test.ok('Support has one To do for it: contact the shop', (select count(*) from app.todo where done_at is null and subject in ('ask:' || :'far', 'chase:' || :'far')) = 1);
