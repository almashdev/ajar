-- 0151: blocked members, forbidden listings, shop items on the map, the shop import's page address and Hamilton Township.
select test.suite('blocks, forbidden and the map');
create function pg_temp.soon(n integer) returns text language sql as $$ select ((now() at time zone 'America/Toronto')::date + n)::text $$;
select test.mk_account('blk-lister') as li \gset
select test.mk_account('blk-renter') as re \gset
select test.mk_account('blk-other') as ot \gset
select test.mk_listing(:'li', 'Sample tile saw for blocks') as ls \gset
select app.listing_submit(:'ls', :'li');
select slug as sl from app.listing where id = :'ls' \gset
select app.rental_create(jsonb_build_object('slug', :'sl', 'account_id', :'re', 'start', pg_temp.soon(5), 'end', pg_temp.soon(6))) ->> 'id' as rq \gset
select test.throws('nobody blocks themselves', format($$select app.api('member_block_set', '{"account_id": "%s", "listing": "%s"}')$$, :'li', :'sl'), 'This is you');
select test.throws('a stranger to a request cannot block through it', format($$select app.api('member_block_set', '{"account_id": "%s", "request_id": "%s"}')$$, :'ot', :'rq'), 'not found');
select count(*) as mail from app.notification_outbox \gset
select test.eq('the lister blocks the renter from the request', app.api('member_block_set', jsonb_build_object('account_id', :'li', 'request_id', :'rq')) ->> 'ok', 'true');
select app.api('member_block_set', jsonb_build_object('account_id', :'li', 'request_id', :'rq'));
select test.eq('twice is once', jsonb_array_length(app.api('member_blocks', jsonb_build_object('account_id', :'li'))), 1);
select test.eq('the blocked member is told nothing, and sees nothing in their own list', jsonb_array_length(app.api('member_blocks', jsonb_build_object('account_id', :'re'))) || '/' || ((select count(*) from app.notification_outbox) - :mail)::text, '0/0');
select test.throws('the blocked renter cannot write, in neutral words', format($$select app.rental_message('%s', '%s', 'Hello')$$, :'rq', :'re'), 'closed to new messages');
select test.throws('the one who blocked hears why', format($$select app.rental_message('%s', '%s', 'Hello')$$, :'rq', :'li'), 'You blocked this member');
select test.throws('no new request: the listing is not available', format($$select app.rental_create('{"slug": "%s", "account_id": "%s", "start": "%s", "end": "%s"}')$$, :'sl', :'re', pg_temp.soon(15), pg_temp.soon(16)), 'not available right now');
select test.throws('no offer', format($$select app.rental_offer('%s', '%s', null, null, 5000, null)$$, :'rq', :'li'), 'You blocked this member');
select test.throws('an open request cannot be accepted', format($$select app.rent_request_answer('%s', 'lister', '%s', 'accept')$$, :'rq', :'li'), 'You blocked this member');
select test.throws('no question either', format($$select app.rent_request_answer('%s', 'lister', '%s', 'needs_info', 'Why?')$$, :'rq', :'li'), 'You blocked this member');
select test.eq('a no goes through, without its note', app.rent_request_answer(:'rq', 'lister', :'li', 'decline', 'Go away') ->> 'note', null);
select test.eq('and no message of it is kept', (select count(*) from app.rent_request_message where request_id = :'rq' and from_role = 'lister')::integer, 0);
insert into app.quote_request (kind, renter_id, category_id, place_id, title, details, quantity, start_date, end_date, expires_at) values ('wanted', :'re', 'tools', 'toronto', 'Tile saw', '', 1, pg_temp.soon(5)::date, pg_temp.soon(6)::date, now() + interval '5 days') returning id as wq \gset
select test.ok('a wanted request does not match a blocked lister', not (select app.wanted_fits(q, l) from app.quote_request q, app.listing l where q.id = :'wq' and l.id = :'ls'));
select test.ok('nor show to them', not app.api('wanted_near', jsonb_build_object('account_id', :'li'))::text like '%' || :'wq' || '%');
select test.ok('others still see it', app.api('wanted_near', jsonb_build_object('account_id', :'ot'))::text like '%' || :'wq' || '%');
select test.eq('the list names the member', (app.api('member_blocks', jsonb_build_object('account_id', :'li')) -> 0 ->> 'shop') is distinct from '' and length(app.api('member_blocks', jsonb_build_object('account_id', :'li')) -> 0 ->> 'first') > 1, true);
select test.eq('asked about nobody known, no block is given', jsonb_array_length(app.api('member_blocks', jsonb_build_object('account_id', :'li', 'handle', 'nobody-here'))), 0);
select app.api('member_blocks', jsonb_build_object('account_id', :'li')) #>> '{0,id}' as bk \gset
select test.throws('only the one who blocked can undo it', format($$select app.api('member_block_set', '{"account_id": "%s", "undo": "%s"}')$$, :'re', :'bk'), 'not blocked');
select app.api('member_block_set', jsonb_build_object('account_id', :'li', 'undo', :'bk'));
select test.ok('after the undo a request works again', app.rental_create(jsonb_build_object('slug', :'sl', 'account_id', :'re', 'start', pg_temp.soon(15), 'end', pg_temp.soon(16))) ->> 'id' is not null);
select app.api('member_block_set', jsonb_build_object('account_id', :'re', 'listing', :'sl'));
select test.throws('a renter who blocked a lister hears why too', format($$select app.rental_create('{"slug": "%s", "account_id": "%s", "start": "%s", "end": "%s"}')$$, :'sl', :'re', pg_temp.soon(25), pg_temp.soon(26)), 'You blocked this member');
update app.listing set sale_mode = 'both', sale_price_cents = 9000, sale_qty = 2 where id = :'ls';
select app.api('member_block_set', jsonb_build_object('account_id', :'li', 'request_id', :'rq'));
delete from app.member_block where blocker_id = :'re';
select test.throws('nothing is sold to a blocked member', format($$select app.api('sale_begin', '{"account_id": "%s", "slug": "%s", "token_sha256": "%s"}')$$, :'re', :'sl', encode(sha256('blk'::bytea), 'hex')), 'not for sale');

-- forbidden things
select test.eq('weapons, drugs and illegal things are named', (select string_agg(coalesce(app.listing_forbidden(t), '-'), ',' order by n) from (values (1, 'Hunting rifle'), (2, '9mm ammo'), (3, 'Fusil de chasse'), (4, 'Vape pen'), (5, 'Fake ID'), (6, 'Cannabis plants'), (7, 'Fireworks')) x(n, t)), 'rifle,ammo,fusil,vape,fake id,cannabis,fireworks');
select test.eq('things that only sound like it are fine', (select string_agg(t || ' ' || app.listing_forbidden(t), ', ') from unnest(array['Glue gun', 'Cordless nail gun', 'Gun safe', 'Paintball marker', 'Nerf gun party pack', 'Shotgun microphone', 'Cannabis grow tent', 'Weed whacker', 'Pirate costume with sword', 'Sword costume', 'T-shirt cannon', 'Pistolet à peinture', 'Massage gun', 'Cold spark fireworks machine', 'Photo bomb props', 'Method acting book', 'Escort trailer', 'Bullet blender', 'Tattoo gun', 'Stud gun', 'Riveting gun', 'Sandblaster gun', 'Texture hopper gun', 'Ramset gun', 'Powder actuated gun', 'Gun-style grease gun', 'Pistolet à clous', 'Pistolet cloueur', 'Pistolet de massage', 'Pistolet à souder', 'Pistolet de scellement', 'Fusil à colle', 'Sword fern planter', 'Cigarette disposal bin', 'Ice bomb mold', 'Knife block', 'Shot glass set']) t where app.listing_forbidden(t) is not null), null);
select test.eq('a harmless word beside it hides nothing', (select string_agg(app.listing_forbidden(t), ',') from unnest(array['Toy hauler trailer and handgun', 'Prop shop: real rifle', 'Costume and handgun']) t), 'handgun,rifle,handgun');
select test.mk_listing(:'li', 'Hunting rifle with scope') as gun \gset
select test.eq('it is refused with the word and the draft stays', (select (r ->> 'reason') || '/' || (r ->> 'word') || '/' || (r ->> 'status') from (select app.listing_submit(:'gun', :'li') as r) x), 'forbidden/rifle/draft');
select test.throws('staff cannot publish it by mistake', format($$select app.listing_publish('%s')$$, :'gun'), 'does not allow');
select app.api('listing_save', jsonb_build_object('account_id', :'li', 'id', :'ls', 'fields', '{"title": "Taser for sale"}'::jsonb));
select test.eq('a live listing renamed to one goes back to a draft', (select status from app.listing where id = :'ls'), 'draft');
select test.mk_listing(:'li', 'Large garden shed') as shed \gset
update app.listing set description = 'A large garden shed for storage. Please keep no firearms inside it, ever.' where id = :'shed';
select test.eq('such a word in the description goes to a person', app.listing_submit(:'shed', :'li') ->> 'reason', 'forbidden_check');
select app.listing_decide(:'shed', true);
select app.api('listing_save', jsonb_build_object('account_id', :'li', 'id', :'shed', 'fields', '{"price_day": "44"}'::jsonb));
select test.eq('once a person said yes, another price does not send it back', (select status from app.listing where id = :'shed'), 'published');
select app.api('listing_save', jsonb_build_object('account_id', :'li', 'id', :'shed', 'fields', '{"description": "A large garden shed for storage. No firearms and no drugs inside it, please."}'::jsonb));
select test.eq('another text does', (select status from app.listing where id = :'shed'), 'review');

-- the map: shop items, by words, category and part of the map
select app.api('map_search', '{"bounds": {"s": 49.1, "n": 49.5, "w": -123.5, "e": -122.8}}') as m0 \gset
select test.ok('shops with items stand on the map', exists (select 1 from jsonb_array_elements(:'m0'::jsonb -> 'shops') s where s ->> 'name' = 'Sample Peak Tool Rentals' and (s ->> 'items')::integer > 0 and s #>> '{item,title}' is not null));
select test.eq('by words: the shop that has it, with the item', (select string_agg((s ->> 'name') || ': ' || (s #>> '{item,title}'), ', ') from jsonb_array_elements(app.api('map_search', '{"q": "hammer drill", "bounds": {"s": 49.1, "n": 49.5, "w": -123.5, "e": -122.8}}') -> 'shops') s), 'Sample Peak Tool Rentals: Hammer drill');
select test.eq('a part of the map without shops has none', app.api('map_search', '{"bounds": {"s": 60, "n": 61, "w": -100, "e": -99}}') -> 'shops', '[]'::jsonb);
-- a phone as stored (+1 and ten digits) or as written: a bare 555 also stands in random ids and failed by chance
select test.ok('no email or phone on the map', not :'m0' ~ '(example\.test|\+1\d{10}|\(?555\)?[ .-]+\d{3}[ .-]+\d{4})');

-- the import and the places
select app.api('source_import', '{"place_id": "toronto", "region": "BC", "source": "overture", "data": {"elements": [
  {"type": "overture", "id": "long1", "lat": 49.281, "lon": -123.121, "listed": true, "tags": {"name": "The Sample Family Equipment, Tent, Table, Chair, Linen and Special Event Rental Company", "shop": "rental", "rental": "party", "website": "https://long1.test/", "addr:city": "Sampleville"}},
  {"type": "overture", "id": "long2", "lat": 49.299, "lon": -123.105, "listed": true, "tags": {"name": "The Sample Family Equipment, Tent, Table, Chair, Linen and Special Event Rental Company", "shop": "rental", "rental": "party", "website": "https://long2.test/", "addr:city": "Sampleville"}}]}}'::jsonb);
select test.ok('two shops with one very long name both get an address of at most 80', (select count(*) >= 1 and max(length(slug)) <= 80 from app.source_business where source_ref in ('overture/long1', 'overture/long2')));
select test.ok('Hamilton Township is not in the city of Hamilton', (select app.geo_km(a.lat, a.lng, b.lat, b.lng) > 100 from app.place a, app.place b where a.id = 'hamilton' and b.id = 'hamilton-township'));

-- a night
select test.mk_listing(:'li', 'Sample cabin by the lake', 3, 'stays') as cab \gset
update app.listing set price_day_cents = null where id = :'cab';
select test.ok('a stay asks for a price per night', 'Price per night' = any (app.listing_missing(:'cab')));
