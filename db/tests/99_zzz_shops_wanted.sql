-- 0129 REQ-031: the shop pages' one read and its gates, notes about a shop, wanted requests and their matches. Runs after the sourcing tests.
select test.suite('shops_wanted');
update app.setting set value = 'false' where key in ('chase_on', 'sourced_claim_email_on', 'require_lister_approval');
select test.mk_staff('SwSup', 'support') as sup \gset
insert into app.geo_place (slug, country, feature, name, lat, lng, population) values ('sample-harbour-whitby', 'CA', 'neighbourhood', 'Sample Harbour', 43.8600, -78.9400, 900) on conflict do nothing;
select app.api('source_import', jsonb_build_object('place_id', 'whitby', 'source', 'fixture', 'data',
  '{"elements": [
    {"type": "node", "id": 9301, "lat": 43.8610, "lon": -78.9410, "tags": {"name": "Joe''s Sample Party Rentals", "shop": "rental", "rental": "party;tent", "phone": "+1 555 010 9301", "email": "party@example.test", "website": "https://party.example.test/"}},
    {"type": "node", "id": 9302, "lat": 43.8975, "lon": -78.9429, "tags": {"name": "Sample Whitby Tools", "shop": "tool_hire"}},
    {"type": "node", "id": 9303, "lat": 43.8976, "lon": -78.9430, "tags": {"name": "Sample Whitby Kayaks", "amenity": "boat_rental", "rental": "kayak"}}]}'::jsonb));

-- the page address, the part of town and the one public read
select id as party, slug as pslug from app.source_business where source_ref = 'node/9301' \gset
select id as tools, slug as tslug from app.source_business where source_ref = 'node/9302' \gset
select test.eq('the address is the name and the town', :'pslug', 'joes-sample-party-rentals-whitby');
select test.eq('the town is not said twice', :'tslug', 'sample-whitby-tools');
select test.eq('the nearest neighbourhood is the area', (select area from app.source_business where id = :'party'), 'Sample Harbour');
update app.source_business set name = 'Joe Sample Party Hire' where id = :'party';
select test.eq('a new name keeps the address', (select slug from app.source_business where id = :'party'), :'pslug');
create function pg_temp.shop(p_slug text) returns jsonb language sql as $$ select x from jsonb_array_elements(app.api('shops', '{}') -> 'shops') x where x ->> 'slug' = p_slug $$;
select test.eq('a shop carries each kind it rents', jsonb_array_length(pg_temp.shop(:'pslug') -> 'items'), 2);
select test.ok('no email and no street address leave the database', app.api('shops', '{}')::text !~ 'example\.test["@]' and app.api('shops', '{}')::text !~ '@' and not (pg_temp.shop(:'pslug') ? 'address') and not (pg_temp.shop(:'pslug') ? 'email'));
select test.ok('boats in the GTA are not on Ajar', not exists (select 1 from jsonb_array_elements(app.api('shops', '{}') -> 'shops') x where x ->> 'name' = 'Sample Whitby Kayaks'));
select test.ok('every kind has a label and the towns have positions', (app.api('shops', '{}') #>> '{kinds,tent,label}') = 'Tent' and app.api('shops', '{}') #> '{places,whitby}' is not null);
update app.source_business set listed = false where id = :'tools';
select test.ok('a hidden shop is not shown', pg_temp.shop(:'tslug') is null);
select id as titem from app.source_item where business_id = :'tools' \gset
select test.eq('and its item cannot be opened', jsonb_array_length(app.api('source_items', jsonb_build_object('item_id', :'titem'))), 0);
select test.mk_account('SwRenter') as sr \gset
select test.throws('nor asked for', format($$select app.api('item_ask_create', '{"phone": "+16135550100", "account_id": "%s", "item_id": "%s", "start": "%s", "end": "%s"}')$$, :'sr', :'titem', current_date + 3, current_date + 3), 'not available');
update app.source_business set listed = true where id = :'tools';
update app.account set suspended_at = now() where id = (select account_id from app.source_business where id = :'tools');
select test.ok('a suspended account takes its shop off the site', pg_temp.shop(:'tslug') is null);
update app.account set suspended_at = null where id = (select account_id from app.source_business where id = :'tools');
select test.ok('and back on', pg_temp.shop(:'tslug') is not null);

-- asking: Support gets the To do, the shop gets nothing
select id as pitem from app.source_item where business_id = :'party' and tag = 'tent' \gset
select app.api('item_ask_create', jsonb_build_object('phone', '+16135550100', 'account_id', :'sr', 'item_id', :'pitem', 'start', current_date + 3, 'end', current_date + 4, 'message', 'For a party')) as ask \gset
select test.ok('Support has the To do', exists (select 1 from app.todo where subject = 'ask:' || (:'ask'::jsonb ->> 'id') and role = 'support' and done_at is null));
select test.ok('no notice goes to the shop', (:'ask'::jsonb -> 'notices')::text !~ 'party@example');

-- "is this your business?"
select app.api('shop_note_create', jsonb_build_object('slug', :'pslug', 'kind', 'claim', 'name', 'Pat Sample', 'email', 'Owner@Example.test', 'message', 'I own it')) as nt \gset
select id as note from app.shop_note where business_id = :'party' \gset
select test.ok('a note makes a To do for Support', exists (select 1 from app.todo where subject = 'shop-note:' || :'note' and role = 'support' and done_at is null and url = '/staff/sourcing?on=' || :'note'));
select test.eq('the same note twice is one note', app.api('shop_note_create', jsonb_build_object('slug', :'pslug', 'kind', 'claim', 'name', 'Pat Sample', 'email', 'owner@example.test')) ->> 'again', 'true');
select test.ok('a note makes no lead and no marketing consent', not exists (select 1 from app.lead where email = 'owner@example.test'));
select test.throws('a note needs an email', format($$select app.api('shop_note_create', '{"slug": "%s", "kind": "remove", "name": "Pat", "email": "none"}')$$, :'pslug'), 'email');
select test.throws('and a shop that is there', $$select app.api('shop_note_create', '{"slug": "no-such-shop", "kind": "remove", "name": "Pat", "email": "a@example.test"}')$$, 'no longer');
select test.eq('Support sees it', app.door(:'sup', 'aal2', 'staff_read', 'sourcing', '{}') #>> '{notes,0,business}', 'Joe Sample Party Hire');
select test.throws('the link needs a word on who answered', format($$select app.door(%L, 'aal2', 'staff_do', 'shop_note_do', '{"id": "%s", "do": "link"}')$$, :'sup', :'note'), 'who answered');
select app.door(:'sup', 'aal2', 'staff_do', 'shop_note_do', jsonb_build_object('id', :'note', 'do', 'link', 'note', 'Joe answered at the number on its website')) as ln \gset
select test.eq('the claim link goes to the address in the note by email, never to the staff member', (:'ln'::jsonb #>> '{send,mail}') || ' ' || (:'ln'::jsonb #>> '{send,email}') || ' ' || (:'ln'::jsonb ? 'token')::text, 'link owner@example.test false');
select test.eq('it is a claim that this person checked by phone', (select via || ' ' || proof || ' ' || (proof_by = :'sup')::text from app.biz_claim where business_id = :'party'), 'team call true');
select test.ok('and closes the To do', not exists (select 1 from app.todo where subject = 'shop-note:' || :'note' and done_at is null));
select app.api('shop_claim_enter', jsonb_build_object('token', :'ln'::jsonb #>> '{send,token}')) ->> 'session' as cs \gset
select app.api('shop_claim_save', jsonb_build_object('session', :'cs', 'step', 'details', 'name', 'Pat Sample', 'business', 'Joe Sample Party Hire')), app.api('shop_claim_save', jsonb_build_object('session', :'cs', 'step', 'password', 'password_hash', repeat('h', 60)));
select app.api('shop_claim_save', jsonb_build_object('session', :'cs', 'step', 'terms', 'agree', true, 'signed', 'Pat Sample', 'sha256', app.api('shop_claim_steps', jsonb_build_object('session', :'cs')) #>> '{terms,sha256}')) as cl \gset
select test.eq('the person who wrote owns the shop account now', (select email::text from app.account where id = (:'cl'::jsonb ->> 'account_id')::uuid), 'owner@example.test');
select test.eq('the shop shows as joined', pg_temp.shop(:'pslug') ->> 'joined', 'true');
select app.api('shop_note_create', jsonb_build_object('slug', :'tslug', 'kind', 'remove', 'name', 'Lee Sample', 'email', 'lee@example.test'));
select id as note2 from app.shop_note where business_id = :'tools' \gset
select test.throws('a remove note gives no claim link', format($$select app.door(%L, 'aal2', 'staff_do', 'shop_note_do', '{"id": "%s", "do": "link"}')$$, :'sup', :'note2'), 'claim');
select app.door(:'sup', 'aal2', 'staff_do', 'shop_note_do', jsonb_build_object('id', :'note2', 'do', 'remove'));
select test.ok('a removed shop is off the site, its row kept', pg_temp.shop(:'tslug') is null and (select opted_out_at is not null from app.source_business where id = :'tools'));

-- the thing in a wanted title
select test.eq('the thing itself', array[app.wanted_word('Party tent (20 x 40) for a wedding'), app.wanted_word('Generators'), app.wanted_word('Popcorn machine'), app.wanted_word('Wedding dress'), app.wanted_word('Rental')], array['tent', 'generator', 'popcorn', 'dres', null]);

-- wanted: a guest and a member ask, a lister sees it, a listing goes live, the right people hear once
select test.throws('a guest leaves an email', format($$select app.api('wanted_create', '{"title": "Trampoline", "start": "%s"}')$$, current_date + 5), 'email');
select test.throws('days are needed', $$select app.api('wanted_create', '{"title": "Trampoline", "email": "guest@example.test"}')$$, 'first day');
select test.ok('a boat in the GTA can be asked for here too', (app.api('wanted_create', jsonb_build_object('title', 'Canoe', 'email', 'canoe@example.test', 'category_id', 'boats-watercraft', 'place_id', 'toronto', 'start', current_date + 5)) ->> 'number') is not null);
select app.api('wanted_create', jsonb_build_object('title', 'Trampoline for kids', 'email', 'Guest@Example.test', 'category_id', 'sports', 'place_id', 'whitby', 'start', current_date + 5, 'end', current_date + 6, 'budget', '$50,00', 'details', 'Call 416 555 0143')) as w1 \gset
select test.eq('50,00 is fifty dollars, not five thousand', (select budget_cents from app.quote_request where number = :'w1'::jsonb ->> 'number'), 5000);
select test.eq('the guest gets one receipt', :'w1'::jsonb #>> '{notices,0,code}', 'renter_wanted_saved');
select test.eq('with nothing found yet', (:'w1'::jsonb ->> 'found')::integer, 0);
select id as wq, stop_key as wkey from app.quote_request where number = :'w1'::jsonb ->> 'number' \gset
select test.throws('the same thing twice is refused', format($$select app.api('wanted_create', '{"title": "trampoline for kids", "email": "guest@example.test", "place_id": "whitby", "start": "%s"}')$$, current_date + 5), 'already asked');
select app.api('wanted_create', jsonb_build_object('title', 'Trampoline', 'account_id', :'sr', 'place_id', 'ottawa', 'start', current_date + 5)) as w2 \gset
select test.mk_account('SwLister') as sl \gset
update app.account set place_id = 'ajax', lister_status = 'approved' where id = :'sl';
select app.api('wanted_near', jsonb_build_object('account_id', :'sl')) as wn \gset
select test.ok('a lister nearby sees it, a far one is left out', exists (select 1 from jsonb_array_elements(:'wn'::jsonb -> 'rows') x where x ->> 'title' = 'Trampoline for kids') and not exists (select 1 from jsonb_array_elements(:'wn'::jsonb -> 'rows') x where x ->> 'place' = 'Ottawa'));
select test.ok('never who asked, and no phone in the text', :'wn' !~* 'guest@|0143|contact_email|stop_key|renter_id');
select app.api('listing_start', jsonb_build_object('account_id', :'sl', 'title', 'Trampoline for kids', 'category_id', 'sports')) ->> 'id' as dr \gset
select test.eq('List yours fills in the draft', (select title || '/' || category_id from app.listing where id = :'dr'), 'Trampoline for kids/sports');
select test.mk_listing(:'sl', 'Garden trampoline ten feet', 3, 'sports', 'ajax', '45') as tl \gset
select app.listing_submit(:'tl', :'sl');
select app.api('tick_trust', '{}') as t0 \gset
select test.ok('the first ten minutes are the lister''s', :'t0' !~ 'renter_wanted_match');
update app.account set place_id = null where id = :'sl';
select app.api('wanted_near', jsonb_build_object('account_id', :'sl')) as wn2 \gset
select test.ok('a lister with no town: the town of the newest listing counts, and no made-up distance', :'wn2'::jsonb ->> 'place' = 'Ajax' and not exists (select 1 from jsonb_array_elements(:'wn2'::jsonb -> 'rows') x where (x ->> 'km')::numeric > 1000));
update app.account set place_id = 'ajax' where id = :'sl';
update app.listing set published_at = now() + interval '1 second' - interval '11 minutes' where id = :'tl';
update app.quote_request set created_at = now() - interval '1 hour' where kind = 'wanted';
select app.api('tick_trust', '{}') as t1 \gset
select test.eq('one email to the one it fits', (select string_agg(n #>> '{to,0}', ',') from jsonb_array_elements(:'t1'::jsonb -> 'notices') n where n ->> 'code' = 'renter_wanted_match'), 'guest@example.test');
select test.ok('and never twice', (app.api('tick_trust', '{}')::text) !~ 'renter_wanted_match');
select test.mk_listing(:'sl', 'Big trampoline with net', 3, 'sports', 'ajax', '80') as tl2 \gset
select app.listing_submit(:'tl2', :'sl');
update app.listing set published_at = now() - interval '11 minutes' where id = :'tl2';
select test.ok('a listing over the budget is not sent', (app.api('tick_trust', '{}')::text) !~ 'renter_wanted_match');
select test.mk_listing(:'sl', 'Mini trampoline', 3, 'sports', 'ajax', '20') as tl3 \gset
select app.listing_submit(:'tl3', :'sl');
update app.listing set published_at = now() - interval '11 minutes' where id = :'tl3';
select test.eq('opening the stop link changes nothing', app.api('wanted_stop', jsonb_build_object('key', :'wkey')) ->> 'status', 'open');
select test.eq('one tap stops it', app.api('wanted_stop', jsonb_build_object('key', :'wkey', 'do', 'stop')) ->> 'status', 'closed');
select test.ok('a stopped request hears nothing', (app.api('tick_trust', '{}')::text) !~ 'renter_wanted_match');
select test.eq('and it can start again', app.api('wanted_stop', jsonb_build_object('key', :'wkey', 'do', 'start')) ->> 'status', 'open');
select test.ok('a wrong key says nothing', app.api('wanted_stop', '{"key": "00000000-0000-4000-8000-00000000dead"}') is null);

-- a member asks when listings are there: they are in the first email and the listers nearby are asked for a price
select app.api('wanted_create', jsonb_build_object('title', 'Trampoline', 'account_id', :'sr', 'category_id', 'sports', 'place_id', 'ajax', 'start', current_date + 8, 'end', current_date + 9)) as w3 \gset
select test.ok('what fits already is in the first email', (:'w3'::jsonb ->> 'found')::integer = 3 and jsonb_array_length(:'w3'::jsonb #> '{notices,0,data,fits}') = 3);
select test.eq('the lister is asked for a price', :'w3'::jsonb #>> '{notices,1,code}', 'lister_rfq_new');
select id as wq3 from app.quote_request where number = :'w3'::jsonb ->> 'number' \gset
select test.eq('and can send one', app.api('rfq_reply', jsonb_build_object('account_id', :'sl', 'id', :'wq3', 'listing_id', :'tl', 'price', '80')) #>> '{notices,0,code}', 'renter_rfq_reply');
select test.ok('the member sees the request, the matches and the price', exists (select 1 from jsonb_array_elements(app.api('rfq_mine', jsonb_build_object('account_id', :'sr')) -> 'quotes') q where q ->> 'id' = :'wq3' and jsonb_array_length(q -> 'matches') = 3 and jsonb_array_length(q -> 'replies') = 1));
select test.ok('a wanted request does not use up a quote request', app.api('rfq_create', jsonb_build_object('account_id', :'sr', 'category_id', 'sports', 'title', 'Ten trampolines', 'details', 'Ten trampolines for a school fair in June.', 'start', current_date + 9)) ? 'number');
select test.throws('five open requests are the most', $t$do $x$ begin for i in 1..6 loop perform app.api('wanted_create', jsonb_build_object('title', 'Thing ' || i, 'email', 'many@example.test', 'start', current_date + 5)); end loop; end $x$$t$, 'open requests');

-- the desk, and the days that pass
select test.ok('Support sees wanted requests on the quotes desk', exists (select 1 from jsonb_array_elements(app.door(:'sup', 'aal2', 'staff_read', 'quotes', '{}')) q where q ->> 'id' = :'wq' and q ->> 'kind' = 'wanted' and (q ->> 'guest')::boolean));
select app.door(:'sup', 'aal2', 'staff_do', 'wanted_close', jsonb_build_object('id', :'wq'));
select test.eq('and can stop one', (select status from app.quote_request where id = :'wq'), 'closed');
update app.quote_request set expires_at = now() - interval '1 minute' where number = :'w2'::jsonb ->> 'number';
select test.ok('a wanted request ends with its days, without a letter', (app.api('tick_trust', '{}')::text) !~ ('renter_rfq_expired.*' || (:'w2'::jsonb ->> 'number')));
select test.eq('it is closed', (select status from app.quote_request where number = :'w2'::jsonb ->> 'number'), 'expired');
