-- 0130 Only things people can rent stay in the catalogue (REQ-031; seen on the live site: ".360 bore" and ".44 AMP" beside
-- Pressure washer, "All 91895 items"). The Wikidata load brought ammunition, named ships and planes, museum pieces and ideas.
-- Nothing is deleted. A hidden item leaves the chips, counts, sitemap and comparison pools, and its pages answer one permanent
-- redirect to its category. The rules are one function (app.seo_hide_reason); a trigger applies them to every row written, so the
-- next import is covered too; the rows already there are set by 0131. Staff may switch one item back, never a weapon.
-- Also here: the staff catalogue screen (hide, show, price, popular order, category percent) with the audit log, and the
-- staff list of written pages to refresh with a draft a person approves (platform REQ-110).
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- New columns with no default: the table is not rewritten, the lock is a moment.
alter table app.seo_item add column hidden_reason text, add column staff_choice text, add column popular_sort integer;
alter table app.seo_item add constraint seo_item_hidden_reason check (hidden_reason in ('weapon', 'single', 'named', 'historical', 'not_rentable', 'unsure', 'staff')) not valid;
alter table app.seo_item add constraint seo_item_staff_choice check (staff_choice in ('show', 'hide')) not valid;
comment on column app.seo_item.hidden_reason is 'Why the item is not shown; null is shown. Kept by the trigger seo_item_rentable from app.seo_hide_reason() and staff_choice';
comment on column app.seo_item.staff_choice is 'A person''s decision over the rule: show or hide; null follows the rule. A weapon is never shown';
comment on column app.seo_item.popular_sort is 'Order among the popular items of a category, lowest first; null comes after the numbered ones';

-- The words that name a weapon or ammunition. Tools that only sound like one (nail gun, mortar mixer, ink cartridge) are taken out first.
create function app.seo_is_weapon(p_name text, p_group text) returns boolean
language sql immutable set search_path = app, pg_temp as $$
  select coalesce(p_group, '') ~* '(Hunting & Shooting|Martial Arts Weapons|Hunting & Survival Knives)'
    or p_name ~ '^\.[0-9]' or p_name ~* '\m[0-9]+([.,][0-9]+)?(\s*(x|×)\s*[0-9.]+)\s*mm(r|b| )?' or p_name ~* '\m[0-9.]+\s*(bore|gauge shell|acp|amp|magnum|winchester|remington|parabellum|nato|luger|special)\M'
    or regexp_replace(lower(p_name || ' | ' || case when coalesce(p_group, '') like '% > %' then '' else coalesce(p_group, '') end),
         '(nail|staple|glue|heat|hot[- ]air|caulk(ing)?|grease|massage|spray(ing)?|paint|rivet|radar|tagging|price|temperature|water|squirt|solder(ing)?|weld(ing)?|foam|screw|air ?brush|sand ?blast(ing)?|bubble|blow|impact|texture|wire|label|barcode|tufting|silicone|putty|fog|bait)[- ]guns?|gun surfboard|gardening machetes?|clubs & mace|projectile toy|t-?shirt gun'
         '|pistol[- ]grip|(ink|toner|filter|water|phono(graph)?|gas|game|razor|tape|printer|pump|data|co2)[- ]cartridges?|cartridge (filter|vacuum|heater|razor|fuse)s?|(t-?shirt|confetti|snow|foam|water|streamer|fog)[- ]cannons?'
         '|mortar (mixer|and pestle|& pestle|board|rake|hoe|tub)s?|pestle and mortar|torpedo level|sab(er|re)[- ]saws?|bath bombs?|pike poles?|bullet blender|fencing (weapon testing|practice sword|foil|epee|sabre)s?', ' ', 'g')
      ~ ('\m(ammunition|ammo|cartridges?|calib(er|re)s?|bullets?|projectiles?|firearms?|weapons?|weaponry|guns?|gunpowder|rifles?|carbines?|muskets?|arquebus(es)?|shotguns?|revolvers?|pistols?|handguns?|derringers?|howitzers?|cannons?|artillery|mortars?'
         '|autocannons?|grenades?|bazookas?|missiles?|torpedo(es)?|bombs?|warheads?|land ?mines?|naval mines?|explosives?|detonators?|dynamite|swords?|longswords?|broadswords?|sab(er|re)s?|rapiers?|cutlass(es)?|scimitars?|daggers?|dirks?|bayonets?|katanas?|machetes?|kukris?'
         '|crossbows?|longbows?|war bows?|nunchucks?|nunchaku|shurikens?|knuckledusters?|brass knuckles|switchblades?|tasers?|stun guns?|pepper spray|flamethrowers?|catapults?|trebuchets?|ballistas?|siege engines?|maces?|flails?|halberds?|polearms?|spears?|lances?|glaives?'
         '|war ?hammers?|battle ?ax(es|e)?|tomahawks?|harpoons?|blowguns?|slingshots?|airsoft|paintballs?|silencers?|body armou?r|tear gas|chemical agent|torture device)\M') $$;

-- Why an item is not something people rent, or null when it is. Books and hand-written items pass; the taxonomies pass unless
-- they name a weapon or something that is used up. A Wikidata row passes only when it is a type of thing (never one named object) whose own noun, or its parent's, is on the
-- list of things people rent: when in doubt it stays hidden, and a person can switch it back.
create function app.seo_hide_reason(p_source text, p_kind text, p_name text, p_facts jsonb) returns text
language plpgsql immutable set search_path = app, pg_temp as $$
declare
  g text := coalesce(p_facts ->> 'group', ''); n text; head text; ghead text;
  -- nouns that also count at the end of a longer word (armchair, handsaw, snowblower)
  c_long constant text := 'drill|hammer|wrench|spanner|screwdriver|sander|grinder|polisher|router|planer|lathe|ladder|clamp|chisel|plier|cutter|trimmer|mower|tiller|cultivator|aerator|chipper|shredder|spreader|roller|compactor|sprayer|washer|cleaner|vacuum|blower|shovel|spade|rake|wheelbarrow|mattock|pickaxe|hatchet|crowbar|jackhammer|breaker'
    '|stapler|nailer|riveter|welder|torch|compressor|generator|inverter|heater|cooler|dehumidifier|humidifier|purifier|conditioner|thermometer|hygrometer|barometer|multimeter|theodolite|sextant|caliper|micrometer|protractor|telescope|binocular|microscope|monocular|camera|camcorder|lens|tripod|gimbal|projector|flashlight|lantern|spotlight|floodlight'
    '|loudspeaker|speaker|subwoofer|amplifier|microphone|headphone|earphone|turntable|phonograph|gramophone|jukebox|synthesizer|sampler|sequencer|mixer|controller|receiver|recorder|player|console|television|monitor|laptop|computer|printer|scanner|plotter|typewriter|calculator|drone|quadcopter|multicopter'
    '|guitar|ukulele|banjo|mandolin|lute|zither|sitar|lyre|harp|violin|viola|cello|fiddle|piano|harpsichord|clavichord|organ|keyboard|accordion|concertina|harmonica|flute|piccolo|clarinet|oboe|bassoon|saxophone|recorder|ocarina|whistle|bagpipe|trumpet|trombone|tuba|cornet|bugle|flugelhorn|drum|tabla|djembe|conga|bongo|timpani|cymbal|gong|xylophone|marimba|vibraphone|glockenspiel|metallophone|tambourine|triangle|maraca|castanet|didgeridoo|kalimba|melodica|theremin'
    '|chair|armchair|stool|bench|sofa|couch|loveseat|ottoman|pouf|table|desk|cabinet|wardrobe|dresser|bookcase|shelf|shelves|sideboard|cupboard|mattress|futon|hammock|cradle|crib|bassinet|playpen|highchair|mirror|chandelier|candelabra|candlestick|carpet|curtain|backdrop|partition|podium|lectern|stage|tent|marquee|canopy|gazebo|pergola|awning|parasol|umbrella|tarp|tarpaulin'
    '|backpack|rucksack|suitcase|stove|barbecue|grill|smoker|griddle|oven|microwave|toaster|kettle|blender|juicer|grater|cooker|steamer|fryer|dehydrator|freezer|refrigerator|fridge|dishwasher|percolator|samovar|teapot|coffeemaker|maker|cookware|saucepan|casserole|wok|cauldron|platter|tray|dispenser|fountain|slicer'
    '|bicycle|tricycle|tandem|unicycle|scooter|skateboard|longboard|snowboard|surfboard|paddleboard|wakeboard|bodyboard|kiteboard|sailboard|toboggan|sledge|sled|snowshoe|skate|helmet|wetsuit|drysuit|snorkel|flipper|racket|racquet|paddle|kayak|canoe|dinghy|catamaran|sailboat|rowboat|motorboat|pontoon|raft|yacht|jet ski|trampoline|treadmill|dumbbell|barbell|kettlebell|ergometer|harness|carabiner|crampon|parachute|paraglider|trailer|caravan|camper|campervan|motorhome|minibus|limousine|motorcycle|moped|snowmobile|quad bike|forklift|excavator|backhoe|bulldozer|loader|digger|tractor|scaffold|scaffolding|hoist|winch|chainsaw'
    '|stroller|pram|pushchair|carriage|carrier|walker|wheelchair|crutch|puppet|marionette|dollhouse|rocking horse|kite|yo-yo|puzzle|board game|chess|backgammon|dominoes|billiard|snooker|foosball|costume|gown|tuxedo|kimono|sari|kilt|cloak|cape|crown|tiara|wig|dress|jacket|blazer|necktie|bow tie|top hat|sewing machine|washing machine|tumble dryer|dryer|loom|spinning wheel|easel|sauna|jacuzzi|hot tub|carousel|dartboard|goalpost|scoreboard|megaphone|walkie-talkie|metal detector';
  -- short nouns that must be a word of their own (bed, not scarred)
  c_short constant text := 'saw|axe|ax|jack|hoe|vice|vise|plane|level|adze|awl|file|pump|fan|lamp|light|horn|bell|bass|pipe|bed|cot|rug|mat|sink|bar|pan|pot|urn|bat|net|ski|skis|sail|oar|bike|boat|skiff|punt|car|van|bus|truck|cart|wagon|crane|lift|suit|robe|hat|cap|mask|veil|coat|boots?|shoes?|doll|toy|top|ball|swing|slide|tub|pool|swag|bivouac|racks?|stand|tool ?box|tool ?kit|dolly|hose|reel|rod|tv|radio|clock|globe';
  -- a parent that names a family of rentable things vouches for a type whose own name is unusual (theodolite, oud, spokeshave)
  c_family constant text := '^(hand|power|garden|gardening|cutting|woodworking|measuring|musical|string|stringed|plucked string|bowed string|percussion|wind|woodwind|brass|keyboard|electronic musical|kitchen|cooking|home|household|cleaning|sports|exercise|climbing|diving|camping|optical) (tool|instrument|utensil|appliance|equipment)s?$';
  c_idea constant text := 'systems?|algorithms?|formats?|languages?|protocols?|theor(y|ies)|methods?|techniques?|process(es)?|units?|genres?|styles?|tunings?|games?|video games?|solitaires?|poker|patience|rummy|whist|cards?|gambling|sports?|arts?|dances?|songs?|works?|brands?|compan(y|ies)|organi[sz]ations?|professions?|persons?|buildings?|rooms?|bridges?|roads?|foods?|dish|drinks?|materials?|substances?|components?|parts?|accessor(y|ies)|virus(es)?|genes?|proteins?|databases?|stubs?|variables?|properties|property';
  c_machine constant text := '\m(washing|sewing|ice|fog|smoke|bubble|karaoke|popcorn|espresso|coffee|pinball|arcade|knitting|embroidery|rowing|milling|sanding|polishing|cotton candy|candy ?floss|snow|waffle|pasta|bread|ice cream|exercise|elliptical|drum) machines?$';
begin
  if p_kind = 'book' then return null; end if;
  if p_source <> 'ajar' and app.seo_is_weapon(p_name, g) then return 'weapon'; end if;
  -- things that are used up, worn against the body or alive: nobody hands them back
  if p_source <> 'ajar' and lower(btrim(p_name)) ~ ('^(bleach|toner|herbicides?|supplements?|compost|incense|potpourri|candles?|garlands?|vermiculite|perlite|rockwool|peat moss|coconut coir|test strips?|dried flowers?|scented sachets?|wax tarts?|award certificates?|postage stamps?|orchids?|clay pebbles?|hypo clearing agents?|wetting agents?|nutrient solutions?|bubble blowing solutions?'
    '|condom .*|athletic (cup|supporter)|fishing (groundbait.*|pellet)|live .*|fly tying (adhesive|chenille|dubbing|eyes|feather|flash|foam|fur|thread|tinsel|wire).*|grip spray.*|table shuffleboard powder|horse (shampoo|vitamin|feed|fly & insect).*|fishing bait additives.*|fishing (bead|yarn|boilie)s?|.*(boilie stop|earplug|mouthguard|toothpick|urinal bottle|grip resin|climbing chalk|marking chalk|fishing hook|sinker|soft plastic worm)s?|.*(hockey stick|snowboard base|surfboard|skateboard|snowboard glide|snowboard grip|snowboard base prep) wax)$')
    then return 'not_rentable'; end if;
  if p_source !~* '^wikidata' then return null; end if;
  if p_kind <> 'type' then return 'single'; end if;

  -- a capital that is not a code or a language word is a proper name: a ship, a plane, a make, one famous object
  n := regexp_replace(p_name, '\m(LED|LCD|CRT|TV|HDTV|CD|DVD|DJ|MIDI|GPS|VR|DSLR|SLR|TLR|BMX|MTB|ATV|UTV|RV|USB|PA|PC|CNC|MIG|TIG|UV|AC|DC|HD|SUP|HVAC|VHS|MP3|LP|UHF|VHF|CB|3D|2D|T-shirt|T|V|X|Z|A|I|L|French|Dutch|English|German|Italian|Spanish|Swiss|Swedish|Danish|Norwegian|Finnish|Austrian|Hungarian|Portuguese|Japanese|Chinese|Korean|Indian|African|American|Canadian|Irish|Scottish|Welsh|Turkish|Persian|Russian|Hawaiian|Celtic|Cuban|Brazilian|Mexican|Vietnamese|Thai|Moroccan|Christmas|Halloween|Easter|Santa|Allen|Phillips|Stillson|Pulaski|Halligan|Dremel|Murphy|Adirondack|Windsor|Chesterfield|Panama|Weber|Bundt|Moka|Wellington|Bluetooth|Wi-Fi|Internet)\M', '', 'g');
  if n ~ '[A-Z]' then return 'named'; end if;

  n := lower(p_name || ' | ' || g);
  if n ~ '\m(ancient|medieval|prehistoric|neolithic|pal(a)?eolithic|mesolithic|(bronze|iron|stone) age|roman|viking|byzantine|relics?|museum|arch(a)?eolog\w*|art[ei]facts?|reliquar(y|ies)|sarcophag\w*|coffins?|caskets?|burial|funer\w*|grave|sacrific\w*|liturgical|sacred|ritual|torture|execution|guillotines?|gallows|slave|royal|regalia|coronation|obsolete)\M' then return 'historical'; end if;
  if n ~ ('\m(locomotives?|railways?|railroads?|railcars?|trams?|streetcars?|trolleybus(es)?|aircraft|air(plane|liner|ship)s?|aeroplanes?|biplanes?|helicopters?|spacecraft|satellites?|rockets?|warships?|submarines?|u-?boats?|frigates?|destroyers?|battleships?|corvettes?|gunboats?|patrol boats?|landing craft|ships?|tankers?|ferr(y|ies)|ocean liners?|lifeboats?'
        '|nuclear|reactors?|blast furnaces?|power (station|plant)s?|refiner(y|ies)|elevators?|escalators?|supercomputers?|mainframes?|quantum|observator(y|ies)|radio telescopes?|space telescopes?|gantry cranes?|container cranes?|dredgers?|drilling rigs?|armou?red|militar\w*|combat|war|police|prison'
        '|software|virtual|theoretical|hypothetical|fictional|disposable|implants?|prosthe\w*|catheters?|syringes?|surgical|scalpels?|dialysis|endoscop\w*|condoms?|sex|sexual|contracept\w*|underwear|lingerie|diapers?|cigarettes?|tobacco|drugs?|poisons?|toilets?|urinals?|bidets?|toothbrush(es)?|tampons?|sanitary)\M') then return 'not_rentable'; end if;

  head := regexp_replace(regexp_replace(lower(btrim(p_name)), '\s*\(.*$', ''), '\s+(of|for|with|in|on|from|and|or|to|by|used|without)\s.*$', '');
  ghead := regexp_replace(lower(btrim(g)), '\s*\(.*$', '');
  -- an idea, a rule set, a place or a substance rather than a thing, by its own noun or its parent's
  if ghead ~ '\m(board|table|lawn|dice|tile) games?$' then return null; end if;
  if head ~ ('\m(' || c_idea || ')$') or ghead ~ ('\m(' || c_idea || ')$') then return 'not_rentable'; end if;
  if head ~ ('(' || c_long || ')(s|es)?$') or head ~ ('\m(' || c_short || ')(s|es)?$') or head ~ c_machine
    or ghead ~ ('(' || c_long || ')(s|es)?$') or ghead ~ ('\m(' || c_short || ')(s|es)?$') or ghead ~ c_family then return null; end if;
  return 'unsure';
end $$;

create function app.seo_item_rentable() returns trigger language plpgsql set search_path = app, pg_temp as $$
declare r text := app.seo_hide_reason(new.source, new.kind, new.name, new.facts);
begin
  new.hidden_reason := case when r = 'weapon' then r when new.staff_choice = 'show' then null when new.staff_choice = 'hide' then 'staff' else r end;
  if new.hidden_reason is not null then new.vs_rank := null; end if;
  return new;
end $$;
create trigger seo_item_rentable before insert or update of source, kind, name, facts, staff_choice on app.seo_item for each row execute function app.seo_item_rentable();
-- "last changed" is the day the page's own words or price changed: hiding a row or ranking it is not a change (platform REQ-110)
drop trigger seo_item_touch on app.seo_item;
create trigger seo_item_touch before update of category_id, name, brand, buy_cents, buy_basis, facts on app.seo_item for each row execute function app.touch_updated();

-- Wikidata names a type in lower case; a name on a page starts with a capital.
create function app.seo_label(p_name text) returns text language sql immutable as $$ select upper(left(p_name, 1)) || substr(p_name, 2) $$;

-- ---- the reads: hidden rows are out of every list, count and pool
create or replace function app.seo_refresh_vs_rank() returns void language sql security definer set search_path = app, pg_temp as $$
  update app.seo_item i set vs_rank = r.rn::integer
    from (select s.slug, row_number() over (partition by s.category_id order by s.popular desc, s.rank desc, app.seo_fact_count(s) desc, s.slug) rn from app.seo_item s where s.kind <> 'book' and s.hidden_reason is null) r
    where r.slug = i.slug and i.vs_rank is distinct from r.rn::integer;
  update app.seo_item set vs_rank = null where (kind = 'book' or hidden_reason is not null) and vs_rank is not null $$;

select pg_temp.patch_fn('app.seo_addressable()'::regprocedure, 'pooled from app.seo_item),', 'pooled from app.seo_item where hidden_reason is null),');
select pg_temp.patch_fn('app.seo_addressable()'::regprocedure, 'or (i.facts -> ''season'') ? m.slug)),', 'or (i.facts -> ''season'') ? m.slug) where i.hidden_reason is null),');

-- every sitemap list and count reads items through these four joins
select pg_temp.patch_fn('app.api_seo_sitemap(jsonb)'::regprocedure, 'app.seo_fact_count(i) >= mf', 'i.hidden_reason is null and app.seo_fact_count(i) >= mf');
select pg_temp.patch_fn('app.api_seo_sitemap(jsonb)'::regprocedure, 'app.seo_fact_count(a) >= mf', 'a.hidden_reason is null and app.seo_fact_count(a) >= mf');
select pg_temp.patch_fn('app.api_seo_sitemap(jsonb)'::regprocedure, 'app.seo_fact_count(b) >= mf', 'b.hidden_reason is null and app.seo_fact_count(b) >= mf');

create or replace function app.api_seo_catalogue(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  with s as (select * from app.seo_item where category_id = p ->> 'category' and hidden_reason is null and (p ->> 'letter' is null or upper(left(name, 1)) = upper(p ->> 'letter')))
  select jsonb_build_object('total', (select count(*) from s),
    'letters', (select coalesce(jsonb_agg(jsonb_build_object('letter', l, 'n', n) order by l), '[]'::jsonb) from (select upper(left(name, 1)) l, count(*) n from app.seo_item where category_id = p ->> 'category' and hidden_reason is null group by 1) x where l ~ '^[A-Z]$'),
    'min_facts', app.setting_int('seo_item_min_facts'),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('slug', t.slug, 'name', app.seo_label(t.name), 'kind', t.kind, 'buy_cents', t.buy_cents, 'popular', t.popular, 'fact_count', t.fc) order by t.popular desc, t.popular_sort nulls last, lower(t.name), t.slug), '[]'::jsonb)
      from (select s.*, app.seo_fact_count(s) fc from s order by s.popular desc, s.popular_sort nulls last, lower(s.name), s.slug limit least(coalesce((p ->> 'limit')::integer, 100), 200) offset greatest(coalesce((p ->> 'offset')::integer, 0), 0)) t)) $$;

-- A hidden item answers only its category: the site sends the visitor there for good (REQ-029, removed pages).
select pg_temp.patch_fn('app.api_seo_item(jsonb)'::regprocedure, $o$  if not found then return null; end if;
  if p ->> 'place' is not null then$o$, $n$  if not found then return null; end if;
  if i.hidden_reason is not null then return jsonb_build_object('hidden', true, 'category_id', i.category_id); end if;
  if p ->> 'place' is not null then$n$);
select pg_temp.patch_fn('app.api_seo_item(jsonb)'::regprocedure, $o$'kind', i.kind, 'name', i.name,$o$, $n$'kind', i.kind, 'name', app.seo_label(i.name),$n$);
select pg_temp.patch_fn('app.api_seo_item(jsonb)'::regprocedure, $o$jsonb_build_object('slug', r.slug, 'name', r.name, 'buy_cents', r.buy_cents, 'popular', r.popular, 'fact_count', app.seo_fact_count(r)) order by r.popular desc, r.name)$o$,
  $n$jsonb_build_object('slug', r.slug, 'name', app.seo_label(r.name), 'buy_cents', r.buy_cents, 'popular', r.popular, 'fact_count', app.seo_fact_count(r)) order by r.popular desc, r.popular_sort nulls last, r.name)$n$);
select pg_temp.patch_fn('app.api_seo_item(jsonb)'::regprocedure, $o$and x.kind = i.kind order by x.popular desc, x.name limit 8$o$, $n$and x.kind = i.kind and x.hidden_reason is null order by x.popular desc, x.popular_sort nulls last, x.name limit 8$n$);

-- ---- the staff screen (Admin and Marketing)
create function app.d_item_pages(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare v_q text := btrim(coalesce(p ->> 'q', '')); v_cat text := nullif(p ->> 'category', ''); v_state text := coalesce(nullif(p ->> 'state', ''), 'shown'); v_reason text := nullif(p ->> 'reason', '');
  v_page integer := least(greatest(coalesce((nullif(p ->> 'page', ''))::integer, 1), 1), 2000); v_like text;
begin
  perform app.need_role('admin', 'marketing');
  v_like := '%' || replace(replace(replace(left(v_q, 80), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  return jsonb_build_object(
    'one', (select jsonb_build_object('slug', i.slug, 'name', app.seo_label(i.name), 'category_id', i.category_id, 'kind', i.kind, 'source', i.source, 'source_url', i.source_url, 'buy_cents', i.buy_cents, 'buy_basis', i.buy_basis, 'popular', i.popular, 'popular_sort', i.popular_sort,
        'hidden_reason', i.hidden_reason, 'staff_choice', i.staff_choice, 'group', i.facts ->> 'group', 'fact_count', app.seo_fact_count(i), 'min_facts', app.setting_int('seo_item_min_facts')) from app.seo_item i where i.slug = p ->> 'slug'),
    'total', (select count(*) from app.seo_item i where (v_cat is null or i.category_id = v_cat) and (v_q = '' or i.name ilike v_like) and (v_reason is null or i.hidden_reason = v_reason)
        and case v_state when 'shown' then i.hidden_reason is null when 'hidden' then i.hidden_reason is not null when 'popular' then i.popular and i.hidden_reason is null else true end),
    'page', v_page,
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('slug', t.slug, 'name', app.seo_label(t.name), 'category_id', t.category_id, 'source', t.source, 'buy_cents', t.buy_cents, 'popular', t.popular, 'popular_sort', t.popular_sort, 'hidden_reason', t.hidden_reason)
          order by t.popular desc, t.popular_sort nulls last, lower(t.name), t.slug), '[]'::jsonb)
      from (select * from app.seo_item i where (v_cat is null or i.category_id = v_cat) and (v_q = '' or i.name ilike v_like) and (v_reason is null or i.hidden_reason = v_reason)
          and case v_state when 'shown' then i.hidden_reason is null when 'hidden' then i.hidden_reason is not null when 'popular' then i.popular and i.hidden_reason is null else true end
        order by i.popular desc, i.popular_sort nulls last, lower(i.name), i.slug limit 50 offset (v_page - 1) * 50) t),
    'reasons', (select coalesce(jsonb_object_agg(r, n), '{}'::jsonb) from (select hidden_reason r, count(*) n from app.seo_item where hidden_reason is not null and (v_cat is null or category_id = v_cat) group by 1) x),
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'shown', coalesce(n.shown, 0), 'hidden', coalesce(n.hidden, 0), 'rent_day_pct', m.rent_day_pct, 'min_day_cents', m.min_day_cents, 'basis', m.basis) order by c.sort, c.name), '[]'::jsonb)
      from app.category c left join app.seo_category_model m on m.category_id = c.id
      left join (select category_id, count(*) filter (where hidden_reason is null) shown, count(*) filter (where hidden_reason is not null) hidden from app.seo_item group by 1) n on n.category_id = c.id));
end $$;

create function app.d_item_page_set(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare o app.seo_item; i app.seo_item; v_do text := p ->> 'do'; v_cents bigint; v_sort integer;
begin
  perform app.need_role('admin', 'marketing');
  select * into o from app.seo_item where slug = p ->> 'id' for update;
  if not found then raise exception 'That item was not found.' using errcode = 'P0001'; end if;
  if v_do = 'hide' then update app.seo_item set staff_choice = 'hide' where slug = o.slug returning * into i;
  elsif v_do = 'show' then
    if app.seo_hide_reason(o.source, o.kind, o.name, o.facts) = 'weapon' then raise exception 'Weapons and ammunition are never shown on Ajar.' using errcode = 'P0001'; end if;
    update app.seo_item set staff_choice = 'show' where slug = o.slug returning * into i;
  elsif v_do = 'rule' then update app.seo_item set staff_choice = null where slug = o.slug returning * into i;
  elsif v_do = 'price' then
    if coalesce(btrim(p ->> 'price'), '') = '' then v_cents := null;
    elsif btrim(p ->> 'price') !~ '^[0-9]{1,7}(\.[0-9]{1,2})?$' then raise exception 'Write the price as dollars, for example 350 or 349.99.' using errcode = 'P0001';
    else v_cents := round(btrim(p ->> 'price')::numeric * 100); end if;
    if v_cents not between 100 and 100000000 then raise exception 'The new price is between $1 and $1,000,000.' using errcode = 'P0001'; end if;
    update app.seo_item set buy_cents = v_cents where slug = o.slug returning * into i;
  elsif v_do = 'popular' then
    if coalesce(btrim(p ->> 'sort'), '') !~ '^[0-9]{0,4}$' then raise exception 'The order is a whole number from 1 to 9999, or empty.' using errcode = 'P0001'; end if;
    v_sort := nullif(btrim(coalesce(p ->> 'sort', '')), '')::integer;
    update app.seo_item set popular = coalesce(p ->> 'popular', '') in ('true', 'on', 'yes'), popular_sort = case when coalesce(p ->> 'popular', '') in ('true', 'on', 'yes') then v_sort end where slug = o.slug returning * into i;
  else raise exception 'That action is not available.' using errcode = 'P0001'; end if;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'item_page_set', o.slug, jsonb_build_object('do', v_do,
    'from', jsonb_build_object('hidden_reason', o.hidden_reason, 'staff_choice', o.staff_choice, 'buy_cents', o.buy_cents, 'popular', o.popular, 'popular_sort', o.popular_sort),
    'to', jsonb_build_object('hidden_reason', i.hidden_reason, 'staff_choice', i.staff_choice, 'buy_cents', i.buy_cents, 'popular', i.popular, 'popular_sort', i.popular_sort)));
  -- the comparison pool follows: one category only, so it stays quick
  if i.hidden_reason is distinct from o.hidden_reason or i.popular is distinct from o.popular then
    update app.seo_item x set vs_rank = r.rn::integer from (select s.slug, row_number() over (order by s.popular desc, s.rank desc, app.seo_fact_count(s) desc, s.slug) rn from app.seo_item s where s.category_id = o.category_id and s.kind <> 'book' and s.hidden_reason is null) r
      where r.slug = x.slug and x.vs_rank is distinct from r.rn::integer;
  end if;
  return jsonb_build_object('ok', true, 'hidden_reason', i.hidden_reason);
end $$;

create function app.d_item_model_set(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare o app.seo_category_model; i app.seo_category_model;
begin
  perform app.need_role('admin', 'marketing');
  select * into o from app.seo_category_model where category_id = p ->> 'id' for update;
  if not found then raise exception 'That category was not found.' using errcode = 'P0001'; end if;
  if coalesce(btrim(p ->> 'pct'), '') !~ '^[0-9]{1,2}(\.[0-9]{1,2})?$' or (btrim(p ->> 'pct'))::numeric not between 0.1 and 50 then raise exception 'The percent is between 0.1 and 50.' using errcode = 'P0001'; end if;
  if coalesce(btrim(p ->> 'min_day'), '') !~ '^[0-9]{1,5}(\.[0-9]{1,2})?$' or (btrim(p ->> 'min_day'))::numeric < 1 then raise exception 'The lowest day price is $1 or more.' using errcode = 'P0001'; end if;
  update app.seo_category_model set rent_day_pct = (btrim(p ->> 'pct'))::numeric, min_day_cents = round((btrim(p ->> 'min_day'))::numeric * 100) where category_id = o.category_id returning * into i;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'item_model_set', o.category_id, jsonb_build_object('from', jsonb_build_object('rent_day_pct', o.rent_day_pct, 'min_day_cents', o.min_day_cents), 'to', jsonb_build_object('rent_day_pct', i.rent_day_pct, 'min_day_cents', i.min_day_cents)));
  return jsonb_build_object('ok', true);
end $$;

-- ---- written pages to refresh (platform REQ-110): the daily Search Console sync names them, a draft is written on request
-- (by the AI adapter when one is set up, or by hand), and nothing changes on the site until a person approves it.
alter table app.gsc_rewrite_queue drop constraint gsc_rewrite_queue_reason_check, drop constraint gsc_rewrite_queue_status_check;
alter table app.gsc_rewrite_queue add constraint gsc_rewrite_queue_reason_check check (reason in ('position', 'low_ctr', 'stale', 'staff')),
  add constraint gsc_rewrite_queue_status_check check (status in ('queued', 'drafted', 'written', 'dropped')),
  add column draft jsonb, add column draft_by text check (draft_by in ('ai', 'staff')), add column drafted_at timestamptz, add column decided_by uuid references app.staff (id) on delete set null;
create index gsc_rewrite_queue_decided_by on app.gsc_rewrite_queue (decided_by);
create unique index gsc_rewrite_queue_open on app.gsc_rewrite_queue (path) where status in ('queued', 'drafted');
insert into app.setting (key, value, label, grp, is_public) values
  ('gsc_rewrite_on', 'true', 'List written pages worth refreshing from the daily Search Console sync (a person writes or approves every change)', 'seo', false),
  ('gsc_rewrite_per_day', '5', 'Most pages the sync adds to the refresh list in one day', 'seo', false)
on conflict (key) do nothing;
select pg_temp.patch_fn('app.api_gsc_begin(jsonb)'::regprocedure, $o$'rewrite_on', false,$o$, $n$'rewrite_on', app.setting_bool('gsc_rewrite_on'),$n$);
select pg_temp.patch_fn('app.api_gsc_finish(jsonb)'::regprocedure, $o$  return jsonb_build_object('ok', true);$o$, $n$  -- a page joins once, waits 60 days after it was written or set aside, and at most the setting's number join in a day
  insert into app.gsc_rewrite_queue (ref, path, reason, clicks, impressions, ctr, position, queries, queued_day)
    select c.id::text, x.v ->> 'path', x.v ->> 'reason', coalesce((x.v ->> 'clicks')::integer, 0), coalesce((x.v ->> 'impressions')::integer, 0), (x.v ->> 'ctr')::numeric, (x.v ->> 'position')::numeric, coalesce(x.v -> 'queries', '[]'::jsonb), v_today
    from jsonb_array_elements(coalesce(p -> 'candidates', '[]'::jsonb)) with ordinality x(v, n) join app.content c on c.kind in ('post', 'page') and app.content_path(c) = x.v ->> 'path' and app.content_live(c)
    where app.setting_bool('gsc_rewrite_on') and x.v ->> 'reason' in ('position', 'low_ctr', 'stale')
      and not exists (select 1 from app.gsc_rewrite_queue q where q.path = x.v ->> 'path' and (q.status in ('queued', 'drafted') or q.done_at > now() - interval '60 days'))
    order by x.n limit greatest(coalesce(app.setting_int('gsc_rewrite_per_day'), 0) - (select count(*) from app.gsc_rewrite_queue where queued_day = v_today and reason <> 'staff'), 0)
    on conflict do nothing;
  return jsonb_build_object('ok', true);$n$);

create function app.d_page_refresh(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
begin
  perform app.need_role('admin', 'marketing');
  return jsonb_build_object(
    'connected', (select l.status <> 'not_connected' from app.gsc_link l where l.id), 'last_sync_at', (select l.last_sync_at from app.gsc_link l where l.id), 'on', app.setting_bool('gsc_rewrite_on'),
    'queue', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id::text, 'path', q.path, 'title', c.title, 'reason', q.reason, 'status', q.status, 'clicks', q.clicks, 'impressions', q.impressions, 'position', q.position, 'queued_at', q.queued_at, 'drafted_at', q.drafted_at, 'changed_at', c.updated_at)
        order by q.status = 'drafted' desc, q.clicks desc, q.queued_at), '[]'::jsonb) from app.gsc_rewrite_queue q join app.content c on c.id::text = q.ref where q.status in ('queued', 'drafted')),
    'one', (select jsonb_build_object('id', q.id::text, 'path', q.path, 'reason', q.reason, 'status', q.status, 'clicks', q.clicks, 'impressions', q.impressions, 'position', q.position, 'queries', q.queries, 'draft', q.draft, 'draft_by', q.draft_by, 'drafted_at', q.drafted_at,
        'now', jsonb_build_object('title', c.title, 'body', c.body, 'meta_title', c.meta_title, 'meta_description', c.meta_description), 'changed_at', c.updated_at,
        'facts', (select coalesce(jsonb_object_agg(s.label, s.value), '{}'::jsonb) from app.setting s where s.key in ('renter_fee_percent', 'lister_commission_percent', 'request_expiry_hours', 'cancel_full_refund_hours', 'cancel_late_refund_percent')),
        'categories', (select jsonb_agg(k.name order by k.sort) from app.category k where k.active))
      from app.gsc_rewrite_queue q join app.content c on c.id::text = q.ref where q.id::text = p ->> 'id' and q.status in ('queued', 'drafted')),
    -- every written page, the longest unchanged first, so a page can be refreshed before Google complains
    'pages', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'path', app.content_path(c), 'title', c.title, 'changed_at', c.updated_at, 'clicks', coalesce(t.clicks, 0), 'open', exists (select 1 from app.gsc_rewrite_queue q where q.ref = c.id::text and q.status in ('queued', 'drafted'))) order by c.updated_at), '[]'::jsonb)
      from (select * from app.content k where k.kind in ('post', 'page') and app.content_live(k) order by k.updated_at limit 100) c left join app.gsc_page_totals t on t.path = app.content_path(c::app.content)));
end $$;

create function app.d_page_refresh_do(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare q app.gsc_rewrite_queue; c app.content; v_do text := p ->> 'do'; d jsonb;
begin
  perform app.need_role('admin', 'marketing');
  if v_do = 'add' then
    select * into c from app.content k where k.id = app.uuid_of(p, 'id') and k.kind in ('post', 'page') and app.content_live(k);
    if not found then raise exception 'That page was not found.' using errcode = 'P0001'; end if;
    insert into app.gsc_rewrite_queue (ref, path, reason, queued_day) values (c.id::text, app.content_path(c), 'staff', (now() at time zone 'America/Toronto')::date) on conflict do nothing returning * into q;
    if q.id is null then select * into q from app.gsc_rewrite_queue x where x.path = app.content_path(c) and x.status in ('queued', 'drafted'); end if;
    return jsonb_build_object('ok', true, 'id', q.id::text);
  end if;
  select * into q from app.gsc_rewrite_queue x where x.id::text = p ->> 'id' and x.status in ('queued', 'drafted') for update;
  if not found then raise exception 'That page is not on the list any more.' using errcode = 'P0001'; end if;
  if v_do = 'drop' then
    update app.gsc_rewrite_queue set status = 'dropped', done_at = now(), decided_by = app.me() where id = q.id;
    insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'page_refresh', q.path, jsonb_build_object('do', 'drop', 'reason', q.reason));
    return jsonb_build_object('ok', true);
  end if;
  if v_do not in ('draft', 'approve') then raise exception 'That action is not available.' using errcode = 'P0001'; end if;
  d := jsonb_build_object('title', btrim(coalesce(p ->> 'title', '')), 'body', btrim(coalesce(p ->> 'body', '')), 'meta_title', btrim(coalesce(p ->> 'meta_title', '')), 'meta_description', btrim(coalesce(p ->> 'meta_description', '')));
  if length(d ->> 'title') not between 3 and 140 or length(d ->> 'body') not between 40 and 40000 or length(d ->> 'meta_title') not between 20 and 60 or length(d ->> 'meta_description') not between 70 and 160 then
    raise exception 'Check the draft: a title of 3 to 140 characters, a few sentences of text, a search title of 20 to 60 and a search description of 70 to 160.' using errcode = 'P0001';
  end if;
  if app.has_contact(d ->> 'body') and position('ajar.rent' in d ->> 'body') = 0 then raise exception 'Keep phone numbers and emails out of the text. Link to the contact page instead.' using errcode = 'P0001'; end if;
  if v_do = 'draft' then
    update app.gsc_rewrite_queue set status = 'drafted', draft = d, draft_by = case when p ->> 'by' = 'ai' then 'ai' else 'staff' end, drafted_at = now() where id = q.id;
    return jsonb_build_object('ok', true);
  end if;
  select * into c from app.content k where k.id::text = q.ref for update;
  if not found then raise exception 'That page was not found.' using errcode = 'P0001'; end if;
  if c.title = d ->> 'title' and c.body = d ->> 'body' and c.meta_title = d ->> 'meta_title' and c.meta_description = d ->> 'meta_description' then raise exception 'Nothing changed yet. Correct what is out of date first; a new date alone does not help the page.' using errcode = 'P0001'; end if;
  update app.content set title = d ->> 'title', body = d ->> 'body', meta_title = d ->> 'meta_title', meta_description = d ->> 'meta_description', indexnow_at = null where id = c.id;
  update app.gsc_rewrite_queue set status = 'written', draft = d, done_at = now(), decided_by = app.me() where id = q.id;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'page_refresh', q.path, jsonb_build_object('do', 'approve', 'reason', q.reason, 'draft_by', coalesce(q.draft_by, 'staff'),
    'from', jsonb_build_object('title', c.title, 'body', c.body, 'meta_title', c.meta_title, 'meta_description', c.meta_description)));
  return jsonb_build_object('ok', true, 'path', q.path);
end $$;

insert into app.door_allow (call, name) values ('staff_read', 'item_pages'), ('staff_do', 'item_page_set'), ('staff_do', 'item_model_set'), ('staff_read', 'page_refresh'), ('staff_do', 'page_refresh_do');
insert into app.door_area (name, area) values ('item_pages', 'content'), ('item_page_set', 'content'), ('item_model_set', 'content'), ('page_refresh', 'content'), ('page_refresh_do', 'content');
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname in ('seo_is_weapon', 'seo_hide_reason', 'seo_item_rentable', 'seo_label', 'd_item_pages', 'd_item_page_set', 'd_item_model_set', 'd_page_refresh', 'd_page_refresh_do') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

update app.schema_marker set version = 130, applied_at = now();
