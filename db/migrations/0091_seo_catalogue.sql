-- 0091 SEO catalogue (programmatic pages): items to rent in every category, places (every Canadian neighbourhood,
-- every state or province elsewhere, marked coming soon), and the multiplier terms (rental length, occasion, audience,
-- season). Estimates are computed in the app from the category model below and are always labelled as estimates.
-- The datasets themselves (GeoNames places, Open Library books, Wikidata models, licensed CSVs) are loaded by
-- scripts/seo/import.mjs on the server; this migration holds the tables, the reads and a small curated starter set.
-- new work: no catalogue of things to rent existed in the reference platform.

-- Every item may be rented: the catalogue's categories beyond the first twelve.
insert into app.category (id, name, blurb, examples, sort) values
  ('books-media', 'Books and media', 'Textbooks, novels and reference books for a term, a book club or a trip, from readers nearby.', 'textbook, novel, cookbook', 90),
  ('games-toys', 'Games and toys', 'Board games, consoles and building sets for game night or a holiday weekend.', 'board game, game console, LEGO set', 100),
  ('kitchen-appliances', 'Kitchen and appliances', 'Stand mixers, espresso machines and catering gear for the big meal or the party.', 'stand mixer, espresso machine, chafing dishes', 110),
  ('furniture-decor', 'Furniture and decor', 'Backdrops, tables and decor for a wedding, a shoot or a pop-up dinner.', 'wedding arch, neon sign, dining table', 120),
  ('fashion-costumes', 'Fashion and costumes', 'Tuxedos, gowns and costumes for the one night you need them.', 'tuxedo, wedding dress, costume', 130),
  ('fitness-wellness', 'Fitness and wellness', 'Treadmills, bikes and recovery gear to try before you buy or train through winter.', 'treadmill, exercise bike, massage gun', 140)
on conflict (id) do nothing;

insert into app.setting (key, value, label, grp, is_public) values
  ('seo_scope', '"core"', 'Which programmatic pages enter the sitemap: core (popular items and pages with live listings) or full (every catalogue item)', 'seo', false),
  ('seo_item_min_facts', '5', 'Fewest facts an item page needs before it is indexed', 'seo', false),
  ('seo_geo_radius_km', '25', 'How far from a place a listing counts toward that place page', 'seo', false),
  ('seo_open_countries', '["CA"]', 'Countries where Ajar is open; every other country shows coming soon', 'seo', false)
on conflict (key) do nothing;

-- Places: the shared world places of every Almash brand (kit world-places, GeoNames CC BY 4.0, Canadian neighbourhoods also
-- OpenStreetMap contributors, ODbL). Same columns as the kit's data files.
create table app.geo_place (
  slug        text primary key check (slug ~ '^[a-z0-9][a-z0-9-]{1,119}$'),
  country     text not null check (country ~ '^[A-Z]{2}$'),
  admin1      text,
  feature     text not null check (feature in ('country', 'region', 'city', 'neighbourhood')),
  name        text not null check (length(name) between 1 and 160),
  region_name text,
  lat         numeric(8,5), lng numeric(8,5),
  population  integer check (population is null or population >= 0),
  geoname_id  bigint unique,
  source      text not null default 'geonames',
  updated_at  timestamptz not null default now()
);
create index geo_place_region on app.geo_place (country, admin1, feature, name);
create index geo_place_pos on app.geo_place (lat, lng) where lat is not null;
create index geo_place_letter on app.geo_place (country, admin1, upper(left(name, 1)));
create trigger geo_place_touch before update on app.geo_place for each row execute function app.touch_updated();

-- Canada and its provinces and territories, with the shared world-places slugs (kit data: country-region-name, GeoNames region codes),
-- so the site works before the full load. The load (scripts/seo/import.mjs world) matches these rows by slug.
insert into app.geo_place (slug, country, admin1, feature, name, region_name, geoname_id, source) values
  ('canada', 'CA', null, 'country', 'Canada', null, 6251999, 'geonames'),
  ('canada-alberta', 'CA', '01', 'region', 'Alberta', 'Alberta', 5883102, 'geonames'),
  ('canada-british-columbia', 'CA', '02', 'region', 'British Columbia', 'British Columbia', 5909050, 'geonames'),
  ('canada-manitoba', 'CA', '03', 'region', 'Manitoba', 'Manitoba', 6065171, 'geonames'),
  ('canada-new-brunswick', 'CA', '04', 'region', 'New Brunswick', 'New Brunswick', 6087430, 'geonames'),
  ('canada-newfoundland-and-labrador', 'CA', '05', 'region', 'Newfoundland and Labrador', 'Newfoundland and Labrador', 6354959, 'geonames'),
  ('canada-nova-scotia', 'CA', '07', 'region', 'Nova Scotia', 'Nova Scotia', 6091530, 'geonames'),
  ('canada-ontario', 'CA', '08', 'region', 'Ontario', 'Ontario', 6093943, 'geonames'),
  ('canada-prince-edward-island', 'CA', '09', 'region', 'Prince Edward Island', 'Prince Edward Island', 6113358, 'geonames'),
  ('canada-quebec', 'CA', '10', 'region', 'Quebec', 'Quebec', 6115047, 'geonames'),
  ('canada-saskatchewan', 'CA', '11', 'region', 'Saskatchewan', 'Saskatchewan', 6141242, 'geonames'),
  ('canada-yukon', 'CA', '12', 'region', 'Yukon', 'Yukon', 6185811, 'geonames'),
  ('canada-northwest-territories', 'CA', '13', 'region', 'Northwest Territories', 'Northwest Territories', 6091069, 'geonames'),
  ('canada-nunavut', 'CA', '14', 'region', 'Nunavut', 'Nunavut', 6091732, 'geonames');

-- What an item costs and rents for, per category (editorial estimate parameters; an Admin may change them).
create table app.seo_category_model (
  category_id  text primary key references app.category (id),
  rent_day_pct numeric(5,2) not null check (rent_day_pct between 0.1 and 50),
  min_day_cents integer not null default 300 check (min_day_cents >= 100),
  basis        text not null default 'Ajar estimate from typical peer rental prices'
);
insert into app.seo_category_model (category_id, rent_day_pct, min_day_cents) values
  ('tools', 6, 1500), ('cameras-electronics', 4, 2500), ('party-events', 8, 1000), ('outdoor-camping', 5, 1500), ('sports', 3, 2000),
  ('music-gear', 4, 2000), ('home-garden', 6, 1500), ('baby-kids', 3, 800), ('equipment-hire', 1.2, 5000), ('vehicles-trailers', 1.5, 4000),
  ('boats-watercraft', 3, 2500), ('adventure-sports', 4, 1500), ('books-media', 3, 100), ('games-toys', 5, 500), ('kitchen-appliances', 5, 1000),
  ('furniture-decor', 6, 1500), ('fashion-costumes', 10, 3000), ('fitness-wellness', 3, 1500);

-- Items: one row per page-worthy thing to rent. kind: type (a pressure washer), model (a named model), book.
create table app.seo_item (
  slug        text primary key check (slug ~ '^[a-z0-9][a-z0-9-]{1,119}$'),
  category_id text not null references app.category (id),
  kind        text not null default 'type' check (kind in ('type', 'model', 'book')),
  name        text not null check (length(name) between 2 and 200),
  brand       text,
  buy_cents   integer check (buy_cents is null or buy_cents between 100 and 100000000),
  buy_basis   text not null default 'Ajar estimate of a typical new price in Canadian dollars',
  facts       jsonb not null default '{}'::jsonb,
  popular     boolean not null default false,
  source      text not null default 'ajar',
  source_url  text,
  license     text,
  updated_at  timestamptz not null default now()
);
create index seo_item_cat on app.seo_item (category_id, kind, lower(left(name, 1)));
create index seo_item_pop on app.seo_item (category_id, name) where popular;
create trigger seo_item_touch before update on app.seo_item for each row execute function app.touch_updated();
insert into app.seo_item (slug, category_id, name, buy_cents, popular, facts) values
  ('cordless-drill', 'tools', 'Cordless drill', 15000, true, '{"uses":["Hanging shelves and curtain rods","Assembling flat-pack furniture","Building a deck or fence"],"tip":"Ask for two batteries so one charges while you work."}'::jsonb),
  ('hammer-drill', 'tools', 'Hammer drill', 35000, true, '{"uses":["Drilling into brick or concrete","Mounting a TV on a masonry wall","Anchoring a fence post"],"tip":"Rent the bits that suit your wall; masonry bits wear out fast."}'::jsonb),
  ('circular-saw', 'tools', 'Circular saw', 16000, true, '{"uses":["Cutting plywood and lumber","Framing a shed","Trimming a deck"],"tip":"Check the blade is sharp and the guard moves freely before you leave."}'::jsonb),
  ('miter-saw', 'tools', 'Miter saw', 35000, true, '{"uses":["Trim and baseboard","Picture frames","Deck boards cut to length"],"tip":"A stand or two sawhorses makes long boards much easier."}'::jsonb),
  ('tile-saw', 'tools', 'Tile saw', 30000, true, '{"uses":["Bathroom and kitchen tiling","Backsplash cuts","Patio pavers"],"tip":"Water-cooled saws need a bucket of clean water; ask where to fill it."}'::jsonb),
  ('pressure-washer', 'tools', 'Pressure washer', 30000, true, '{"uses":["Driveways and patios","Fences and decks before staining","Siding and garage doors"],"tip":"Start on a hidden patch and keep the nozzle 30 cm from soft wood.","season":["spring","summer"]}'::jsonb),
  ('orbital-sander', 'tools', 'Orbital sander', 9000, true, '{"uses":["Smoothing furniture","Refinishing a table","Prepping a door before paint"],"tip":"Rent extra sanding discs in 80, 120 and 220 grit."}'::jsonb),
  ('reciprocating-saw', 'tools', 'Reciprocating saw', 13000, false, '{"uses":["Demolition","Cutting pipe"]}'::jsonb),
  ('jigsaw', 'tools', 'Jigsaw', 10000, false, '{"uses":["Curved cuts","Countertop cut-outs"]}'::jsonb),
  ('extension-ladder', 'tools', 'Extension ladder', 20000, true, '{"uses":["Cleaning eavestroughs","Painting the second floor","Roof checks"],"tip":"Set the base one metre out for every four metres of height.","season":["spring","summer","fall"]}'::jsonb),
  ('wet-dry-vacuum', 'tools', 'Wet and dry vacuum', 15000, true, '{"uses":["Flooded basements","Renovation dust","Cleaning the garage"],"tip":"Bring your own bags or ask the lister for a spare filter."}'::jsonb),
  ('paint-sprayer', 'tools', 'Paint sprayer', 25000, true, '{"uses":["Exterior fences","Whole-room repaints","Cabinet doors"],"tip":"Mask everything you do not want painted; overspray travels."}'::jsonb),
  ('mirrorless-camera', 'cameras-electronics', 'Mirrorless camera', 150000, true, '{"uses":["Weddings and events","Travel trips","Product shoots"],"tip":"Charge two batteries and bring a fast memory card."}'::jsonb),
  ('dslr-camera', 'cameras-electronics', 'DSLR camera', 90000, true, '{"uses":["Sports and school events","Portraits","Learning manual settings"],"tip":"Ask for the kit lens and a spare battery."}'::jsonb),
  ('telephoto-lens', 'cameras-electronics', 'Telephoto lens', 120000, true, '{"uses":["Wildlife and birds","Sports from the sideline","Concerts"],"tip":"Check the mount fits your camera body before you book."}'::jsonb),
  ('drone', 'cameras-electronics', 'Camera drone', 80000, true, '{"uses":["Real estate photos","Wedding aerials","Trail and travel footage"],"tip":"Read Transport Canada''s drone rules before your first flight.","season":["spring","summer","fall"]}'::jsonb),
  ('projector', 'cameras-electronics', 'Projector', 70000, true, '{"uses":["Backyard movie nights","Presentations","Game days"],"tip":"Ask about the screen and the cable you need for your laptop.","season":["summer"]}'::jsonb),
  ('action-camera', 'cameras-electronics', 'Action camera', 45000, true, '{"uses":["Ski and bike trips","Surfing and paddling","Road trip footage"],"tip":"Bring a big memory card; 4K video fills one quickly."}'::jsonb),
  ('camera-tripod', 'cameras-electronics', 'Camera tripod', 15000, false, '{"uses":["Long exposures","Video interviews"]}'::jsonb),
  ('camera-gimbal', 'cameras-electronics', 'Camera gimbal', 30000, false, '{"uses":["Smooth walking video","Event coverage"]}'::jsonb),
  ('vr-headset', 'cameras-electronics', 'VR headset', 50000, false, '{"uses":["Parties","Trying before buying"]}'::jsonb),
  ('folding-table', 'party-events', 'Folding table', 8000, true, '{"uses":["Buffets and drink stations","Craft fairs and market stalls","Garage sales"],"tip":"Measure your car or van before you book a dozen tables."}'::jsonb),
  ('folding-chairs', 'party-events', 'Folding chairs (set of 10)', 30000, true, '{"uses":["Backyard parties","Weddings","Funerals and community meetings"],"tip":"Count guests, then add two spares."}'::jsonb),
  ('party-tent', 'party-events', 'Party tent', 60000, true, '{"uses":["Weddings","Backyard birthdays","Market stalls"],"tip":"Ask for stakes and weights; a tent can lift in wind.","season":["spring","summer"]}'::jsonb),
  ('string-lights', 'party-events', 'String lights', 6000, true, '{"uses":["Patio dinners","Weddings","Holiday parties"],"tip":"Check the plug type and the length against your space."}'::jsonb),
  ('bouncy-castle', 'party-events', 'Bouncy castle', 90000, true, '{"uses":["Kids'' birthdays","School fairs","Block parties"],"tip":"It needs a power outlet close by and a flat patch of grass.","season":["spring","summer"]}'::jsonb),
  ('popcorn-machine', 'party-events', 'Popcorn machine', 15000, false, '{"uses":["Movie nights","Fundraisers"]}'::jsonb),
  ('karaoke-machine', 'party-events', 'Karaoke machine', 25000, false, '{"uses":["Birthdays","Office parties"]}'::jsonb),
  ('patio-heater', 'party-events', 'Patio heater', 20000, false, '{"uses":["Late-season dinners","Outdoor weddings"],"season":["fall","winter"]}'::jsonb),
  ('four-person-tent', 'outdoor-camping', 'Four-person tent', 30000, true, '{"uses":["Family camping weekends","Festival camping","Backyard sleepovers"],"tip":"Pitch it once at home to check every pole and peg is there.","season":["spring","summer","fall"]}'::jsonb),
  ('sleeping-bag', 'outdoor-camping', 'Sleeping bag', 15000, true, '{"uses":["Weekend camping","Sleepovers","Spare guest bedding"],"tip":"Match the temperature rating to the coldest night you expect.","season":["spring","summer","fall"]}'::jsonb),
  ('camp-stove', 'outdoor-camping', 'Camp stove', 10000, true, '{"uses":["Car camping","Backyard cookouts","Emergency cooking"],"tip":"Ask what fuel it uses and bring a full canister.","season":["spring","summer","fall"]}'::jsonb),
  ('cooler', 'outdoor-camping', 'Large cooler', 25000, true, '{"uses":["Camping trips","Tailgates","Fishing days"],"tip":"Pre-chill it with ice the night before for longer cold.","season":["summer"]}'::jsonb),
  ('backpacking-pack', 'outdoor-camping', 'Backpacking pack', 25000, true, '{"uses":["Multi-day hikes","Overseas travel","Scouts trips"],"tip":"Get the torso size right; ask the lister to help adjust it.","season":["spring","summer","fall"]}'::jsonb),
  ('roof-box', 'outdoor-camping', 'Roof box', 60000, true, '{"uses":["Ski trips","Family road trips","Moving a few boxes"],"tip":"Check it fits your roof bars and your car''s roof load limit.","season":["winter","summer"]}'::jsonb),
  ('road-bike', 'sports', 'Road bike', 120000, true, '{"uses":["Charity rides","Trying a new fitness hobby","Visiting tourists"],"tip":"Bring your own pedals and helmet if you prefer them.","season":["spring","summer","fall"]}'::jsonb),
  ('mountain-bike', 'sports', 'Mountain bike', 120000, true, '{"uses":["Trail weekends","Bike park days","Visiting guests"],"tip":"Ask about suspension travel and frame size before you book.","season":["spring","summer","fall"]}'::jsonb),
  ('ski-set', 'sports', 'Ski set (skis, boots, poles)', 70000, true, '{"uses":["A first ski weekend","Growing kids","Visiting family"],"tip":"Boots matter most; try them on at pickup.","season":["winter"]}'::jsonb),
  ('snowboard', 'sports', 'Snowboard', 50000, true, '{"uses":["Weekend trips","Learning to ride","Visitors"],"tip":"Check the stance width and bindings suit your boots.","season":["winter"]}'::jsonb),
  ('golf-clubs', 'sports', 'Golf club set', 90000, true, '{"uses":["Visitors","Trying the game","Corporate days"],"tip":"Ask whether a bag and a few balls are included.","season":["spring","summer","fall"]}'::jsonb),
  ('acoustic-guitar', 'music-gear', 'Acoustic guitar', 40000, true, '{"uses":["Learning before you buy","Campfire sessions","Recording a demo"],"tip":"Ask for a spare set of strings and a tuner."}'::jsonb),
  ('electric-guitar', 'music-gear', 'Electric guitar', 70000, true, '{"uses":["Gigs","Recording sessions","Trying a new sound"],"tip":"Pair it with an amp; check the cable and the strap."}'::jsonb),
  ('digital-piano', 'music-gear', 'Digital piano', 90000, true, '{"uses":["Practice for a recital","Weddings and events","Trying keys before buying"],"tip":"Ask if it comes with a stand, a pedal and a bench."}'::jsonb),
  ('dj-controller', 'music-gear', 'DJ controller', 50000, true, '{"uses":["House parties","Weddings","Learning to mix"],"tip":"Check your laptop software is supported."}'::jsonb),
  ('pa-system', 'music-gear', 'PA system', 80000, true, '{"uses":["Speeches and weddings","Small gigs","Community events"],"tip":"Ask how many speakers and microphones come with it."}'::jsonb),
  ('carpet-cleaner', 'home-garden', 'Carpet cleaner', 35000, true, '{"uses":["Move-out cleaning","Pet accidents","Spring cleaning"],"tip":"Pre-treat stains and use only the cleaner the machine takes."}'::jsonb),
  ('lawn-mower', 'home-garden', 'Lawn mower', 45000, true, '{"uses":["Overgrown lawns","Cottage weekends","Between your own mower''s repairs"],"tip":"Ask whether it is gas or battery and bring fuel or a spare charge.","season":["spring","summer","fall"]}'::jsonb),
  ('hedge-trimmer', 'home-garden', 'Hedge trimmer', 15000, true, '{"uses":["Cedar hedges","Garden clean-ups","Selling a house"],"tip":"Wear eye protection and keep both hands on the handles.","season":["spring","summer"]}'::jsonb),
  ('snow-blower', 'home-garden', 'Snow blower', 90000, true, '{"uses":["Long driveways","Heavy storms","Cottage clearing"],"tip":"Check fuel and ask how the shear pins are replaced.","season":["winter"]}'::jsonb),
  ('steam-cleaner', 'home-garden', 'Steam cleaner', 20000, false, '{"uses":["Grout and tile","Upholstery"]}'::jsonb),
  ('dehumidifier', 'home-garden', 'Dehumidifier', 30000, false, '{"uses":["Basements","After a leak"]}'::jsonb),
  ('stroller', 'baby-kids', 'Stroller', 40000, true, '{"uses":["Visiting family","Travel trips","Trying before buying"],"tip":"Ask for the rain cover and the fold-down size."}'::jsonb),
  ('travel-crib', 'baby-kids', 'Travel crib', 20000, true, '{"uses":["Holidays","Grandparent visits","Cottage weekends"],"tip":"Set it up once before you need it at bedtime."}'::jsonb),
  ('car-seat', 'baby-kids', 'Infant car seat', 30000, true, '{"uses":["Visiting grandparents","Short stays","Rental cars"],"tip":"Check the seat''s expiry date and that it has never been in a crash."}'::jsonb),
  ('high-chair', 'baby-kids', 'High chair', 15000, false, '{"uses":["Family visits","Parties"]}'::jsonb),
  ('baby-carrier', 'baby-kids', 'Baby carrier', 20000, false, '{"uses":["Hikes","Travel"]}'::jsonb),
  ('generator', 'equipment-hire', 'Portable generator', 100000, true, '{"uses":["Power cuts","Outdoor events","Job sites without power"],"tip":"Run it outside only, well away from windows.","season":["winter","summer"]}'::jsonb),
  ('scaffolding', 'equipment-hire', 'Scaffolding set', 80000, true, '{"uses":["House painting","Soffit and siding","Interior ceilings"],"tip":"Set it on firm, level ground and fit every guardrail."}'::jsonb),
  ('floor-sander', 'equipment-hire', 'Floor sander', 250000, false, '{"uses":["Refinishing hardwood"]}'::jsonb),
  ('concrete-mixer', 'equipment-hire', 'Concrete mixer', 50000, false, '{"uses":["Slabs and footings"]}'::jsonb),
  ('mini-excavator', 'equipment-hire', 'Mini excavator', 4000000, false, '{"uses":["Trenching","Foundations"]}'::jsonb),
  ('utility-trailer', 'vehicles-trailers', 'Utility trailer', 250000, true, '{"uses":["Moving house","Hauling yard waste","Furniture pickups"],"tip":"Check your vehicle''s towing rating and the hitch size."}'::jsonb),
  ('e-bike', 'vehicles-trailers', 'Electric bike', 200000, true, '{"uses":["Commuting trials","Tourist rides","Hilly routes"],"tip":"Ask the battery range and bring your own lock.","season":["spring","summer","fall"]}'::jsonb),
  ('camper-trailer', 'vehicles-trailers', 'Camper trailer', 1500000, false, '{"uses":["Family trips","Festivals"],"season":["summer"]}'::jsonb),
  ('canoe', 'boats-watercraft', 'Canoe', 120000, true, '{"uses":["Lake days","Portage trips","Scout outings"],"tip":"Bring paddles and life jackets or confirm they are included.","season":["summer"]}'::jsonb),
  ('kayak', 'boats-watercraft', 'Kayak', 80000, true, '{"uses":["Calm lakes","Fishing","Day trips"],"tip":"Check the roof rack or trailer you need to carry it.","season":["summer"]}'::jsonb),
  ('paddle-board', 'boats-watercraft', 'Stand-up paddle board', 90000, true, '{"uses":["Lake days","Beginner lessons","Yoga on water"],"tip":"Wear a leash and a life jacket every time.","season":["summer"]}'::jsonb),
  ('life-jacket', 'boats-watercraft', 'Life jacket', 15000, false, '{"uses":["Boating","Paddling"],"season":["summer"]}'::jsonb),
  ('climbing-harness', 'adventure-sports', 'Climbing harness', 10000, false, '{"uses":["Gym and crag climbing"]}'::jsonb),
  ('snowshoes', 'adventure-sports', 'Snowshoes', 20000, true, '{"uses":["Winter hikes","First-time trails","Visitors"],"tip":"Wear waterproof boots and warm socks.","season":["winter"]}'::jsonb),
  ('wetsuit', 'adventure-sports', 'Wetsuit', 35000, true, '{"uses":["Surf and paddle days","Cold-water swims","Dive trips"],"tip":"Try it on first; a snug fit keeps you warmer.","season":["summer"]}'::jsonb),
  ('trekking-poles', 'adventure-sports', 'Trekking poles', 10000, false, '{"uses":["Long hikes"]}'::jsonb),
  ('textbook', 'books-media', 'University textbook', 15000, true, '{"uses":["One-term courses","Exam prep","Trying a subject"],"tip":"Check the edition number your course needs.","season":["fall","winter"]}'::jsonb),
  ('hardcover-book', 'books-media', 'Hardcover book', 3500, false, '{"uses":["Book club reads","Reading before buying"]}'::jsonb),
  ('board-game', 'games-toys', 'Board game', 5000, true, '{"uses":["Game nights","Family holidays","Trying before buying"],"tip":"Count the pieces together at pickup."}'::jsonb),
  ('game-console', 'games-toys', 'Game console', 60000, true, '{"uses":["Parties","Holiday weekends","Trying a new system"],"tip":"Ask which controllers and games come with it."}'::jsonb),
  ('lego-set', 'games-toys', 'Large LEGO set', 15000, false, '{"uses":["Rainy days","Birthday gifts"]}'::jsonb),
  ('stand-mixer', 'kitchen-appliances', 'Stand mixer', 50000, true, '{"uses":["Holiday baking","Bread weekends","Wedding cakes"],"tip":"Ask which attachments are included."}'::jsonb),
  ('espresso-machine', 'kitchen-appliances', 'Espresso machine', 70000, true, '{"uses":["Parties","Weddings","Coffee bars"],"tip":"Bring fresh beans and a clean grinder."}'::jsonb),
  ('chafing-dish-set', 'kitchen-appliances', 'Chafing dish set', 10000, true, '{"uses":["Buffets","Catered events","Holiday dinners"],"tip":"Ask how many fuel cans are included."}'::jsonb),
  ('food-dehydrator', 'kitchen-appliances', 'Food dehydrator', 15000, false, '{"uses":["Jerky","Dried fruit"]}'::jsonb),
  ('ice-cream-maker', 'kitchen-appliances', 'Ice cream maker', 12000, false, '{"uses":["Parties"]}'::jsonb),
  ('arch-backdrop', 'furniture-decor', 'Wedding arch backdrop', 20000, true, '{"uses":["Weddings","Photo shoots","Proposals"],"tip":"Ask whether it comes with fabric and stands.","season":["spring","summer"]}'::jsonb),
  ('neon-sign', 'furniture-decor', 'Neon sign', 15000, false, '{"uses":["Parties","Shoots"]}'::jsonb),
  ('dining-table', 'furniture-decor', 'Dining table', 50000, false, '{"uses":["Pop-up dinners"]}'::jsonb),
  ('tuxedo', 'fashion-costumes', 'Tuxedo', 60000, true, '{"uses":["Weddings","Galas","Proms"],"tip":"Book a fitting a week early; alterations are rarely allowed."}'::jsonb),
  ('wedding-dress', 'fashion-costumes', 'Wedding dress', 150000, true, '{"uses":["Weddings","Photo shoots","Renewals"],"tip":"Ask about cleaning and who pays for damage."}'::jsonb),
  ('costume', 'fashion-costumes', 'Costume', 12000, false, '{"uses":["Halloween","Theme parties"],"season":["fall"]}'::jsonb),
  ('treadmill', 'fitness-wellness', 'Treadmill', 150000, true, '{"uses":["Winter training","Trying before buying","Short moves"],"tip":"Ask how heavy it is and who helps carry it."}'::jsonb),
  ('exercise-bike', 'fitness-wellness', 'Exercise bike', 90000, true, '{"uses":["Winter training","Rehab","Trying before buying"],"tip":"Check the seat height range fits you."}'::jsonb),
  ('kettlebell-set', 'fitness-wellness', 'Kettlebell set', 25000, false, '{"uses":["Home workouts"]}'::jsonb),
  ('massage-gun', 'fitness-wellness', 'Massage gun', 25000, false, '{"uses":["Recovery","Trips"]}'::jsonb);

-- Multiplier terms. Occasion, audience and season become pages; rental length (duration) is only a price table on an
-- item page, never a page of its own (owner, Dec 5). days is how many day-rates a rental of that length usually costs
-- (a weekend is two, a week about five, a month about fifteen): an estimate, never a quote.
create table app.seo_term (
  kind       text not null check (kind in ('duration', 'occasion', 'audience', 'season')),
  slug       text not null check (slug ~ '^[a-z][a-z0-9-]{1,39}$'),
  name       text not null,
  blurb      text not null,
  days       numeric(5,1) check (days is null or days > 0),
  categories text[],
  sort       integer not null default 100,
  primary key (kind, slug)
);
insert into app.seo_term (kind, slug, name, blurb, days, sort) values
  ('duration', 'day', 'a day', 'One day is the base price a lister sets. Pick it up in the morning and return it the same evening.', 1, 10),
  ('duration', 'weekend', 'a weekend', 'A weekend covers two days. Many listers set a lower price for two or more days, so the second day often costs less than the first.', 2, 20),
  ('duration', 'week', 'a week', 'A week costs about five day-rates on a typical listing, because listers set a weekly price below seven single days.', 5, 30),
  ('duration', 'month', 'a month', 'A month is the cheapest way to use something you only need for a season. Typical monthly prices work out near fifteen day-rates.', 15, 40);
insert into app.seo_term (kind, slug, name, blurb, categories, sort) values
  ('occasion', 'moving', 'a move', 'Moving day goes faster with the right gear for a day or two, then it goes back to its owner.', array['vehicles-trailers', 'equipment-hire', 'tools', 'fitness-wellness'], 10),
  ('occasion', 'wedding', 'a wedding', 'Weddings need many things once: tents, chairs, lights, backdrops, sound and a camera. Renting keeps the budget for the day itself.', array['party-events', 'furniture-decor', 'fashion-costumes', 'cameras-electronics', 'music-gear', 'kitchen-appliances'], 20),
  ('occasion', 'camping-trip', 'a camping trip', 'A weekend under canvas does not need a garage full of gear. Rent the tent, the stove and the cooler, then give them back.', array['outdoor-camping', 'boats-watercraft', 'adventure-sports', 'sports', 'cameras-electronics'], 30),
  ('occasion', 'home-renovation', 'a home renovation', 'A renovation needs tools you will use for a day or a week. Renting saves buying, storing and maintaining them.', array['tools', 'equipment-hire', 'home-garden', 'vehicles-trailers'], 40),
  ('occasion', 'birthday-party', 'a birthday party', 'Tables, chairs, games and sound for one afternoon, delivered by a neighbour instead of a shop.', array['party-events', 'games-toys', 'kitchen-appliances', 'music-gear', 'furniture-decor'], 50),
  ('occasion', 'photo-shoot', 'a photo shoot', 'Lenses, lights, backdrops and outfits for one shoot, so the kit matches the job.', array['cameras-electronics', 'furniture-decor', 'fashion-costumes'], 60),
  ('occasion', 'road-trip', 'a road trip', 'Roof boxes, trailers, child seats and camping gear for the trip, without a permanent place in the garage.', array['vehicles-trailers', 'outdoor-camping', 'baby-kids', 'cameras-electronics'], 70),
  ('occasion', 'garden-clean-up', 'a garden clean-up', 'Hedges, lawns and driveways are seasonal jobs. Rent the machine for the weekend.', array['home-garden', 'tools', 'equipment-hire'], 80),
  ('occasion', 'movie-night', 'a movie night', 'A projector, a speaker and a screen turn a backyard or a living room into a cinema for one evening.', array['cameras-electronics', 'party-events', 'games-toys'], 90),
  ('occasion', 'exam-term', 'a school term', 'Textbooks are used for one term. Borrowing one from a student who finished the course costs a fraction of new.', array['books-media'], 100),
  ('occasion', 'holiday-hosting', 'hosting the holidays', 'Hosting a big meal once a year? Rent the extra chairs, mixers and serving gear and skip the storage.', array['kitchen-appliances', 'party-events', 'baby-kids', 'furniture-decor'], 110),
  ('occasion', 'ski-weekend', 'a ski weekend', 'Skis, boards, roof boxes and snowshoes for a weekend away, without a closet full of winter gear.', array['sports', 'adventure-sports', 'vehicles-trailers', 'outdoor-camping'], 120);
insert into app.seo_term (kind, slug, name, blurb, categories, sort) values
  ('audience', 'students', 'students', 'Students need a book for one term, not for life. Borrowing from someone who finished the course costs a fraction of new.', array['books-media'], 10),
  ('audience', 'contractors', 'contractors', 'A job needs a tool once. Renting from a peer can be quicker than the rental counter and cheaper than buying for one project.', array['tools', 'equipment-hire'], 20),
  ('audience', 'event-planners', 'event planners', 'Planners need dependable gear on set dates. Renting from several nearby owners spreads the load.', array['party-events', 'furniture-decor', 'music-gear', 'kitchen-appliances'], 30),
  ('audience', 'photographers', 'photographers', 'Try a lens before you buy it, or add a second body for a big shoot.', array['cameras-electronics'], 40),
  ('audience', 'new-parents', 'new parents', 'Babies outgrow gear fast. Renting a stroller, a crib or a carrier avoids buying what you will use for a few months.', array['baby-kids'], 50),
  ('audience', 'homeowners', 'homeowners', 'Home projects come in bursts. Renting the right tool for a weekend beats buying one you use twice.', array['tools', 'home-garden'], 60),
  ('audience', 'musicians', 'musicians', 'Try an instrument before buying it, or hire gear for a single gig.', array['music-gear'], 70);
insert into app.seo_term (kind, slug, name, blurb, sort) values
  ('season', 'spring', 'spring', 'Spring is when yards, patios and bikes come out of storage.', 10),
  ('season', 'summer', 'summer', 'Summer is the busiest time for camping, water, garden and event gear.', 20),
  ('season', 'fall', 'fall', 'Fall is the season for clean-ups, back-to-school and the last trips of the year.', 30),
  ('season', 'winter', 'winter', 'Winter is the season for snow clearing, sports and holiday hosting.', 40);

alter table app.geo_place enable row level security;
alter table app.seo_category_model enable row level security;
alter table app.seo_item enable row level security;
alter table app.seo_term enable row level security;
revoke all on app.geo_place, app.seo_category_model, app.seo_item, app.seo_term from public, anon, authenticated;
grant select on app.geo_place, app.seo_category_model, app.seo_item, app.seo_term to service_role;
grant insert, update, delete on app.geo_place, app.seo_item to service_role;

-- Distance in kilometres between two points (haversine).
create function app.geo_km(a_lat numeric, a_lng numeric, b_lat numeric, b_lng numeric) returns numeric language sql immutable parallel safe as $$
  select 6371 * 2 * asin(least(1, sqrt(power(sin(radians(b_lat - a_lat) / 2), 2) + cos(radians(a_lat)) * cos(radians(b_lat)) * power(sin(radians(b_lng - a_lng) / 2), 2))))::numeric $$;

-- Facts an item page can state: each use, each other filled field, the purchase estimate and the rental estimate.
-- One count, used by the page, the index gate and the sitemap.
create function app.seo_fact_count(i app.seo_item) returns integer language sql stable set search_path = app, pg_temp as $$
  select coalesce((select sum(case when jsonb_typeof(e.v) = 'array' then jsonb_array_length(e.v) when jsonb_typeof(e.v) = 'null' or e.v = '""'::jsonb then 0 else 1 end)::integer
    from jsonb_each(i.facts) e(k, v)), 0) + (i.buy_cents is not null)::integer + 1 $$;

-- Is Ajar open in this country? Every other country is coming soon.
create function app.geo_open(p_country text) returns boolean language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(app.setting('seo_open_countries') ? p_country, false) $$;

-- Real listings near a point (or everywhere when no point): count, listers, day price spread. Never invented.
create function app.seo_live(p_lat numeric, p_lng numeric, p_category text, p_km integer default null) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('count', count(*), 'listers', count(distinct l.account_id), 'min_cents', min(l.price_day_cents), 'max_cents', max(l.price_day_cents),
    'median_cents', (percentile_cont(0.5) within group (order by l.price_day_cents))::integer, 'lastmod', max(l.updated_at))
  from app.listing l left join app.place pl on pl.id = l.place_id
  where l.status = 'published' and l.price_day_cents is not null and (p_category is null or l.category_id = p_category)
    and (p_lat is null or (pl.lat is not null and app.geo_km(p_lat, p_lng, pl.lat, pl.lng) <= coalesce(p_km, app.setting_int('seo_geo_radius_km')))) $$;

-- Places and (place, category) pairs that pass the inventory gate: at least seo_min_listings live listings in range.
create function app.seo_gated_pairs() returns table (slug text, category_id text, n bigint, lastmod timestamptz) language sql stable security definer set search_path = app, pg_temp as $$
  select g.slug, l.category_id, count(*), max(l.updated_at)
  from app.listing l join app.place pl on pl.id = l.place_id and pl.lat is not null
  join app.geo_place g on g.lat between pl.lat - app.setting_int('seo_geo_radius_km') / 100.0 and pl.lat + app.setting_int('seo_geo_radius_km') / 100.0
    and g.lng between pl.lng - app.setting_int('seo_geo_radius_km') / 60.0 and pl.lng + app.setting_int('seo_geo_radius_km') / 60.0
    and g.feature in ('city', 'neighbourhood') and app.geo_open(g.country)
    and app.geo_km(pl.lat, pl.lng, g.lat, g.lng) <= app.setting_int('seo_geo_radius_km')
  where l.status = 'published' and l.category_id is not null
  group by g.slug, l.category_id having count(*) >= app.setting_int('seo_min_listings') $$;

-- The places a page can name: cities and neighbourhoods.
create function app.seo_geo_places() returns table (slug text) language sql stable security definer set search_path = app, pg_temp as $$
  select slug from app.geo_place where feature in ('city', 'neighbourhood') $$;

-- ------------------------------------------------------------------ public reads (the gateway)
create function app.api_seo_item(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare i app.seo_item; g app.geo_place; km integer := app.setting_int('seo_geo_radius_km');
begin
  select * into i from app.seo_item where slug = p ->> 'slug';
  if not found then return null; end if;
  if p ->> 'place' is not null then
    select * into g from app.geo_place where slug = p ->> 'place' and feature in ('city', 'neighbourhood');
    if not found then return null; end if;
  end if;
  return jsonb_build_object(
    'item', jsonb_build_object('slug', i.slug, 'category_id', i.category_id, 'kind', i.kind, 'name', i.name, 'brand', i.brand, 'buy_cents', i.buy_cents, 'buy_basis', i.buy_basis,
      'facts', i.facts, 'popular', i.popular, 'source', i.source, 'source_url', i.source_url, 'license', i.license, 'lastmod', i.updated_at, 'fact_count', app.seo_fact_count(i)),
    'category', (select jsonb_build_object('id', c.id, 'name', c.name, 'blurb', c.blurb) from app.category c where c.id = i.category_id),
    'model', (select jsonb_build_object('rent_day_pct', m.rent_day_pct, 'min_day_cents', m.min_day_cents, 'basis', m.basis) from app.seo_category_model m where m.category_id = i.category_id),
    'min_facts', app.setting_int('seo_item_min_facts'), 'min_listings', app.setting_int('seo_min_listings'), 'km', km,
    'commission_percent', app.setting_int('lister_commission_percent'),
    'live', app.seo_live(g.lat, g.lng, i.category_id, km),
    'place', case when g.slug is null then null else jsonb_build_object('slug', g.slug, 'name', g.name, 'region', g.region_name, 'country', g.country, 'admin1', g.admin1, 'feature', g.feature, 'open', app.geo_open(g.country)) end,
    'related', (select coalesce(jsonb_agg(jsonb_build_object('slug', r.slug, 'name', r.name, 'buy_cents', r.buy_cents, 'popular', r.popular, 'fact_count', app.seo_fact_count(r)) order by r.popular desc, r.name), '[]'::jsonb)
      from (select * from app.seo_item x where x.category_id = i.category_id and x.slug <> i.slug and x.kind = i.kind order by x.popular desc, x.name limit 8) r));
end $$;

create function app.api_seo_catalogue(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  with s as (select * from app.seo_item where category_id = p ->> 'category' and (p ->> 'letter' is null or upper(left(name, 1)) = upper(p ->> 'letter')))
  select jsonb_build_object('total', (select count(*) from s),
    'letters', (select coalesce(jsonb_agg(jsonb_build_object('letter', l, 'n', n) order by l), '[]'::jsonb) from (select upper(left(name, 1)) l, count(*) n from app.seo_item where category_id = p ->> 'category' group by 1) x where l ~ '^[A-Z]$'),
    'min_facts', app.setting_int('seo_item_min_facts'),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('slug', t.slug, 'name', t.name, 'kind', t.kind, 'buy_cents', t.buy_cents, 'popular', t.popular, 'fact_count', t.fc) order by t.popular desc, t.name), '[]'::jsonb)
      from (select s.*, app.seo_fact_count(s) fc from s order by s.popular desc, s.name limit least(coalesce((p ->> 'limit')::integer, 100), 200) offset greatest(coalesce((p ->> 'offset')::integer, 0), 0)) t)) $$;

-- Places, by slug. A country gives its regions, a region its cities and neighbourhoods (by letter, paged), a city or
-- neighbourhood its live listings in range and nearby places. With no slug: the countries.
create function app.api_seo_geo(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare g app.geo_place; km integer := app.setting_int('seo_geo_radius_km'); lim integer := least(coalesce((p ->> 'limit')::integer, 120), 300);
begin
  if p ->> 'slug' is null then
    return jsonb_build_object('kind', 'countries', 'countries', (select coalesce(jsonb_agg(jsonb_build_object('slug', r.slug, 'name', r.name, 'code', r.country, 'open', app.geo_open(r.country), 'regions', (select count(*) from app.geo_place x where x.country = r.country and x.feature = 'region')) order by app.geo_open(r.country) desc, r.name), '[]'::jsonb)
      from app.geo_place r where r.feature = 'country'));
  end if;
  select * into g from app.geo_place where slug = p ->> 'slug';
  if not found then return null; end if;
  if g.feature = 'country' then
    return jsonb_build_object('kind', 'country', 'country', jsonb_build_object('slug', g.slug, 'name', g.name, 'code', g.country), 'open', app.geo_open(g.country),
      'regions', (select coalesce(jsonb_agg(jsonb_build_object('slug', r.slug, 'name', r.name, 'admin1', r.admin1, 'places', (select count(*) from app.geo_place x where x.country = r.country and x.admin1 = r.admin1 and x.feature in ('city', 'neighbourhood'))) order by r.name), '[]'::jsonb)
        from app.geo_place r where r.country = g.country and r.feature = 'region'));
  elsif g.feature = 'region' then
    return jsonb_build_object('kind', 'region', 'region', jsonb_build_object('slug', g.slug, 'name', g.name, 'country', g.country, 'admin1', g.admin1), 'open', app.geo_open(g.country),
      'country', (select jsonb_build_object('slug', c.slug, 'name', c.name) from app.geo_place c where c.country = g.country and c.feature = 'country' limit 1),
      'total', (select count(*) from app.geo_place x where x.country = g.country and x.admin1 = g.admin1 and x.feature in ('city', 'neighbourhood') and (p ->> 'letter' is null or upper(left(x.name, 1)) = upper(p ->> 'letter'))),
      'letters', (select coalesce(jsonb_agg(jsonb_build_object('letter', l, 'n', n) order by l), '[]'::jsonb) from (select upper(left(name, 1)) l, count(*) n from app.geo_place x where x.country = g.country and x.admin1 = g.admin1 and x.feature in ('city', 'neighbourhood') group by 1) q where l ~ '^[A-Z]$'),
      'places', (select coalesce(jsonb_agg(jsonb_build_object('slug', t.slug, 'name', t.name, 'feature', t.feature, 'population', t.population) order by t.name), '[]'::jsonb)
        from (select * from app.geo_place x where x.country = g.country and x.admin1 = g.admin1 and x.feature in ('city', 'neighbourhood') and (p ->> 'letter' is null or upper(left(x.name, 1)) = upper(p ->> 'letter'))
          order by x.name limit lim offset greatest(coalesce((p ->> 'offset')::integer, 0), 0)) t));
  end if;
  return jsonb_build_object('kind', 'place', 'place', jsonb_build_object('slug', g.slug, 'name', g.name, 'country', g.country, 'admin1', g.admin1, 'feature', g.feature, 'region', g.region_name, 'lat', g.lat, 'lng', g.lng, 'population', g.population, 'source', g.source),
    'open', app.geo_open(g.country), 'km', km, 'min_listings', app.setting_int('seo_min_listings'),
    'live', case when g.lat is null then null else app.seo_live(g.lat, g.lng, null, km) end,
    'by_category', case when g.lat is null then '[]'::jsonb else (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'live', app.seo_live(g.lat, g.lng, c.id, km)) order by c.sort), '[]'::jsonb) from app.category c where c.active) end,
    'nearby', case when g.lat is null then '[]'::jsonb else (select coalesce(jsonb_agg(jsonb_build_object('slug', n.slug, 'name', n.name, 'km', round(n.d, 1)) order by n.d), '[]'::jsonb)
      from (select x.slug, x.name, app.geo_km(g.lat, g.lng, x.lat, x.lng) d from app.geo_place x where x.slug <> g.slug and x.feature in ('city', 'neighbourhood') and x.country = g.country
        and x.lat between g.lat - 0.5 and g.lat + 0.5 and x.lng between g.lng - 0.8 and g.lng + 0.8 order by app.geo_km(g.lat, g.lng, x.lat, x.lng) limit 12) n) end,
    'region', (select jsonb_build_object('slug', r.slug, 'name', r.name) from app.geo_place r where r.country = g.country and r.admin1 = g.admin1 and r.feature = 'region' limit 1));
end $$;

create function app.api_seo_terms(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'slug', slug, 'name', name, 'blurb', blurb, 'days', days, 'categories', categories) order by kind, sort), '[]'::jsonb) from app.seo_term $$;

-- What the sitemap lists. kind items: item pages that pass the fact gate (popular items only while seo_scope is core).
-- places: open places with enough live listings in range. pairs: item in place, for gated (place, category) pairs.
create function app.api_seo_sitemap(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare lim integer := least(coalesce((p ->> 'limit')::integer, 25000), 25000); off integer := greatest(coalesce((p ->> 'offset')::integer, 0), 0);
  core boolean := app.setting('seo_scope') = '"core"'::jsonb; mf integer := app.setting_int('seo_item_min_facts');
begin
  if p ->> 'kind' = 'items' then
    return (select coalesce(jsonb_agg(jsonb_build_object('slug', t.slug, 'lastmod', t.updated_at) order by t.slug), '[]'::jsonb)
      from (select i.slug, i.updated_at from app.seo_item i where app.seo_fact_count(i) >= mf and (not core or i.popular) order by i.slug limit lim offset off) t);
  elsif p ->> 'kind' = 'places' then
    return (select coalesce(jsonb_agg(jsonb_build_object('slug', t.slug, 'lastmod', t.lastmod) order by t.slug), '[]'::jsonb)
      from (select slug, max(lastmod) lastmod from app.seo_gated_pairs() group by slug order by slug limit lim offset off) t);
  elsif p ->> 'kind' = 'pairs' then
    return (select coalesce(jsonb_agg(jsonb_build_object('item', t.item, 'place', t.slug, 'lastmod', t.lastmod) order by t.slug, t.item), '[]'::jsonb)
      from (select i.slug item, g.slug, g.lastmod from app.seo_gated_pairs() g join app.seo_item i on i.category_id = g.category_id and app.seo_fact_count(i) >= mf and (not core or i.popular)
        order by g.slug, i.slug limit lim offset off) t);
  elsif p ->> 'kind' = 'grid' then
    -- item x occasion, audience or season x place, only for gated (place, category) pairs and only in full scope
    if core then return '[]'::jsonb; end if;
    return (select coalesce(jsonb_agg(jsonb_build_object('item', t.item, 'term', t.term, 'place', t.slug, 'lastmod', t.lastmod) order by t.slug, t.item, t.term), '[]'::jsonb)
      from (select i.slug item, m.slug term, g.slug, g.lastmod from app.seo_gated_pairs() g join app.seo_item i on i.category_id = g.category_id and i.popular and app.seo_fact_count(i) >= mf
        join app.seo_term m on m.kind <> 'duration' and (m.categories is null or g.category_id = any (m.categories)) and (m.kind <> 'season' or (i.facts -> 'season') ? m.slug)
        order by g.slug, i.slug, m.slug limit lim offset off) t);
  elsif p ->> 'kind' = 'count' then
    return jsonb_build_object('scope', app.setting('seo_scope') #>> '{}', 'items', (select count(*) from app.seo_item i where app.seo_fact_count(i) >= mf and (not core or i.popular)),
      'places', (select count(distinct slug) from app.seo_gated_pairs()),
      'pairs', (select count(*) from app.seo_gated_pairs() g join app.seo_item i on i.category_id = g.category_id and app.seo_fact_count(i) >= mf and (not core or i.popular)),
      'grid', case when core then 0 else (select count(*) from app.seo_gated_pairs() g join app.seo_item i on i.category_id = g.category_id and i.popular and app.seo_fact_count(i) >= mf
        join app.seo_term m on m.kind <> 'duration' and (m.categories is null or g.category_id = any (m.categories)) and (m.kind <> 'season' or (i.facts -> 'season') ? m.slug)) end,
      -- how many pages the grammar can answer today (open or coming soon): item x term pairs that fit, times every place
      'addressable', (select (select count(*) from app.seo_item) * (select count(*) from app.seo_geo_places())
        + (select count(*) from app.seo_item i join app.seo_term m on m.kind <> 'duration' and (m.categories is null or i.category_id = any (m.categories)) and (m.kind <> 'season' or (i.facts -> 'season') ? m.slug)) * (select count(*) from app.seo_geo_places())));
  end if;
  return '[]'::jsonb;
end $$;

revoke all on function app.geo_km(numeric, numeric, numeric, numeric), app.seo_fact_count(app.seo_item), app.geo_open(text), app.seo_live(numeric, numeric, text, integer), app.seo_gated_pairs(), app.seo_geo_places(),
  app.api_seo_item(jsonb), app.api_seo_catalogue(jsonb), app.api_seo_geo(jsonb), app.api_seo_terms(jsonb), app.api_seo_sitemap(jsonb) from public, anon, authenticated;
grant execute on function app.geo_km(numeric, numeric, numeric, numeric), app.seo_fact_count(app.seo_item), app.geo_open(text), app.seo_live(numeric, numeric, text, integer), app.seo_gated_pairs(), app.seo_geo_places(),
  app.api_seo_item(jsonb), app.api_seo_catalogue(jsonb), app.api_seo_geo(jsonb), app.api_seo_terms(jsonb), app.api_seo_sitemap(jsonb) to service_role;
insert into app.api_allow (name) values ('seo_item'), ('seo_catalogue'), ('seo_geo'), ('seo_terms'), ('seo_sitemap');

update app.schema_marker set version = 91, applied_at = now();
