-- 0257: rent by kind (REQ-053). The lowest price a day near the renter is picked, the next one is of the same kind, an empty kind is told.
select test.suite('rent by kind');
insert into app.place (id, name, region, lat, lng, gta, active, shop_town, official_name, tier, area, csd_type) values ('kindton', 'Kindton', 'NL', 47.0, -60.0, false, true, false, 'Kindton', 'single', 'NL', 'Town');
select test.mk_account('kind-lister') as li \gset
select test.mk_account('kind-second') as l2 \gset
select test.mk_account('kind-third') as l3 \gset
select test.mk_account('kind-shop') as sa \gset
select test.mk_account('kind-renter') as re \gset
select test.mk_listing(:'li', 'Kind drill of a person') as ld \gset
select app.listing_submit(:'ld', :'li');
select test.mk_listing(:'l2', 'Kind ladder next door') as ll \gset
select app.listing_submit(:'ll', :'l2');
select test.mk_listing(:'l3', 'Kind hammer drill') as l3d \gset
select app.listing_submit(:'l3d', :'l3');
set session_replication_role = replica;
update app.listing set slug = coalesce(slug, replace(lower(title), ' ', '-')), status = 'published', place_id = 'kindton', category_id = 'tools', price_day_cents = 2500, rent_mode = 'daily', published_at = now() where id in (:'ld', :'ll', :'l3d');
update app.listing set price_day_cents = 2000 where id = :'ll';
update app.listing set price_day_cents = 9000 where id = :'l3d';
insert into app.source_business (id, source, source_ref, name, place_id, lat, lng, account_id, listed, slug, stock_n) values ('00000000-0000-4000-8000-00000000cd01', 'fixture', 'kinds1', 'Kind Shop', 'kindton', 47.01, -60.0, :'sa', true, 'kind-shop-1', 1);
insert into app.source_item (business_id, tag, title, category_id, ref, price_day_cents, price_weekend_cents, price_week_cents, price_flat_cents, seq) select '00000000-0000-4000-8000-00000000cd01', 'tools', t, 'tools', 'kinditem' || n, d, we, w, fl, n
  from (values (1, 'Kind drill, by the weekend', null::integer, 4000, null::integer, null::integer), (2, 'Kind drill, by the day', 3000, null, null, null), (3, 'Kind drill for a fixed sum', null, null, null, 500), (4, 'Kind drill without a price', null, null, null, null), (5, 'Kind chainsaw', 1000, null, null, null), (6, 'Kind drill bit set', 300, null, null, null), (7, 'Battery for a kind drill', 200, null, null, null)) v(n, t, d, we, w, fl);
set session_replication_role = origin;
create function pg_temp.pick(j text default '{}') returns jsonb language sql as $$ select app.api('pick', jsonb_build_object('place', 'kindton', 'kind', 'drill', 'start', (now() at time zone 'America/Toronto')::date + 20, 'end', (now() at time zone 'America/Toronto')::date + 21) || j::jsonb) $$;
select test.ok('the lowest price a day, a weekend counted as two', pg_temp.pick() ->> 'title' = 'Kind drill, by the weekend' and pg_temp.pick() ->> 'day_cents' = '2000');
select test.ok('a part for the thing is never the thing', (select bool_and(app.pick_fits(k.word, k.never, v.t) = v.ok) from app.pick_kinds() k join (values ('drill', 'Drill bit set', false), ('drill', 'Battery for cordless drill', false), ('drill', 'Hammer drill with bits', true), ('drill', '18V battery drill', true), ('saw', 'Saw blade', false), ('saw', 'Tile saw, blade included', true),
  ('chairs', 'Chair cover', false), ('chairs', 'White folding chair', true), ('chairs', 'Bar stool', false), ('party_tent', 'Tent weight', false), ('party_tent', '20x20 frame tent with side walls', true), ('speaker', 'Speaker stand', false), ('speaker', 'JBL speaker', true), ('camera', 'Camera battery', false), ('bike', 'Bike rack', false), ('bike', 'Mountain bike', true),
  ('trailer', 'Trailer hitch lock', false), ('ladder', 'Ladder stabilizer', false), ('floor_cleaner', 'Floor fan', false), ('floor_cleaner', 'Carpet cleaner', true)) v(c, t, ok) on v.c = k.code));
-- 0261: what the live site picked on Jan 1 2027, and what stood beside it
select test.eq('parts, services and games are refused, the thing is taken', (select string_agg(k.code || ': ' || v.t, '; ') from app.pick_kinds() k join (values ('ladder', 'Ladder Frame', false), ('ladder', 'Ladder Toss Game', false), ('ladder', 'Ladder Hoist - 35'' 200lb', false), ('ladder', 'Ladder - Step 8''', true), ('ladder', '10'' Step Ladder - fibreglass', true),
  ('party_tent', 'Tent Hooks', false), ('party_tent', 'Marquee Side Wall - Window -10 Ft', false), ('party_tent', 'Tent Package C 151 - 200 Guests', false), ('party_tent', 'Marquee letters and numbers', false), ('party_tent', '10'' x 10'' Marquee Tent', true), ('party_tent', '20x20 frame tent with side walls', true),
  ('chairs', 'Chair - Set Up', false), ('chairs', 'Chair - Teardown', false), ('chairs', 'Chair Tie - Poly 8"x110"', false), ('chairs', 'Child - Folding Chair - White', false), ('chairs', 'Folding Chair - Plastic Black', true),
  ('speaker', 'Sound System - Mic Stand - Adjustable Height', false), ('speaker', 'Speaker Microphone', false), ('speaker', 'Sound System w/Stand - Speaker, Stand, Media input', true), ('speaker', 'Portable Speaker with Wireless Microphones', true),
  ('camping_tent', '10x20 Pop-Up Tents', false), ('camping_tent', '20x40 tent', false), ('camping_tent', 'North Face VE 25 - 3 Person Tent', true), ('trailer', 'Snowmobile Trailer', false), ('trailer', 'Trailer - 5'' x 10'' 5200LBS Utility', true), ('generator', 'Deity wireless timecode generator kit', false), ('generator', 'Generator - 2800W Inverter', true),
  ('saw', 'Cut-Off Saw 12" - without blade', true), ('camera', 'Video Camera Tripod with Fluid HEAD', false), ('bike', 'Bike Travel Bags', false), ('bike', 'Kids'' bike', true), ('chairs', 'High Back Banquet Chair', true), ('chairs', 'High chair', false), ('chairs', 'Housse de chaise', false), ('chairs', 'Couvre-chaise', false), ('chairs', 'Chaise pliante', true), ('party_tent', '20x20 Tent - 40 Person', true), ('speaker', 'Powered Speaker - Built-in Amplifier', true), ('saw', 'Cart Saw 14" - incl. diamond blade', true), ('camping_tent', 'Coleman Tent 8x7', true), ('camping_tent', 'Pop-up camping tent 2 person', true)) v(c, t, ok) on v.c = k.code where app.pick_fits(k.word, k.never, v.t) is distinct from v.ok), null);
select test.ok('a person is never given their own listing', pg_temp.pick(jsonb_build_object('account_id', :'li')::text) ->> 'url' like '/request/%' and not exists (select 1 from app.pick_rows(47, -60, 'drill', :'li') where id = :'ld'));
select test.ok('the page of the item comes with it', pg_temp.pick() ->> 'url' like '/request/%');
update app.source_item set gone_at = now() where ref = 'kinditem1';
select test.eq('the next lowest is the listing of a person', pg_temp.pick() ->> 'url', (select '/listing/' || slug from app.listing where id = :'ld'));
update app.listing set available_from = current_date + 60 where id = :'ld';
select test.eq('a listing that is not free on the days is not picked', pg_temp.pick() ->> 'title', 'Kind drill, by the day');
update app.listing set available_from = null where id = :'ld';
select test.eq('another kind has its own', pg_temp.pick('{"kind": "saw"}') ->> 'title', 'Kind chainsaw');
select test.ok('nothing of a kind: null, never another kind', pg_temp.pick('{"kind": "bike"}') is null and pg_temp.pick('{"kind": "castle"}') is null);
select test.throws('no days', $$select app.api('pick', '{"kind": "drill"}')$$, 'Choose a first day');
select test.throws('a day that has passed', $$select app.api('pick', '{"kind": "drill", "start": "2020-01-01"}')$$, 'Choose a first day');
select test.ok('the tiles say the same price', app.api('kinds', '{"place": "kindton"}') @> '[{"code": "drill", "open": true, "from_cents": 2500, "per": "a day", "href": "/pick?kind=drill"}, {"code": "bike", "open": false, "from_cents": null}]');
-- a part with a name nobody thought of: far under the price of the others, so never picked and never the price on the tile (0261)
insert into app.source_item (business_id, tag, title, category_id, ref, price_day_cents, seq) select '00000000-0000-4000-8000-00000000cd01', 'tools', 'Kind drill ' || t, 'tools', 'kindlow' || n, d, 20 + n from (values (1, 'whatsit', 150), (2, 'blue', 2600), (3, 'red', 2700), (4, 'green', 2800), (5, 'small one', 400)) v(n, t, d);
select test.eq('a price far under the others is not picked, a low one is', pg_temp.pick() ->> 'title', 'Kind drill small one');
select test.ok('and the tile says the same', app.api('kinds', '{"place": "kindton"}') @> '[{"code": "drill", "from_cents": 400}]');
delete from app.source_item where ref like 'kindlow%';
-- a request keeps the kind, and goes on only inside it
create function pg_temp.ask(p_ref text, p_pick text, p_who uuid) returns uuid language sql as $$ select (app.item_ask_create(jsonb_build_object('account_id', p_who, 'item_id', (select id from app.source_item where ref = p_ref), 'pick', p_pick, 'phone', '+14165550142', 'start', (now() at time zone 'America/Toronto')::date + 20, 'end', (now() at time zone 'America/Toronto')::date + 21)) ->> 'id')::uuid $$;
select pg_temp.ask('kinditem2', 'drill', :'re') as a1 \gset
select test.ok('the request says the kind and the price the renter saw', (select pick = 'drill' and base_cents = 3000 from app.ask_chain where chain_id = :'a1'));
select test.ok('Support reads that any drill is fine', exists (select 1 from app.todo where subject = 'ask:' || :'a1' and title like '%Any drill at that price is fine.%'));
select pg_temp.ask('kinditem5', 'drill', :'re') as a2 \gset
select test.ok('a kind the item is not is dropped', (select pick is null from app.ask_chain where chain_id = :'a2'));
update app.setting set value = 'true', updated_at = now() - interval '9 days' where key = 'chase_on';
update app.item_ask set status = 'declined' where id = :'a1';
update app.item_ask set ended_at = now() where id = :'a2';
select app.item_ask_chase(((now() at time zone 'America/Toronto')::date + time '12:00') at time zone 'America/Toronto');
select test.eq('the next one is a drill, though a ladder is nearer in price', (select listing_id from app.item_ask where chain_id = :'a1' and hop = 1), :'ld'::uuid);
update app.item_ask set status = 'declined' where chain_id = :'a1' and hop = 1;
update app.rent_request set status = 'declined', answered_at = now() where id = (select request_id from app.item_ask where chain_id = :'a1' and hop = 1);
select app.item_ask_chase(((now() at time zone 'America/Toronto')::date + time '12:00') at time zone 'America/Toronto');
select test.ok('a dearer one waits for the yes of the renter', (select ask_listing_id = :'l3d' and ask_cents = 9000 from app.ask_chain where chain_id = :'a1') and not exists (select 1 from app.item_ask where chain_id = :'a1' and hop = 2));
-- an empty kind is told once
select app.pick_watch();
select test.ok('one To do for an empty kind', (select count(*) from app.todo where subject = 'kind-empty:bouncy_castle' and done_at is null) = 1);
select test.eq('not twice', app.pick_watch(), 0);
select test.throws('visitors never call it themselves', $$set local role anon; select app.api_pick('{}')$$, 'permission denied');
reset role;
set session_replication_role = replica;
delete from app.source_item where ref like 'kind%'; update app.listing set status = 'paused' where id in (:'ld', :'ll', :'l3d'); delete from app.source_business where source_ref = 'kinds1';
set session_replication_role = origin;
update app.todo set done_at = now() where subject like 'kind-empty:%';
