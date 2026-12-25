-- 0161 REQ-126, REQ-012: filters on the marketplace feed. What a name says for certain (drills, cordless, 20 x 40, sleeps 6) is
-- kept beside each item as facts, "key:value"; a filter is a key and the values asked for. Reads only; nothing is guessed:
-- a thing that does not say it is not in the filter. Also: real photos stand higher, and kinds take turns at the top.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- The facts in a name. English and French, whole words. `tag` is the kind the import gave the item (app.source_tag). A thing may
-- be of two kinds ("table and chair set"); the first one is its main kind.
create function app.title_facts(p_cat text, p_tag text, p_title text) returns text[] language sql immutable parallel safe as $$
  select coalesce(array_agg(v order by n), '{}') from (
    select n, 'kind:' || k as v from (values
      (1, 'tools', 'Drills', null, 'drills?|perceuses?|impact drivers?'), (2, 'tools', 'Breakers and hammers', null, '(jack|rotary|demolition) ?hammers?|hammer drills?|breakers?|chipping|marteaux?'), (3, 'tools', 'Saws', null, 'saws?|scies?|chain ?saws?'),
      (4, 'tools', 'Ladders', null, '(step ?)?ladders?|[eé]chelles?|escabeaux?'), (5, 'tools', 'Sanders and grinders', null, 'sanders?|grinders?|polishers?|sableuses?|meuleuses?'), (6, 'tools', 'Nailers and staplers', null, 'nailers?|(nail|staple) guns?|staplers?|cloueuses?|agrafeuses?'),
      (7, 'tools', 'Levels and lasers', null, 'levels?|lasers?|transits?|niveaux?'), (8, 'tools', 'Concrete and tile tools', null, 'concrete|cement|tile|mortar|b[eé]ton|trowels?|screeds?|vibrators?'), (9, 'tools', 'Compressors', null, 'compressors?|compresseurs?'), (10, 'tools', 'Pumps', null, 'pumps?|pompes?'), (11, 'tools', 'Painting', null, 'paint\w*|sprayers?'), (12, 'tools', 'Pressure washers', null, '(pressure|power) washers?|laveuses? [àa] pression'),
      (21, 'cameras-electronics', 'Lenses', null, 'lens(es)?|objectifs?|[0-9]+ ?mm'), (20, 'cameras-electronics', 'Cameras', null, 'cameras?|camcorders?|dslrs?|mirrorless|canon eos|sony (a7|a9|fx)\w*'), (22, 'cameras-electronics', 'Speakers and sound', null, '(sub-?)?woofers?|speakers?|haut-?parleurs?|(pa|sound) systems?|amplifiers?'), (23, 'cameras-electronics', 'Microphones', null, 'microphones?|mics?|micros?'),
      (24, 'cameras-electronics', 'Projectors and screens', null, 'projectors?|projecteurs?|screens?|[eé]crans?'), (25, 'cameras-electronics', 'TVs and monitors', null, 'tvs?|televisions?|monitors?'), (26, 'cameras-electronics', 'Lighting', null, 'lights?|lighting|up ?lights?|strobes?|softbox\w*|leds?|[eé]clairages?'), (27, 'cameras-electronics', 'DJ and mixers', null, 'dj|cdjs?|mixers?|turntables?|consoles?'),
      (28, 'cameras-electronics', 'Tripods and stands', null, 'tripods?|monopods?|gimbals?|c-?stands?|tr[eé]pieds?|stands?'), (29, 'cameras-electronics', 'Drones', null, 'drones?'), (30, 'cameras-electronics', 'Computers and radios', 'computer', 'laptops?|tablets?|ipads?|printers?|(two[- ]way )?radios?|walkie[- ]?talkies?'),
      (40, 'party-events', 'Tents and canopies', null, 'tents?|tentes?|chapiteaux?|marquees?|canop(y|ies)|gazebos?|pagodas?'), (41, 'party-events', 'Table linens', 'linen', 'linens?|table ?cloths?|nappes?|napkins?|(table )?runners?|overlays?'), (42, 'party-events', 'Chairs and benches', null, 'chairs?|chaises?|chiavari|bench(es)?|bancs?|(bar ?)?stools?|tabourets?'), (43, 'party-events', 'Tables', null, 'tables?'),
      (44, 'party-events', 'Bouncy castles', 'bouncy', 'bounc\w+|inflatables?|gonflables?'), (45, 'party-events', 'Photo booths', 'photo_booth', 'photo ?booths?'), (46, 'party-events', 'Dance floors and stages', null, 'dance ?floors?|planchers? de danse|stag(e|es|ing)|sc[eè]nes?|risers?'), (47, 'party-events', 'Plates, glasses and cutlery', null, 'plates?|assiettes?|bowls?|glass(es|ware)?|verres?|forks?|spoons?|knives|cutlery|flatware|dinnerware'),
      (48, 'party-events', 'Arches and decor', null, 'arch(es|way)?|arches|backdrops?|back drops?|pipe and drape|drap(e|es|ing)|centre ?pieces?|centerpieces?|vases?|candelabras?|columns?|signs?|decor|d[eé]cor'), (49, 'party-events', 'Lights', null, 'lights?|lighting|chandeliers?|lanterns?'), (50, 'party-events', 'Food and drink machines', null, 'popcorn|cotton candy|sno(w)?[- ]?cones?|fountains?|slush\w*|margarita'),
      (60, 'outdoor-camping', 'Tents', 'tent', 'tents?|tentes?'), (61, 'outdoor-camping', 'Sleeping bags and pads', null, 'sleeping (bags?|pads?|mats?)|sacs? de couchage|air mattress(es)?'), (62, 'outdoor-camping', 'Backpacks', null, 'backpacks?|sacs? [àa] dos'), (63, 'outdoor-camping', 'Stoves and cooking', null, 'stoves?|cook ?(sets?|ware)|r[eé]chauds?|bbqs?|grills?'), (64, 'outdoor-camping', 'Coolers', null, 'coolers?|glaci[eè]res?'), (65, 'outdoor-camping', 'Roof boxes and racks', null, 'roof (box(es)?|racks?|bags?)|coffres? de toit'), (66, 'outdoor-camping', 'Chairs and tables', null, 'chairs?|tables?'),
      (70, 'sports', 'E-bikes', 'ebike', 'e-?bikes?|electric bi(ke|cycle)s?'), (71, 'sports', 'Bikes', 'bicycle', 'bikes?|bicycles?|v[eé]los?|tandems?'), (72, 'sports', 'Scooters', 'scooter', 'scooters?|trottinettes?'), (73, 'sports', 'Skates and hockey', null, 'skates?|patins?|hockey\w*'), (74, 'sports', 'Golf', null, 'golf'), (75, 'sports', 'Racket sports', null, 'tennis|rac(k|qu)ets?|badminton|pickle ?ball\w*'), (76, 'sports', 'Boards and water sports', null, '(surf|wake|paddle|boogie|skim)[ -]?boards?|water ?skis?|wetsuits?|snorkel\w*|scuba'), (77, 'sports', 'Helmets', null, 'helmets?|casques?'), (78, 'sports', 'Fishing', null, 'fishing|p[eê]che'),
      (80, 'music-gear', 'Guitars and basses', null, 'guitars?|guitares?|bass(es)?|ukuleles?|banjos?'), (81, 'music-gear', 'Pianos and keyboards', null, 'pianos?|keyboards?|claviers?|synth\w*|organs?'), (82, 'music-gear', 'Drums and percussion', null, 'drums?|batteries?|snares?|cymbals?|congas?|djembes?|percussions?|timpani'), (83, 'music-gear', 'Wind and brass', null, 'trumpets?|trombones?|sax\w*|clarinets?|flutes?|oboes?|bassoons?|(french )?horns?|tubas?|euphoniums?'), (84, 'music-gear', 'Violins and strings', null, 'violins?|violas?|violons?|cellos?|double bass(es)?|harps?'), (85, 'music-gear', 'Amps and effects', null, 'amps?|amplifiers?|amplis?|pedals?'),
      (90, 'home-garden', 'Pressure washers', null, '(pressure|power) washers?|laveuses? [àa] pression'), (91, 'home-garden', 'Carpet and floor cleaners', null, 'carpets?|floor|scrubbers?|polishers?|buffers?|upholstery|steam\w*'), (92, 'home-garden', 'Vacuums', null, '(shop ?)?vac(uum)?s?|aspirateurs?'), (93, 'home-garden', 'Mowers', null, '(lawn ?)?mowers?|tondeuses?'), (94, 'home-garden', 'Aerators and tillers', null, 'aerators?|dethatchers?|(roto-?)?tillers?|cultivators?|sod cutters?|seeders?|overseeders?'), (95, 'home-garden', 'Trimmers and blowers', null, 'trimmers?|blowers?|souffleuses?|brush ?cutters?|edgers?'), (96, 'home-garden', 'Chippers and log splitters', null, 'chippers?|(log )?splitters?|shredders?|stump grinders?|d[eé]chiqueteuses?'), (97, 'home-garden', 'Augers and digging', null, 'augers?|post ?hole\w*|tari[eè]res?'),
      (100, 'baby-kids', 'Strollers', null, 'strollers?|poussettes?|wagons?'), (101, 'baby-kids', 'Cribs and beds', null, 'cribs?|bassinets?|beds?|play ?pens?|pack (n|and|''n'') play'), (102, 'baby-kids', 'Car seats', null, '(car|booster) seats?|si[eè]ges? d''auto'), (103, 'baby-kids', 'High chairs', null, 'high ?chairs?|chaises? hautes?'), (104, 'baby-kids', 'Toys and play', null, 'toys?|jouets?|ball pits?|soft play|slides?|swings?'),
      (110, 'equipment-hire', 'Excavators and backhoes', null, 'excavators?|excavatrices?|back ?hoes?|diggers?|pelles?'), (111, 'equipment-hire', 'Loaders and skid steers', null, 'loaders?|chargeuses?|skid ?steers?|bobcats?|dozers?|dump(ers?| trucks?)?'), (112, 'equipment-hire', 'Lifts and platforms', null, 'scissor|boom|(man|material|drywall)?[ -]?lifts?|plate-?formes?|nacelles?|hoists?|cranes?'), (113, 'equipment-hire', 'Forklifts', null, 'fork ?lifts?|tele ?handlers?|chariots? [eé]l[eé]vateurs?'), (114, 'equipment-hire', 'Compactors and rollers', null, 'compactors?|compacteurs?|tampers?|rammers?|rollers?|rouleaux?|plaques? vibrantes?|jumping jacks?'),
      (115, 'equipment-hire', 'Generators and power', 'power', 'generators?|g[eé]n[eé]ratrices?'), (116, 'equipment-hire', 'Heating and cooling', 'climate', 'heaters?|chaufferettes?|dehumidifiers?|fans?|air conditioners?'), (117, 'equipment-hire', 'Scaffolding', 'scaffold', 'scaffold\w*|[eé]chafaud\w*'), (118, 'equipment-hire', 'Portable toilets', 'toilet', null), (119, 'equipment-hire', 'Bins', 'bin', null), (120, 'equipment-hire', 'Storage containers', 'container', null), (121, 'equipment-hire', 'Moving gear', 'moving', 'doll(y|ies)|pallet jacks?|hand trucks?'),
      (122, 'equipment-hire', 'Pumps', null, 'pumps?|pompes?'), (123, 'equipment-hire', 'Compressors', null, 'compressors?|compresseurs?'), (124, 'equipment-hire', 'Trenchers and augers', null, 'trenchers?|trancheuses?|augers?|tari[eè]res?'), (125, 'equipment-hire', 'Concrete equipment', null, 'concrete|cement|b[eé]ton|trowels?|mixers?|b[eé]tonni[eè]res?'), (126, 'equipment-hire', 'Safety and traffic', null, 'barricades?|barri[eè]res?|cones?|harness(es)?|fenc(e|es|ing)|cl[oô]tures?|traffic'),
      (130, 'games-toys', 'Arcade and pinball', null, 'arcade\w*|pinball'), (131, 'games-toys', 'Pool, foosball and table games', null, '(pool|billiard|foosball|snooker|air hockey|ping ?pong|poker) ?(tables?)?|table tennis|babyfoot'), (132, 'games-toys', 'Giant and lawn games', null, 'giant|jumbo|lawn|yard|corn ?hole|jenga|connect (4|four)|g[eé]ants?|bean bag'), (133, 'games-toys', 'Casino', null, 'casino|blackjack|roulette|craps|poker'), (134, 'games-toys', 'Consoles and VR', null, 'consoles?|playstation|xbox|nintendo|vr|virtual reality'), (135, 'games-toys', 'Mini golf', null, 'mini[- ]?(golf|putt)'),
      (140, 'vehicles-trailers', 'Cars', 'car', 'cars?|sedans?|suvs?'), (141, 'vehicles-trailers', 'Campers and RVs', null, 'campers?|rvs?|motor ?homes?|travel trailers?|roulottes?'), (142, 'vehicles-trailers', 'Trailers', 'trailer', 'trailers?|remorques?|haulers?'), (143, 'vehicles-trailers', 'E-bikes and scooters', null, 'e-?bikes?|scooters?|mopeds?'), (144, 'vehicles-trailers', 'Trucks and vans', null, 'trucks?|vans?|pick-?ups?|camions?'),
      (150, 'stays', 'Cottages', null, 'cottages?|chalets?'), (151, 'stays', 'Cabins', null, 'cabins?|log homes?'), (152, 'stays', 'Condos and apartments', null, 'condos?|condominiums?|apartments?|appartements?|lofts?|studios?|flats?'), (153, 'stays', 'Houses', null, 'houses?|homes?|town ?houses?|bungalows?|villas?|maisons?'), (154, 'stays', 'Rooms and suites', null, 'rooms?|suites?|chambres?'), (155, 'stays', 'Inns and bed and breakfasts', null, 'inns?|b ?& ?b|bed (and|&) breakfast|lodges?|resorts?|hotels?|motels?|auberges?|g[iî]tes?'), (156, 'stays', 'Domes, yurts and tiny homes', null, 'domes?|yurts?|yourtes?|tree ?houses?|tiny (homes?|houses?)|tipis?|teepees?|glamping'), (157, 'stays', 'Campsites', null, 'camp ?sites?|camp ?grounds?|camping'),
      (160, 'chauffeur', 'Airport rides', null, 'airport|a[eé]roport|pearson|yyz'), (161, 'chauffeur', 'Weddings and events', null, 'weddings?|mariages?|prom|events?'), (162, 'chauffeur', 'Limousines', null, 'limos?|limousines?|stretch'), (163, 'chauffeur', 'SUVs', null, 'suvs?|escalades?|suburbans?'), (164, 'chauffeur', 'Vans and buses', null, 'vans?|sprinters?|bus(es)?|coach(es)?|shuttles?|navettes?'), (165, 'chauffeur', 'Sedans', null, 'sedans?|berlines?'),
      (170, 'boats-watercraft', 'Jet skis', 'jet_ski', 'jet ?skis?|sea-?doos?|waverunners?|personal watercraft|motomarines?'), (171, 'boats-watercraft', 'Pontoon boats', null, 'pontoons?'), (172, 'boats-watercraft', 'Kayaks', 'kayak', 'kayaks?'), (173, 'boats-watercraft', 'Canoes', 'canoe', 'canoes?|canots?'), (174, 'boats-watercraft', 'Paddle boards', 'paddleboard', 'paddle ?boards?|sups?|planches? [àa] pagaie'), (175, 'boats-watercraft', 'Paddle boards', 'sup', null), (176, 'boats-watercraft', 'Fishing boats', null, 'fishing|p[eê]che|bass boats?'), (177, 'boats-watercraft', 'Sailboats', null, 'sail ?boats?|sailing|voiliers?|catamarans?'), (178, 'boats-watercraft', 'Yachts and cruisers', null, 'yachts?|cruisers?'), (179, 'boats-watercraft', 'Speed and ski boats', null, '(speed|ski|wake|surf|power|motor|bow ?rider)[ -]?boats?|bowriders?'), (180, 'boats-watercraft', 'Houseboats', null, 'house ?boats?'), (181, 'boats-watercraft', 'Party and tour boats', null, 'party boats?|cruises?|tours?|charters?'),
      (190, 'adventure-sports', 'Skis', 'ski', 'skis?|ski (boots?|packages?|poles?)'), (191, 'adventure-sports', 'Snowboards', 'snowboard', 'snow ?boards?|planches? [àa] neige'), (192, 'adventure-sports', 'Snowshoes', 'snowshoe', 'snow ?shoes?|raquettes?'), (193, 'adventure-sports', 'Climbing', null, 'climbing|harness(es)?|crampons?|ice axes?|escalade'), (194, 'adventure-sports', 'Wetsuits and diving', null, 'wetsuits?|dry ?suits?|scuba|diving|snorkel\w*'), (195, 'adventure-sports', 'Toboggans and tubes', null, 'toboggans?|sleds?|tubes?|luges?'),
      (200, 'furniture-decor', 'Sofas and lounges', null, 'sofas?|couch(es)?|love ?seats?|sectionals?|canap[eé]s?|lounge\w*|ottomans?|arm ?chairs?|fauteuils?'), (201, 'furniture-decor', 'Tables', null, 'tables?'), (202, 'furniture-decor', 'Chairs and stools', null, 'chairs?|chaises?|stools?'), (203, 'furniture-decor', 'Beds and mattresses', null, 'beds?|mattress(es)?|matelas|cots?|lits?'), (204, 'furniture-decor', 'Desks and storage', null, 'desks?|cabinets?|shel(f|ves|ving)|book ?cases?|dressers?|bureaux?'), (205, 'furniture-decor', 'Rugs, lamps and plants', null, 'rugs?|tapis|lamps?|lampes?|plants?|mirrors?|miroirs?'), (206, 'furniture-decor', 'Decor', null, 'arch(es)?|signs?|neon|vases?|decor|d[eé]cor|art ?work|paintings?'),
      (210, 'fashion-costumes', 'Tuxedos and suits', null, 'tux(edos?)?|suits?|blazers?|smokings?|habits?|sherwanis?'), (211, 'fashion-costumes', 'Dresses and gowns', null, 'dress(es)?|gowns?|robes?|lehengas?|saris?|sarees?'), (212, 'fashion-costumes', 'Costumes and mascots', 'costume', 'costumes?|mascots?|mascottes?|d[eé]guisements?'), (213, 'fashion-costumes', 'Shoes and accessories', null, 'shoes?|ties?|cuff ?links?|veils?|wigs?|perruques?|hats?|shirts?|vests?|capes?'),
      (220, 'fitness-wellness', 'Wheelchairs', null, '(wheel|transport) ?chairs?|fauteuils? roulants?'), (221, 'fitness-wellness', 'Walkers and scooters', null, 'walkers?|rollators?|(knee|mobility|power) scooters?|crutches|marchettes?'), (222, 'fitness-wellness', 'Hospital beds and lifts', null, 'hospital beds?|lits? d''h[oô]pital|(patient |bath |hoyer )?lifts?|commodes?|rails?'), (223, 'fitness-wellness', 'Cardio machines', null, 'treadmills?|ellipticals?|(exercise|spin) bikes?|row(ing machines?|ers?)|tapis roulants?'), (224, 'fitness-wellness', 'Weights and gyms', null, 'weights?|dumb ?bells?|kettle ?bells?|squat|home gyms?|bench(es)?'), (225, 'fitness-wellness', 'Massage and sauna', null, 'massage\w*|saunas?'),
      (230, 'kitchen-appliances', 'Warmers and chafing dishes', null, 'chaf(ing|ers?)\w*( dish(es)?)?|warm(ers?|ing)|heat lamps?'), (231, 'kitchen-appliances', 'Barbecues and grills', null, 'bbqs?|barbe(c|q)ues?|grills?|griddles?|rotisser\w*|smokers?'), (232, 'kitchen-appliances', 'Coffee and tea', null, 'coffee|caf[eé]|espresso|percolators?|urns?|tea'), (233, 'kitchen-appliances', 'Popcorn, candy and ice machines', null, 'popcorn|ma[iï]s souffl[eé]|cotton candy|barbe [àa] papa|sno(w)?[- ]?cones?|slush\w*|ice cream|fountains?|hot ?dogs?'), (234, 'kitchen-appliances', 'Fridges and freezers', null, 'fridges?|refrigerat\w+|freezers?|r[eé]frig[eé]rateurs?|cong[eé]lateurs?|coolers?'), (235, 'kitchen-appliances', 'Ovens, stoves and fryers', null, 'ovens?|stoves?|ranges?|fryers?|friteuses?|fours?|microwaves?|burners?|hot ?plates?'), (236, 'kitchen-appliances', 'Drink dispensers', null, '(beverage|drink|juice|water) \w+|dispensers?|kegs?|jockey box(es)?|bars?'), (237, 'kitchen-appliances', 'Mixers and blenders', null, 'mixers?|blenders?|processors?|malaxeurs?'), (238, 'kitchen-appliances', 'Laundry', null, 'washers?|dryers?|laveuses?|s[eé]cheuses?')
    ) r(n, cat, k, tag, re) where r.cat = p_cat and (r.tag = p_tag or p_title ~* ('\m(' || r.re || ')\M'))
    union all select 300, 'power:Battery' where p_cat in ('tools', 'equipment-hire', 'home-garden') and p_title ~* '\m(cordless|battery|sans fil|(12|18|20|36|40|54|60) ?v(olts?)?)\M'
    union all select 301, 'power:Gas' where p_cat in ('tools', 'equipment-hire', 'home-garden') and p_title ~* '\m(gas|gasoline|gas powered|essence|[0-9]+ ?cc)\M'
    union all select 302, 'power:Electric' where p_cat in ('tools', 'equipment-hire', 'home-garden') and p_title ~* '\m(electric|corded|[eé]lectriques?|(110|115|120|220|230|240) ?v(olts?)?)\M'
    union all select 303, 'power:Diesel' where p_cat in ('tools', 'equipment-hire', 'home-garden') and p_title ~* '\mdiesel\M'
    union all select 304, 'power:Propane' where p_cat in ('tools', 'equipment-hire', 'home-garden') and p_title ~* '\mpropane\M'
    union all select 310, 'tent:' || m[1] || ' x ' || m[3] || ' ft' from regexp_match(p_title, '\m([1-9][0-9]?)( ?(?:ft\.?|foot|feet|''|pi))? ?x ?([1-9][0-9]{0,2})(?![0-9.])') m where p_cat = 'party-events' and p_title ~* '\m(tents?|tentes?|chapiteaux?|marquees?|canop(y|ies))\M' and m is not null and m[1]::integer >= 8 and m[3]::integer >= 8
    union all select 320, 'people:' || m[1] from regexp_match(p_title, '\m([1-9][0-9]?)[ -]?(?:person|people|man|personnes?|places?)\M', 'i') m where p_cat = 'outdoor-camping' and m is not null
    union all select 330, 'bedrooms:' || m[1] from regexp_match(p_title, '\m([1-9])[ -]?(?:bed ?rooms?|bdrms?|br|chambres?)\M', 'i') m where p_cat = 'stays' and m is not null
    union all select 331, 'guests:' || coalesce(m[1], m[2]) from regexp_match(p_title, '\m(?:sleeps ([1-9][0-9]?)|([1-9][0-9]?) (?:guests?|people|persons?|personnes))\M', 'i') m where p_cat = 'stays' and m is not null
    union all select 332, 'seats:' || m[1] from regexp_match(p_title, '\m([1-9][0-9]?)[ -]?(?:people|persons?|passengers?|pass|guests?|seats?|seaters?|personnes)\M', 'i') m where p_cat in ('boats-watercraft', 'chauffeur') and m is not null
    union all select 333, 'length:' || m[1] from regexp_match(p_title, '\m([1-9][0-9])[ -]?(?:ft|foot|feet|pieds)\M', 'i') m where p_cat = 'boats-watercraft' and m is not null
    union all select 334, 'captain:yes' where p_cat = 'boats-watercraft' and p_title ~* '\m(with (a )?captain|captained|captain included|skippered|crewed|avec capitaine)\M') x $$;
comment on function app.title_facts(text, text, text) is 'What the name of a thing says for certain, as key:value, for the filters of the feed. A change needs a new migration that writes the facts columns again';
revoke all on function app.title_facts(text, text, text) from public, anon, authenticated;
grant execute on function app.title_facts(text, text, text) to service_role;

-- the facts of a car of CarmaCars.ca, from its own list
create function app.car_facts(d jsonb) returns text[] language sql immutable parallel safe as $$
  select array_remove(array['who:shop', 'kind:Cars', case when d ->> 'photo' not like '/%' then 'has:photo' end, 'class:' || case d ->> 'class' when 'suv' then 'SUV' else initcap(d ->> 'class') end, 'make:' || nullif(d ->> 'make', ''),
    'seats:' || (d ->> 'seats'), 'fuel:' || initcap(nullif(d ->> 'fuel', '')), 'body:' || case when d ->> 'body_style' ~* 'sport utility|^suv$' then 'SUV' when length(d ->> 'body_style') between 2 and 24 then d ->> 'body_style' end], null) $$;
create function app.main_kind(f text[]) returns text language sql immutable parallel safe as $$ select substr(x, 6) from unnest(f) with ordinality u(x, n) where x like 'kind:%' order by n limit 1 $$;
revoke all on function app.car_facts(jsonb), app.main_kind(text[]) from public, anon, authenticated;
grant execute on function app.car_facts(jsonb), app.main_kind(text[]) to service_role;

-- Words are matched without their accents: "mais" finds "maïs" and the other way round. The new text column is written in the same
-- pass as the facts.
create function app.no_accents(p text) returns text language sql immutable parallel safe as $$
  select translate(p, 'àâäáãåçéèêëíìîïñóòôöõúùûüýÿÀÂÄÁÃÅÇÉÈÊËÍÌÎÏÑÓÒÔÖÕÚÙÛÜÝ', 'aaaaaaceeeeiiiinooooouuuuyyAAAAAACEEEEIIIINOOOOOUUUUY') $$;
revoke all on function app.no_accents(text) from public, anon, authenticated;
grant execute on function app.no_accents(text) to service_role;

alter table app.source_item drop column words, add column facts text[] not null generated always as (app.title_facts(category_id, tag, title)) stored,
  add column words tsvector generated always as (to_tsvector('english', app.no_accents(title))) stored;
alter table app.feed_item drop column words, add column facts text[] not null generated always as (app.title_facts(case kind when 'stay' then 'stays' when 'chauffeur' then 'chauffeur' else 'boats-watercraft' end, kind, title)) stored,
  add column words tsvector generated always as (to_tsvector('english', app.no_accents(title || ' ' || business || ' ' || coalesce(town, '') || ' ' ||
    case kind when 'stay' then 'stay' when 'boat' then 'boat' when 'jet_ski' then 'jet ski sea doo' else 'chauffeur driver limo' end))) stored;
create index source_item_words on app.source_item using gin (words) where ref is not null and gone_at is null;
create index feed_item_words on app.feed_item using gin (words) where hidden_at is null;
alter table app.listing add column facts text[] not null generated always as (app.title_facts(category_id, null, title)) stored;
comment on column app.source_item.facts is 'What the name says, for the filters of the feed (app.title_facts)';
comment on column app.feed_item.facts is 'What the name says, for the filters of the feed (app.title_facts)';
comment on column app.listing.facts is 'What the title says, for the filters of the feed (app.title_facts); the answers the lister gave come from listing_attribute';
drop index app.source_item_feed;
create index source_item_feed on app.source_item (business_id, loose, (rate_cents is null), seq, id) include (category_id, rate_cents, listing_id, facts) where ref is not null and gone_at is null;

-- The feed learns the filters. `attrs` is {key: "value,value"}: any of the values, or "4+" for at least four; `has` is all of its
-- values (photo, price, delivery, instant); start and end are days: only members' listings say if they are free, so a listing
-- that is not free then is left out, the free ones come first, and the rest is the places that have not told us.
-- `facets` asks for the counts the filters are made of, in place of the cards.
do $do$
declare f constant regprocedure := 'app.api_feed(jsonb)'::regprocedure;
begin
  -- the changes only make sense together, so the text is checked after the last one
  perform set_config('check_function_bodies', 'off', true);
  perform pg_temp.patch_fn(f, $o$v_routed text[]; v_active text[];$o$, $n$v_routed text[]; v_active text[];
  v_facets boolean := coalesce((p ->> 'facets')::boolean, false); v_facts boolean; v_start date := nullif(p ->> 'start', '')::date; v_end date := nullif(p ->> 'end', '')::date; v_sel jsonb := '[]'; v_keep text := ''; v_cols2 text; v_shops boolean; v_sites boolean; v_own boolean := false; v_f record; v_vals text[]; v_cond text;$n$);
  perform pg_temp.patch_fn(f, $o$case when v_max is not null then ' and %1$s <= $7' else '' end;$o$, $n$case when v_max is not null then ' and %1$s <= $7' else '' end;
  if v_start is null or v_end is null or v_end < v_start or v_end - v_start > 91 then v_start := null; v_end := null; end if;
  -- one condition for each filter; the values stay parameters. A filter of one category leaves the count of the others alone.
  for v_f in select key, value from jsonb_each_text(coalesce(v_attrs, '{}')) where key ~ '^[a-z][a-z0-9_]{0,29}$' and value <> '' limit 12 loop
    v_vals := array(select btrim(x) from unnest(string_to_array(v_f.value, ',')) x where btrim(x) <> '');
    if v_f.key = 'has' then
      if 'price' = any (v_vals) then v_keep := v_keep || ' and %1$s >= 0'; v_vals := array_remove(v_vals, 'price'); end if;
      continue when v_vals = '{}'::text[];
      v_cond := '%2$s @> array(select jsonb_array_elements_text($18 -> ' || jsonb_array_length(v_sel) || '))';
    elsif v_f.value ~ '^[0-9]{1,2}\+$' then
      -- at least so many, as the list of what that is: ten times faster than reading each number
      v_vals := array(select y::text from generate_series(rtrim(v_f.value, '+')::integer, 150) y union all select to_char(y, 'FM90.0') from generate_series(rtrim(v_f.value, '+')::numeric, 5, 0.1) y where v_f.key = 'stars');
      v_cond := '%2$s && array(select jsonb_array_elements_text($18 -> ' || jsonb_array_length(v_sel) || '))';
    elsif v_f.value ~ '^[0-9]{1,6}(\.[0-9])?\+$' then
      v_cond := format('exists (select 1 from unnest(%%2$s) y where y ~ ''^%s:[0-9]+(\.[0-9]+)?$'' and split_part(y, '':'', 2)::numeric >= %s)', v_f.key, rtrim(v_f.value, '+'));
    else v_cond := '%2$s && array(select jsonb_array_elements_text($18 -> ' || jsonb_array_length(v_sel) || '))'; end if;
    -- a shop's item says nowhere that it is a shop's: every one of them is
    if v_f.key = 'who' then v_cond := '(''%2$s'' = ''i.facts'' or ' || v_cond || ')'; end if;
    v_sel := v_sel || jsonb_build_array(array(select v_f.key || ':' || x from unnest(v_vals) x));
    v_keep := v_keep || ' and ' || case when v_cats is null or v_f.key in ('has', 'who', 'cond', 'stars') then v_cond else '(%3$s <> all ($15) or ' || v_cond || ')' end;
    v_own := v_own or (v_cats is not null and v_f.key not in ('has', 'who', 'cond', 'stars'));
  end loop;
  v_facts := v_facets or v_keep <> '';
  -- where nothing can match, nothing is read: a shop's item has no photo, no state and no rating of its own
  v_shops := v_facets or not (coalesce(v_attrs ->> 'who', 'shop') !~ '\mshop\M' or coalesce(v_attrs ? 'cond', false) or coalesce(v_attrs ? 'stars', false) or coalesce(v_attrs ->> 'has', '') ~ '\m(photo|delivery|instant)\M');
  v_sites := v_facets or not (coalesce(v_attrs ->> 'who', 'shop') !~ '\mshop\M' or coalesce(v_attrs ? 'cond', false) or coalesce(v_attrs ? 'stars', false) or coalesce(v_attrs ->> 'has', '') ~ '\m(delivery|instant)\M');
  if v_keep <> '' then v_price := v_price || '/*<*/' || v_keep || '/*>*/'; end if;$n$);
  -- members' listings
  perform pg_temp.patch_fn(f, $o$l.rate, false, 0, l.published_at from (
      select l.id, l.account_id,$o$, $n$l.rate, false, 0, l.published_at/*facts:l.facts*//*rank:l.photo, l.category_id*/ from (
      select exists (select 1 from app.listing_photo f where f.listing_id = l.id and f.status = 'ready') as photo, $n$ || $n$$q$ || case when v_facts then $q$l.facts || array_remove(array['cond:' || l.condition, case when l.instant_book then 'has:instant' end, case when l.delivery_km is not null and l.pickup_lat is not null then 'has:delivery' end,
            case when exists (select 1 from app.listing_photo f where f.listing_id = l.id and f.status = 'ready') then 'has:photo' end,
            case when exists (select 1 from app.source_business b where b.account_id = l.account_id and b.claimed_at is not null) then 'who:shop' else 'who:person' end,
            (select 'stars:' || round(avg(w.rating), 1) from app.review w where w.listing_id = l.id and w.status = 'published' having count(*) > 0)], null)
          || array(select ca.key || ':' || la.value from app.listing_attribute la join app.category_attribute ca on ca.id = la.attribute_id where la.listing_id = l.id and ca.category_id = l.category_id and ca.is_filter and ca.active and la.value !~ ',')$q$ else $q$'{}'::text[]$q$ end || $q$ as facts, l.id, l.account_id,$n$);
  perform pg_temp.patch_fn(f, $o$      || case when v_attrs is not null then $q$ and not exists (select 1 from jsonb_each_text($13) f where not exists (select 1 from app.listing_attribute la join app.category_attribute ca on ca.id = la.attribute_id
          where la.listing_id = l.id and ca.key = f.key and ca.category_id = l.category_id and la.value = f.value))$q$ else '' end$o$,
    $n$      || case when v_start is not null then $q$ and (l.available_from is null or l.available_from <= $19) and l.min_days <= $20 - $19 + 1 and not app.is_closed(l, $19) and not app.is_closed(l, $20) and app.units_free(l, $19, $20) >= 1$q$ else '' end$n$);
  perform pg_temp.patch_fn(f, $o$format(v_price, 'l.rate')$o$, $n$format(v_price, 'l.rate', 'l.facts', 'l.category_id')$n$);
  perform pg_temp.patch_fn(f, $o$  if v_attrs is null then
    -- shops$o$, $n$  if v_sites then
    -- shops$n$);
  perform pg_temp.patch_fn(f, $o$if coalesce(v_src, 'shop') = 'shop' then
      v_items$o$, $n$if coalesce(v_src, 'shop') = 'shop' and v_shops then
      v_items$n$);
  perform pg_temp.patch_fn(f, $o$cross join lateral (select i.* from app.source_item i$o$, $n$cross join lateral (select i.id, i.business_id, i.category_id, i.rate_cents, i.loose, i.seq, i.facts from app.source_item i$n$);
  -- shops
  perform pg_temp.patch_fn(f, $o$format(v_price, 'i.rate_cents')$o$, $n$format(v_price, 'i.rate_cents', 'i.facts', 'i.category_id')$n$);
  perform pg_temp.patch_fn(f, $o$i.loose, i.seq, /*at*/ from sh $q$$o$, $n$i.loose, i.seq, /*at*//*facts:$q$ || case when v_cats is null then $q$'{}'::text[]$q$ else 'i.facts' end || $q$*//*rank:false, null::text*/ from sh $q$$n$);
  -- a shop's items are always read through the shop: reading a whole category first is ten times slower
  perform pg_temp.patch_fn(f, $o$i.gone_at is null and i.category_id = any ($8)$o$, $n$i.gone_at is null and (i.category_id || '') = any ($8)$n$);
  perform pg_temp.patch_fn(f, $o$i.business_id = sh.id and i.category_id = any ($15)$o$, $n$i.business_id = sh.id and (i.category_id || '''') = any ($15)$n$);
  -- cars
  perform pg_temp.patch_fn(f, $o$c.rate, false, c.sort, c.first_seen_at from ($o$, $n$c.rate, false, c.sort, c.first_seen_at/*facts:c.facts*//*rank:c.sort < 100000, 'car'*/ from ($n$);
  perform pg_temp.patch_fn(f, $o$round((f.data ->> 'daily_cad')::numeric * 100)::bigint as rate, f.data$o$, $n$round((f.data ->> 'daily_cad')::numeric * 100)::bigint as rate, f.data, app.car_facts(f.data) as facts$n$);
  perform pg_temp.patch_fn(f, $o$format(v_price, 'c.rate')$o$, $n$format(v_price, 'c.rate', 'c.facts', $q$'vehicles-trailers'$q$)$n$);
  -- Boook.ca
  perform pg_temp.patch_fn(f, $o$f.price_cents, false, /*bseq*/, f.updated_at from ($o$, $n$f.price_cents, false, /*bseq*/, f.updated_at/*facts:f.facts*//*rank:f.photo, f.kind*/ from ($n$);
  perform pg_temp.patch_fn(f, $o$        select f.id, f.business_key, f.title_key,$o$, $n$        select f.photos ->> 0 is not null as photo, $n$ || $n$$q$ || case when v_facts then $q$f.facts || array_remove(array['who:shop', case when f.photos ->> 0 is not null then 'has:photo' end], null)$q$ else 'f.facts' end || $q$ as facts, f.id, f.business_key, f.title_key,$n$);
  perform pg_temp.patch_fn(f, $o$format(v_price, 'f.price_cents')$o$, $n$format(v_price, 'f.price_cents', 'f.facts', 'f.cat')$n$);
  -- the counts, with the same parameters everywhere. A filter of one category looks for its distance in that category alone, and
  -- counts the others once at the end
  perform pg_temp.patch_fn(f, $o$      into v_count using v_lat, v_lng, v_place, k, v_q, v_min, v_max, v_active, v_blocked, v_like, v_named, v_routed, v_attrs, 0, v_active, 0, 30000::float8;$o$,
    $n$      into v_count using v_lat, v_lng, v_place, k, v_q, v_min, v_max, case when v_own then v_cats else v_active end, v_blocked, v_like, v_named, v_routed, v_attrs, 0, coalesce(v_cats, v_active), 0, 30000::float8, v_sel, v_start, v_end;$n$);
  perform pg_temp.patch_fn(f, $o$  foreach k in array v_km loop$o$, $n$  <<far>> foreach k in array v_km loop
   loop$n$);
  perform pg_temp.patch_fn(f, $o$    exit when v_total >= 24;$o$, $n$    -- found the distance: once more for the other categories
    if v_own and not v_facets and (v_total >= 24 or k = v_km[cardinality(v_km)]) then v_own := false; continue; end if;
    exit far when v_total >= 24; exit;
   end loop;$n$);
  perform pg_temp.patch_fn(f, $o$coalesce(v_cats, v_active), v_per, r;$o$, $n$coalesce(v_cats, v_active), v_per, r, v_sel, v_start, v_end;$n$);
  perform pg_temp.patch_fn(f, $o$  if v_total <= v_off then return$o$, $n$  if v_facets then
    -- every combination of facts with its number, without the filters themselves: the page counts what each further choice would leave
    execute v_sql || $q$ select coalesce(jsonb_agg(jsonb_build_object('s', src, 'c', cat, 'b', band, 'f', facts, 'n', n)), '[]'::jsonb) from (select src, cat, case when rate is null then null when rate < 2500 then 0 when rate < 5000 then 25 when rate < 10000 then 50 when rate < 25000 then 100 else 250 end as band, facts collate "C" as facts, count(*) as n from ($q$
      || (select string_agg('(' || regexp_replace(regexp_replace(replace(replace(replace(b, '/*bseq*/', '0'), '/*at*/', 'null::timestamptz'), '/*lateral*/', ' join app.source_item i on i.business_id = sh.id where ' || v_items), '/\*<\*/.*?/\*>\*/', '', 'g'), '/\*facts:(.*?)\*/', ', \1', 'g') || ')', ' union all ') from unnest(v_from) b)
      || ') u ' || replace(v_cols, ')', ', facts)') || ' where (cat || '''') = any ($15) group by 1, 2, 3, facts collate "C" order by n desc limit 5000) g'
      into v_rows using v_lat, v_lng, v_place, k, v_q, v_min, v_max, v_active, v_blocked, v_like, v_named, v_routed, v_attrs, 0, coalesce(v_cats, v_active), 0, 30000::float8, v_sel, v_start, v_end;
    return jsonb_build_object('cube', v_rows, 'total', v_total, 'km', k, 'labels', (select coalesce(jsonb_object_agg(key, label), '{}'::jsonb) from app.category_attribute where category_id = any (v_cats) and is_filter and active));
  end if;
  if v_total <= v_off then return$n$);
  perform pg_temp.patch_fn(f, $o$coalesce(v_src, 'shop') = 'shop' and v_attrs is null and not$o$, $n$coalesce(v_src, 'shop') = 'shop' and v_shops and not$n$);
  -- the order: real photos as if 10 km nearer; those of members, cars and Boook.ca take turns by kind, two for every shop item in the
  -- first eight, then one for every two
  perform pg_temp.patch_fn(f, $o$i.id limit least($14, ceil($17 / 4) + 2)) i' else ' join app.source_item i on i.business_id = sh.id where ' || v_items end);$o$, $n$i.id limit least($14, ceil($17 / 4) + 2)) i' else ' join app.source_item i on i.business_id = sh.id where ' || v_items end);
  v_cand := regexp_replace(v_cand, '/\*rank:(.*?)\*/', ', \1', 'g'); v_cols2 := replace(v_cols, ')', ', photo, kind)');$n$);
  perform pg_temp.patch_fn(f, $o$', cand ' || v_cols || ' as ('$o$, $n$', cand ' || v_cols2 || ' as ('$n$);
  perform pg_temp.patch_fn(f, $o$case when t.loose then 40000 else 0 end as score from t),
      n as (select s.*, row_number() over (partition by s.src order by s.score, s.id) as nth, count(*)$o$, $n$case when t.loose then 40000 else 0 end - case when t.photo then 10 else 0 end as score from t),
      w as (select s.*, row_number() over (partition by s.src, s.photo order by s.score, s.id) as nth, row_number() over (partition by s.photo, s.kind order by s.score, s.id) as rot from s),
      n as (select s.*, case when s.photo then row_number() over (partition by s.photo order by floor((s.score + 10) / 25), s.rot, s.src = 'listing' desc, s.score, s.id) end as m, count(*)$n$);
  perform pg_temp.patch_fn(f, $o$as before from s where s.src <> 'shop'$o$, $n$as before from w s where s.src <> 'shop'$n$);
  perform pg_temp.patch_fn(f, $o$row_number() over (order by n.before + case n.src when 'listing'$o$, $n$row_number() over (order by $n$ || $n$$q$ || case when v_start is not null then $q$(n.src = 'listing') desc, $q$ else '' end || $q$n.before + case when n.m <= 8 then 0.5 * (n.m - 1) when n.photo then 3.5 + 2 * (n.m - 8) else 0 end + case when n.photo then 0 else 1 end * case n.src when 'listing'$n$);
  perform pg_temp.patch_fn(f, $o$from cand c where c.cat = any ($15) order by ' || case v_sort$o$, $n$from cand c where c.cat = any ($15) order by ' || case when v_start is not null then $q$(c.src = 'listing') desc, $q$ else '' end || case v_sort$n$);
  -- the main kind of each card, so the page can keep two of a kind apart
  perform pg_temp.patch_fn(f, $o$jsonb_build_object('src', 'listing', 'id', l.id,$o$, $n$jsonb_build_object('src', 'listing', 'kind', app.main_kind(l.facts), 'id', l.id,$n$);
  perform pg_temp.patch_fn(f, $o$jsonb_build_object('src', 'shop', 'id', i.id,$o$, $n$jsonb_build_object('src', 'shop', 'kind', app.main_kind(i.facts), 'id', i.id,$n$);
  perform pg_temp.patch_fn(f, $o$jsonb_build_object('src', 'car', 'id', f.id,$o$, $n$jsonb_build_object('src', 'car', 'kind', 'Cars', 'id', f.id,$n$);
  perform pg_temp.patch_fn(f, $o$jsonb_build_object('src', 'boook', 'id', f.id,$o$, $n$jsonb_build_object('src', 'boook', 'kind', app.main_kind(f.facts), 'id', f.id,$n$);
  -- accents: the question loses them like the words did
  perform pg_temp.patch_fn(f, $o$websearch_to_tsquery('english', v_text)$o$, $n$websearch_to_tsquery('english', app.no_accents(v_text))$n$);
  perform pg_temp.patch_fn(f, $o$to_tsvector('english', l.title) @@ $5$o$, $n$to_tsvector('english', app.no_accents(l.title)) @@ $5$n$);
  perform pg_temp.patch_fn('app.api_stock(jsonb)', $o$websearch_to_tsquery('english', left(p ->> 'q', 80))$o$, $n$websearch_to_tsquery('english', app.no_accents(left(p ->> 'q', 80)))$n$);
  perform pg_temp.patch_fn('app.map_shops(jsonb,numeric,numeric)', $o$websearch_to_tsquery('english', v_text)$o$, $n$websearch_to_tsquery('english', app.no_accents(v_text))$n$);
  perform set_config('check_function_bodies', 'on', true);
  execute pg_get_functiondef(f);
end $do$;

-- The catalogue answers the words people type (docs/seo/keywords.md). An address that is no item, or an item that is hidden,
-- goes once to the item that stands for it, or to a category of the feed. Looked up when read, so a target that is loaded later works.
create table app.seo_alias (
  slug text primary key check (slug ~ '^[a-z0-9][a-z0-9-]{1,119}$'), to_slug text, category_id text references app.category(id),
  check (num_nonnulls(to_slug, category_id) = 1 and to_slug is distinct from slug));
comment on table app.seo_alias is 'Another word for a catalogue item: its address goes to the item (or to a category of the feed)';
alter table app.seo_alias enable row level security;
revoke all on app.seo_alias from public, anon, authenticated;
create index seo_alias_category on app.seo_alias (category_id);
insert into app.seo_alias (slug, to_slug, category_id) values
  ('ladder', 'extension-ladder', null), ('drill', 'cordless-drill', null), ('power-drill', 'cordless-drill', null), ('speaker', 'pa-system', null), ('speakers', 'pa-system', null),
  ('excavator', 'mini-excavator', null), ('digger', 'mini-excavator', null), ('camera', 'dslr-camera', null), ('trailer', 'utility-trailer', null), ('moving-dolly', 'platform-dolly', null), ('dolly', 'platform-dolly', null),
  ('jet-ski', 'personal-watercraft', null), ('jet-skis', 'personal-watercraft', null), ('motorboat', 'motor-boat', null), ('boat', 'motor-boat', null),
  ('cottage', null, 'stays'), ('cabin', null, 'stays'), ('chauffeur', null, 'chauffeur'), ('limo', null, 'chauffeur');

-- Boats stand with the boats, and the thing everybody calls a jet ski says so. (data/seo/shopify-map.tsv says the same for the next import.)
update app.seo_item set category_id = 'boats-watercraft' where slug in ('personal-watercraft', 'motor-boat', 'sailboat', 'yacht') and category_id = 'vehicles-trailers';
update app.seo_item set name = 'Jet ski', facts = facts || '{"also_called": ["Personal watercraft"]}' where slug = 'personal-watercraft';

-- The second page of one thing ("adirondack-chair-q357530" beside "adirondack-chair"): the row stays, hidden, and its address goes to the plain one.
insert into app.seo_alias (slug, to_slug) select x.slug, t.slug from app.seo_item x join app.seo_item t on t.slug = regexp_replace(x.slug, '-q[0-9]+$', '')
  where x.slug ~ '-q[0-9]+$' and lower(x.name) = lower(t.name) and x.kind <> 'book' and t.kind <> 'book' and x.hidden_reason is null and t.hidden_reason is null;
update app.seo_item i set staff_choice = 'hide' where exists (select 1 from app.seo_alias a where a.slug = i.slug and a.to_slug is not null) and i.slug ~ '-q[0-9]+$';

-- (`hidden` and the category stand in the answer for the site version that does not know `moved` yet)
select pg_temp.patch_fn('app.api_seo_item(jsonb)', $o$if not found then return null; end if;
  if i.hidden_reason is not null$o$, $n$if i.slug is null or i.hidden_reason is not null then
    if exists (select 1 from app.seo_alias a left join app.seo_item x on x.slug = a.to_slug where a.slug = p ->> 'slug' and (a.category_id is not null or (x.slug is not null and x.hidden_reason is null))) then
      return (select jsonb_build_object('moved', a.to_slug, 'hidden', true, 'category_id', coalesce(a.category_id, x.category_id)) from app.seo_alias a left join app.seo_item x on x.slug = a.to_slug where a.slug = p ->> 'slug');
    end if;
  end if;
  if i.slug is null then return null; end if;
  if i.hidden_reason is not null$n$);

-- A town page has something to show when Boook.ca has stays, boats, jet skis or drivers there: they count with the listings.
-- Only the pages of the town: the listings and the category pages stay those of this site.
select pg_temp.patch_fn('app.api_seo_pages(jsonb)', $o$ok as (select id from app.place where lat is not null)$o$, $n$ok as (select id from app.place where lat is not null),
    here as (select category_id, place_id, updated_at from pub union all
      select case kind when 'stay' then 'stays' when 'chauffeur' then 'chauffeur' else 'boats-watercraft' end, place_id, updated_at from app.feed_item where hidden_at is null and place_id is not null)$n$);
select pg_temp.patch_fn('app.api_seo_pages(jsonb)', $o$max(updated_at) lm from pub where place_id in (select id from ok) group by 1) c)$o$, $n$max(updated_at) lm from here where place_id in (select id from ok) group by 1) c)$n$);
select pg_temp.patch_fn('app.api_seo_pages(jsonb)', $o$max(updated_at) lm from pub where place_id in (select id from ok) group by 1, 2) c)$o$, $n$max(updated_at) lm from here where place_id in (select id from ok) group by 1, 2) c)$n$);

-- Rent or buy, and what one could earn: listed for the popular items, whose pages pass the same gate as the item's own.
select pg_temp.patch_fn('app.api_seo_sitemap(jsonb)', $o$  elsif p ->> 'kind' = 'places' then$o$, $n$  elsif p ->> 'kind' in ('buy', 'earn') then
    return (select coalesce(jsonb_agg(jsonb_build_object('slug', t.slug, 'lastmod', t.updated_at) order by t.slug), '[]'::jsonb)
      from (select i.slug, i.updated_at from app.seo_item i join app.seo_category_model m on m.category_id = i.category_id
        where i.popular and i.hidden_reason is null and app.seo_fact_count(i) >= mf and (p ->> 'kind' = 'earn' or i.buy_cents is not null) order by i.slug limit lim offset off) t);
  elsif p ->> 'kind' = 'places' then$n$);
select pg_temp.patch_fn('app.api_seo_sitemap(jsonb)', $o$      'places', (select count(distinct slug) from app.seo_gated_pairs()),$o$, $n$      'earn', (select count(*) from app.seo_item i join app.seo_category_model m on m.category_id = i.category_id where i.popular and i.hidden_reason is null and app.seo_fact_count(i) >= mf),
      'buy', (select count(*) from app.seo_item i join app.seo_category_model m on m.category_id = i.category_id where i.popular and i.buy_cents is not null and i.hidden_reason is null and app.seo_fact_count(i) >= mf),
      'places', (select count(distinct slug) from app.seo_gated_pairs()),$n$);
update app.schema_marker set version = 161, applied_at = now();
