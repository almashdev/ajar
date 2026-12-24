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

-- a renter asks the first business for a kayak; nobody answers
select test.mk_account('Rhea') as rhea \gset
select i.id as kayak1 from app.source_item i join app.source_business b on b.id = i.business_id where b.source_ref = 'node/9001' and i.tag = 'kayak' \gset
select app.api('item_ask_create', jsonb_build_object('account_id', :'rhea', 'item_id', :'kayak1', 'start', current_date + 7, 'end', current_date + 8, 'message', 'Two days on the river, call 613-555-0142')) as ask \gset
select test.eq('an unclaimed business is not emailed', jsonb_array_length(:'ask'::jsonb -> 'notices'), 0);
select test.ok('Support gets a To do, because nobody at the business sees it yet', exists (select 1 from app.todo where subject = 'ask:' || (:'ask'::jsonb ->> 'id') and role = 'support'));
select test.ok('the ask page knows the business has not joined', not (app.api('source_items', jsonb_build_object('item_id', :'kayak1')) #>> '{0,joined}')::boolean);
select test.ok('it sees the request on its leads page', exists (select 1 from app.account_update u join app.source_business b on b.account_id = u.account_id where b.source_ref = 'node/9001' and u.code = 'lister_lead_new'));
select test.ok('the message is masked', (select message from app.item_ask where id = (:'ask'::jsonb ->> 'id')::uuid) not like '%0142%');
select test.eq('the business dashboard lists the lead', jsonb_array_length(app.api('leads_mine', jsonb_build_object('account_id', (select account_id from app.source_business where source_ref = 'node/9001'))) -> 'to_me'), 1);
select test.throws('the same days twice are refused', format($$select app.api('item_ask_create', '{"account_id": "%s", "item_id": "%s", "start": "%s", "end": "%s"}')$$, :'rhea', :'kayak1', current_date + 7, current_date + 7), 'already asked');
select test.eq('the chase is off by default: nothing moves', (app.item_ask_chase(now() + interval '6 hours') ->> 'passed')::integer, 0);
update app.setting set value = 'true', updated_at = now() where key = 'chase_on';
select app.item_ask_chase(now()) as c0 \gset
select test.eq('before the wait nothing moves', (select count(*) from app.item_ask where chain_id = (:'ask'::jsonb ->> 'id')::uuid), 1::bigint);

-- a priced Ottawa kayak listing joins the region: the chase asks it first (closest, and it can be booked)
select test.mk_account('Kip') as kip \gset
update app.account set lister_status = 'approved', lister_type = 'individual' where id = :'kip';
select test.mk_listing(:'kip', 'Sit on top kayak with paddle', 3, 'boats-watercraft', 'ottawa', '40') as kl \gset
update app.listing set status = 'published', published_at = now(), slug = 'sit-on-top-kayak-ottawa' where id = :'kl';
select app.item_ask_chase(now() + interval '61 minutes') as c1 \gset
select test.ok('after the wait a similar item is asked', (select count(*) from app.item_ask where chain_id = (:'ask'::jsonb ->> 'id')::uuid) = 2);
select test.ok('it is the priced listing, as a real rent request', (select request_id is not null and listing_id = :'kl'::uuid from app.item_ask where chain_id = (:'ask'::jsonb ->> 'id')::uuid and hop = 1));
select test.ok('its lister gets the usual new request email', exists (select 1 from jsonb_array_elements(:'c1'::jsonb -> 'notices') n where n ->> 'code' = 'lister_rent_request_new' and n #>> '{to,0}' = 'kip@example.test'));
select test.ok('the renter is told who was asked', exists (select 1 from jsonb_array_elements(:'c1'::jsonb -> 'notices') n where n ->> 'code' = 'renter_request_passed' and n #>> '{to,0}' = 'rhea@example.test'));
select test.eq('the first ask is marked passed', (select status from app.item_ask where id = (:'ask'::jsonb ->> 'id')::uuid), 'passed');

-- nobody answers again: the next closest business, then the next
select app.item_ask_chase(now() + interval '122 minutes') as c2 \gset
select test.eq('step two asks the closest other business', (select b.source_ref from app.item_ask a join app.source_item i on i.id = a.item_id join app.source_business b on b.id = i.business_id where a.chain_id = (:'ask'::jsonb ->> 'id')::uuid and a.hop = 2), 'node/9002');
select app.item_ask_chase(now() + interval '183 minutes') as c3 \gset
select test.eq('step three asks the next one', (select b.source_ref from app.item_ask a join app.source_item i on i.id = a.item_id join app.source_business b on b.id = i.business_id where a.chain_id = (:'ask'::jsonb ->> 'id')::uuid and a.hop = 3), 'way/9003');
select test.eq('a business is never asked twice in one chain', (select count(*) from (select lister_id from app.item_ask where chain_id = (:'ask'::jsonb ->> 'id')::uuid group by lister_id having count(*) > 1) d), 0::bigint);
select test.eq('the renter sees every step', jsonb_array_length(app.api('leads_mine', jsonb_build_object('account_id', :'rhea')) -> 'from_me'), 4);

-- the Admin turns sending on (after the legal check): the held emails go out with a claim link
update app.setting set value = 'true' where key = 'sourced_claim_email_on';
select app.api('source_claim_release') as rel \gset
select test.eq('the held claim emails are released', jsonb_array_length(:'rel'::jsonb -> 'notices'), 3);
select test.eq('as the free account email', :'rel'::jsonb #>> '{notices,0,code}', 'business_claim_invite');
select n #>> '{data,token}' as boats_token from jsonb_array_elements(:'rel'::jsonb -> 'notices') n where n #>> '{to,0}' = 'boats@example.test' \gset
select n #>> '{data,token}' as bikes_token from jsonb_array_elements(:'rel'::jsonb -> 'notices') n where n #>> '{to,0}' = 'bikes@example.test' \gset
update app.setting set value = 'false' where key = 'sourced_claim_email_on';
-- the open map shows another address after the link went out: the claim still belongs to the inbox that got the link
update app.source_business set email = 'someone-else@example.test' where source_ref = 'way/9003';
select test.eq('the claim page names the business', app.api('source_claim_peek', jsonb_build_object('token', :'boats_token')) ->> 'business', 'Sample Boat Rentals');
select test.ok('claiming confirms the email', (app.api('source_claim', jsonb_build_object('token', :'boats_token')) ->> 'account_id') = (select account_id::text from app.source_business where source_ref = 'way/9003'));
select test.throws('the claim link works once', format($$select app.api('source_claim', '{"token": "%s"}')$$, :'boats_token'), 'expired');
select test.ok('and the claim page no longer opens', app.api('source_claim_peek', jsonb_build_object('token', :'boats_token')) is null or app.api('source_claim_peek', jsonb_build_object('token', :'boats_token')) = 'null'::jsonb);
select test.eq('from now on it signs in with its own email', (select a.email from app.source_business b join app.account a on a.id = b.account_id where b.source_ref = 'way/9003'), 'boats@example.test');
select test.ok('the account is claimed and verified', (select b.claimed_at is not null and a.email_verified_at is not null from app.source_business b join app.account a on a.id = b.account_id where b.source_ref = 'way/9003'));

-- the claimed business answers yes: the chase stops and the renter hears
select (select account_id from app.source_business where source_ref = 'way/9003') as boats_acc, (select id from app.item_ask where chain_id = (:'ask'::jsonb ->> 'id')::uuid and hop = 3) as ask3 \gset
select app.api('item_ask_answer', jsonb_build_object('account_id', :'boats_acc'::uuid, 'id', :'ask3'::uuid, 'action', 'yes', 'note', 'Free those days, see you at the dock.')) as ans \gset
select test.eq('the renter is told the business answered', :'ans'::jsonb #>> '{notices,0,code}', 'renter_lead_answered');
select app.item_ask_chase(now() + interval '6 hours') as c4 \gset
select test.eq('the chase stops once somebody answers: no fifth step', (select max(hop) from app.item_ask where chain_id = (:'ask'::jsonb ->> 'id')::uuid), 3);

-- a claimed business is emailed for each new request
select test.mk_account('Ivo') as ivo \gset
select i.id as boat3 from app.source_item i join app.source_business b on b.id = i.business_id where b.source_ref = 'way/9003' and i.tag = 'boat' \gset
select test.eq('a claimed business gets the new request email', app.api('item_ask_create', jsonb_build_object('account_id', :'ivo', 'item_id', :'boat3', 'start', current_date + 9, 'end', current_date + 9)) #>> '{notices,0,code}', 'lister_lead_new');

-- a business asks to be removed: its items leave the site and its address is suppressed
select test.eq('no claim email is left held', (app.source_claim_release() ->> 'held')::integer, 0);
select i.id as bike_item from app.source_item i join app.source_business b on b.id = i.business_id where b.email = 'bikes@example.test' order by i.tag limit 1 \gset
select app.api('item_ask_create', jsonb_build_object('account_id', :'ivo', 'item_id', :'bike_item', 'start', current_date + 10, 'end', current_date + 10)) as bask \gset
select test.eq('a business can remove itself', app.api('source_opt_out', jsonb_build_object('token', :'bikes_token')) ->> 'ok', 'true');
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
update app.setting set value = 'true' where key = 'sourced_claim_email_on';
select n #>> '{data,token}' as kip_token from jsonb_array_elements(app.api('source_claim_release') -> 'notices') n where n #>> '{to,0}' = 'kip@example.test' \gset
update app.setting set value = 'false' where key = 'sourced_claim_email_on';
select test.eq('a claim from that inbox joins the business to the member', app.api('source_claim', jsonb_build_object('token', :'kip_token')) ->> 'account_id', :'kip');

-- a business that gains a public email on a later import has it on record, and its account stays on the placeholder until it claims
select app.api('source_import', jsonb_build_object('place_id', 'ottawa', 'source', 'fixture', 'data',
  '{"elements": [{"type": "node", "id": 9101, "lat": 45.42, "lon": -75.69, "tags": {"name": "Sample Late Canoes", "shop": "rental", "rental": "canoe"}}]}'::jsonb)) as late1 \gset
select app.api('source_import', jsonb_build_object('place_id', 'ottawa', 'source', 'fixture', 'data',
  '{"elements": [{"type": "node", "id": 9101, "lat": 45.42, "lon": -75.69, "tags": {"name": "Sample Late Canoes", "shop": "rental", "rental": "canoe", "email": "late@example.test"}}]}'::jsonb)) as late2 \gset
select test.ok('the email is on record and the account is still on the placeholder', (select b.email = 'late@example.test' and app.is_placeholder_email(a.email) from app.source_business b join app.account a on a.id = b.account_id where b.source_ref = 'node/9101'));
