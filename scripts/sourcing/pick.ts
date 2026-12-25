import type { OverturePlace } from '@almash/kit/src/supply/overture.ts';
import { ownSite, plainSite, regionOf } from '@almash/kit/src/supply/kinds.ts';
export type { OverturePlace } from '@almash/kit/src/supply/overture.ts';

// Which Overture Maps places are rental businesses, and what they rent (REQ-030, REQ-031), in English and French. The
// answer has the shape of a map answer, so the one importer (app.source_import) reads both sources. A place that is
// clearly something else (cars, boats, property, offices, stays) is left out. A place that might be one comes in hidden:
// staff see the count, visitors never see it, until its own website shows what it rents (items.ts). A shop of a trade that
// often rents (REQ-118, REQ-124) comes in that way too, with no rental word in its name, but only with its own website.
export interface SourceElement { type: 'overture'; id: string; lat: number; lon: number; region: string; listed: boolean; tags: Record<string, string> }

const w = (s: string, flags = 'iu') => new RegExp(`(?<![\\p{L}\\p{N}])(?:${s})(?![\\p{L}\\p{N}])`, flags);
// cars and boats come from their own sites; homes, desks, parking and storage are not items to rent
const OTHER_NAME = w('cars?|autos?|automobiles?|automotive|trucks?|trucking|vans?|vehicles?|limos?|limousines?|u-?haul|rvs?|motorhomes?|campers?|campervans?|motor(?:cycle|bike|sport)s?|atvs?|power ?sports?|snowmobiles?|sleds?|golf carts?|boats?|boating|yachts?|marinas?|watercraft|canoes?|kayaks?|paddle ?boards?|houseboats?'
  + '|apartments?|condos?|condominiums?|propert(?:y|ies)|homes?|houses?|housing|villas?|realty|real estate|realtors?|cottages?|chalets?|cabins?|suites?|rooms?|offices?|regus|workspaces?|co-?working|storage|warehouses?|parking|leasing|tenants?|landlords?|short[- ]?terms?|long[- ]?terms?|jet[- ]?skis?|sea-?doos?|polaris|buses|bus|bixi|penske|ryder|avis|thrifty|driving force|hertz(?! equipment)|alamo|europcar|zipcar|turo|sixt|enterprise|discount (?:car|truck|location)|airbnb|vacations?|residen\\w+|towers?|plaza|halls?|venues?|spaces?|basements?|insurance|mortgages?|mail ?box(?:es)?|farmland|acreages?|office(?:s)?|studios?|bungalows?|loft|lodge|resort|inn|motel|hotel|waterfront|lakefront|beachfront|oceanfront|cemetery'
  + '|(?:bike|cycle|scooter)[ -]?shar\\w*|scooter share|appartements?|logements?|immobili\\w+|bureaux?|locaux|entrep[oô]ts?|entreposage|mini-?entrep[oô]ts?|salles?|h[eé]bergements?|r[eé]sidences?|maisons?|camions?|camionnettes?|fourgonnettes?|voitures?|v[eé]hicules?|roulottes?|vr|(?:tent|travel|holiday|camping|family) trailers?|tentes?[- ]roulottes?|motoneiges?|vtt|motos?|bateaux?|pontons?|autobus|autocars?|terrains?|gym|spa|quads?|side ?by ?sides?|exotics?|teslas?|trikes?|pilotage|aviation|aircraft|air charter|helicopters?|party bus(?:es)?');
// "home medical", "in-home care" and "home staging" goods are not homes to let, a "head office" is not an office to let, and a
// bike shop that also has kayaks is a bike shop
const HOME_OK = w("home (?:medical|health|healthcare|staging|care|oxygen|appliances?|improvement|building|hardware|stair ?lifts?|fitness|tools?|rent-?all|comfort|town)|(?:maisons?|tente|structure)s? gonflables?|bounc\\w+ (?:houses?|homes?)|(?:rental|tent|costume|prop) (?:house|warehouse)|(?:head|corporate|regional) office|cottage country|storage containers?|lift trucks?|light towers?|abris? d['\u2019]autos?|residential (?=fenc|dumpster|bin|garbage)|vr (?=gam|arcade|part|experience)|(?:kayaks?|canoes?|paddle ?boards?|snowmobiles?|v[eé]hicules?) ?(?:&|and|et|,|\\/|\\+)(?= ?(?:e-?)?(?:bikes?|v[eé]los?|skis?|bicycles?|camping|snowshoes?|tents?|trailers?))|(?<=(?:bikes?|v[eé]los?|skis?|bicycles?|camping|snowshoes?|tents?|trailers?) ?(?:&|and|et|,|\\/|\\+) ?)(?:kayaks?|canoes?|(?:sup )?paddle ?boards?|snowmobiles?)", 'giu');
const OTHER_KIND = /car_rental|truck_rental|truck_dealer|rv_|recreational_vehicle|motorcycle|boat|canoe|jet_ski|marina|yacht|holiday_rental|real_estate|property_manage|apartment|condominium|insurance|travel|hotel|motel|lodg|cottage|cabin|campground|(?<!ski_)resort|bed_and|storage|parking|auto_|automotive|vehicle|limo|bus_|taxi|housing|landlord|office$|coworking|government|historic|school|church|worship|shipping_center|courier|post_office|library|^park$|museum|music_venue|event_venue|venue|karaoke_venue|bank|financial|employment|political|restaurant$|bar$|cafe|pub$|hair|salon|spa$|dentist|doctor|hospital$|clinic|lawyer|patent|atv_|golf_cart|scooter_rental|vending|theat|cinema|stadium|gym|fitness_center|farm$|airport|airline|service_apartment|vacation/;
// kinds the map often gives a rental shop by mistake: "rentals" in the name is enough to ask its own website
const WRONG_KIND = /^(automotive_repair|automotive_service|auto_parts_store|travel_and_transportation|corporate_or_business_office|spa|storage_facility|self_storage_facility|farm)$/;
// a kind of home, bed, hall or vehicle: only an item right before the rental word counts, and a trailer there may be one to sleep in
const HARD_KIND = /real_estate|property|holiday|apartment|condominium|housing|landlord|lodg|cottage|cabin|hotel|motel|resort|bed_and|vacation|venue|boat|canoe|jet_ski|car_rental|limo|rv_|atv_|recreational|campground|motorcycle|marina|travel_agent|restaurant|cafe|bar$/;
const RENTS = w('rentals?|rent|rents|rent-?alls?|rentall|party hire|tool hire|(?:equipment|bike|ski|marquee|furniture|costume|crane|plant) hire');
// in French "location" is a rental; in English it is an address. Outside Quebec it counts only in French order
const LOUE = w("location (?:d['’eu]\\w*|d['’]\\p{L}+|de|des|du|en)|^location|locations?|lou[eé]r?|locatech|loue tout|[àa] louer");
const LOUE_SURE = /^(centre de |centre d[e'’] ?)?locations? \p{L}|location (d['’]|de |des |du )/iu;
const NOT_RENTS = w("for rent|to rent|rent[- ]to[- ]own|rent (?:control|assist\\w*|bank)|rental (?:assist\\w*|board|units?|policy|spaces?|management|office|housing|suites?|agency)|[àa] louer|access point location|(?:new|our|main|north|south|east|west|downtown|warehouse) location|point de service|pick-?up|order point|closed|ferm[eé]|rent[- ]an?[- ](?:goalie|husband|friend|pony|nurse|maid|chef|son|wife|geek|hubby)|maids?|nann(?:y|ies)");

// what the name says it rents; every match counts, the first one leads
const BY_NAME: Array<[RegExp, string]> = [
  [/photo ?booths?|photobooth|photomaton|360 booth|mirror booth|selfie/iu, 'photo_booth'],
  [w('tuxedos?|tux|formal ?wear|gowns?|dress(?:es)?|suits?|habits? de noces?|robes?|smokings?'), 'formal_wear'], [w('costumes?|costumier|d[eé]guisements?|mascots?|mascottes?'), 'costume'],
  [w('bounc\\w*|inflatables?|jumpers?|jeux gonflables?|gonflables?|bouncers|moonwalks?|dunk tanks?|foam part(?:y|ies)|water slides?'), 'bouncy'],
  [w('linens?|table ?cloths?|nappes?|lingerie de table|tableware|china|vaisselle|chair covers?'), 'linen'],
  [w('part(?:y|ies)|events?|tents?|weddings?|chairs?|tables?|tableware|decor|chapiteaux?|tentes?|f[eê]tes?|[eé]v[eé]nements?|[eé]v[eé]nementiel|r[eé]ceptions?|banquets?|canop(?:y|ies)|marquees?|concession|popcorn|amusements?|arches|backdrops?|dance ?floors?'), 'party'],
  [w('musical?|instruments?|pianos?|guitars?|drums?|violins?|keyboards?|band|musique|backline'), 'music'],
  [w('cameras?|cine\\w*|film|lens(?:es)?|grip|photo(?! ?booth)|photography|cam[eé]ras?'), 'camera'],
  [w('audio|video|visual|audio-?visual|audiovisuels?|av|a/v|sound|lighting|projectors?|stag(?:e|es|ing)|led|sonorisation|[eé]clairage|dj|karaoke|sc[eè]nes?'), 'av'],
  [w('e-?bikes?|e-?rentals'), 'ebike'], [w('bikes?|bicycles?|cycles?|cycling|v[eé]los?'), 'bicycle'],
  [w('skis?|snowboards?|board ?shop'), 'ski'], [w('skates?|patins?|hockey|sports?|golf|snowshoes?|raquettes?'), 'sport'],
  [w('camping|outfitters?|outdoors?|backpacking|plein air|(?:ice|fish|fishing|bob) (?:huts?|shacks?)'), 'camping'],
  [w('trailers?|remorques?'), 'trailer'],
  [w('bins?|dumpsters?|disposal|bennes?|rebuts'), 'bin'],
  [w('porta-?pott(?:y|ies)|portable toilets?|toilets?|toilettes?|portables? sanitation|washrooms?|restrooms?|port-?a-?johns?|septic|sanitation'), 'toilet'],
  [w('containers?|conteneurs?|sea ?cans?|c-cans?'), 'container'],
  [w('scaffold\\w*|[eé]chafaud\\w*|shoring'), 'scaffold'],
  [w('generators?|power|g[eé]n[eé]ratrices?|electric|light towers?'), 'power'],
  [w('heaters?|heating|hvac|air ?condition\\w*|climatis\\w+|chauffage|dehumidif\\w+|fans?|coolers?|refrigerat\\w+|r[eé]frig[eé]r\\w+|dryers?|climate'), 'climate'],
  [w('furniture|staging|meubles?|mobilier|d[eé]cor\\w*|props?|plants|plantes'), 'furniture'],
  [w('appliances?|[eé]lectrom[eé]nagers?|fridges?|washers?|laundry|water heaters?|chauffe-?eau'), 'appliance'],
  [w('medical|mobility|wheelchairs?|scooters?|home ?care|healthcare|convalescent|hospital beds?|lifts? chairs?|m[eé]dic\\w+|orthop[eé]d\\w+|fauteuils? roulants?|crutches|walkers?|breast ?pumps?'), 'medical'],
  [w('moving|movers?|dolly|dollies|boxes'), 'moving'],
  [w('baby|kids|toys?|child(?:ren)?|strollers?|b[eé]b[eé]s?|jouets?'), 'kids'], [w('nerf|games?|arcades?|jeux|vr|virtual reality|casino|simulators?'), 'game'],
  [w('computers?|laptops?|ipads?|tablets?|copiers?|printers?|radios?'), 'computer'], [w('fitness|treadmills?|exercise'), 'fitness'],
  [w('hot tubs?|saunas?|garden|lawn|landscap\\w*|jardin|paysag\\w*'), 'garden'],
  [w('tools?|rent-?alls?|outils?|outillage|floor sand\\w*|carpet clean\\w*'), 'tools'],
  [w('equipments?|[eé]quipements?|machinery|machinerie|cranes?|grues?|lifts?|nacelles?|excavat\\w*|excavatrices?|forklifts?|chariots? [eé]l[eé]vateurs?|compressors?|compresseurs?|pumps?|pompes?|hoists?|construction|industrial|industriel\\w*|contractors?|concrete|fences?|fencing|cl[oô]tures?|tracteurs?|tractors?|aerial|steel plates?|trench\\w*|bobcat|skid ?steers?|telehandlers?|man-?lifts?|scissor lifts?|(?:concrete |steel )?forms?(?= rentals?)|oil ?field|welding|soudure'), 'equipment']
];
// what the map's own category says it rents
const BY_KIND: Record<string, string> = {
  party_equipment_rental: 'party', bounce_house_rental: 'bouncy', party_supply_store: 'party', photo_booth_rental: 'photo_booth', audiovisual_equipment_rental: 'av', karaoke_rental: 'av',
  bike_rental: 'bicycle', clothing_rental: 'formal_wear', costume_store: 'costume', formal_wear_store: 'formal_wear', furniture_rental_service: 'furniture', trailer_rental_service: 'trailer',
  dumpster_rental: 'bin', machine_and_tool_rental: 'equipment', rental_service: 'general', sport_equipment_rental: 'sport', video_and_video_game_rental: 'game', beach_equipment_rental: 'sport',
  medical_supply_store: 'medical', industrial_equipment_manufacturer: 'equipment', ski_and_snowboard_store: 'ski', camera_and_photography_store: 'camera', event_technology_service: 'av', bridal_shop: 'formal_wear'
};
const RENTAL_KIND = new Set(Object.keys(BY_KIND).filter((k) => /rental/.test(k)));
// where "X Rentals" with no item in the name is still a rental shop (at a mover, an adviser or a farm it is not)
const GOODS_KIND = /store$|_shop$|^(shopping|contractor|professional_service|party_and_event_planning|event_or_party_service|industrial_equipment_manufacturer|industrial_company|building_or_construction_service|b2b_\w+|event_technology_service|garbage_collection_service|farm_equipment_and_supply|supplier_or_distributor|manufacturer|forklift_dealer|excavation_service|hvac_service|commercial_industrial|local_service|equipment\w*|home_service|landscaping|scaffolding\w*|trailer_dealer|wedding_planning|rental_kiosks)$/;
// shops that often rent beside selling: they come in hidden, and only their own website can list them
const MAYBE_KIND = /^(party_supply_store|costume_store|formal_wear_store|bridal_shop|medical_supply_store|event_technology_service|party_and_event_planning|event_or_party_service|audio_visual_equipment_store|camera_and_photography_store|ski_and_snowboard_store|kids_recreation_and_party|farm_equipment_and_supply|bicycle_shop|sporting_goods_store|musical_instrument_store|forklift_dealer|b2b_medical_support_service)$/;
const MAYBE_TAG = new Set(['photo_booth', 'bouncy', 'costume', 'formal_wear', 'linen', 'medical', 'av', 'camera', 'toilet', 'scaffold', 'bin', 'ski']);
// says it rents, but reads as an advert, a home on an island or a film shop: kept hidden
const DOUBT = /\b(for rent|to rent|ads?|(?<!skate )island rentals?|video rentals?|movies?|\w+\.(com|ca)|sales office|vacation|escape|getaways?|rental income|investments?|holdings?|management|consult\w*|solutions immo\w*|rent to own|car|movers?|transport\w*|logisti\w+|towing|sod|gravel|septic tank)\b/iu;
const TRADE = /\b(repairs?|r[eé]parations?|service centre|parts|pi[eè]ces|dealers?|manufactur\w*|fabrication|school|club|association|society|museum|training|formation|cannabis|sex|(?:event|convention|conference|banquet|community|party) (?:centre|center|hall)|landfill|gun|firearms?|ammo|tattoo|liquor|vape)\b/iu;
// the things every company of the name rents out, whatever the map calls it
const ALWAYS = w("photo ?booths?|mirror booths?|360 booths?|photomatons?|bouncy (?:castles?|houses?)|jeux gonflables?|ch[aâ]teaux gonflables?|portable (?:toilets?|washrooms?|restrooms?)|porta-?pott(?:y|ies)|port-?a-?johns?|toilettes? (?:chimiques?|portables?|mobiles?)|dumpsters?|chair covers?");
const ALWAYS_KIND = /^$|party|event|rental|photo|dj_|audio|entertainment|wedding|bridal|contractor|professional_service|shopping|home_service|garbage|junk|waste|septic|plumbing|building|b2b_service/;
// "Sample Transport and Trailer Rentals" is no advert and no mover: the item stands right before the rental word
const PAIR = /\b(bins?|dumpsters?|equipment|tools?|tents?|party|event|trailers?|toilets?|containers?|bikes?|bicycles?|cranes?|scaffolding|furniture|lifts?) rentals?\b(?! (?:management|income|space))/iu;

// Trades whose shops often rent beside selling, the likeliest first, with the item each one rents. The name needs no rental
// word; the shop's own website must prove it. A test narrows a wide trade to the names worth asking.
const BINS = w("\\w*bins?|disposals?|waste|dumpsters?|containers?|conteneurs?|junk|hauls?|haul(?:ing|age)|rubbish|garbage|sanita\\w+|d[eé]chets|rebuts|rolloffs?|roll-?off");
const HARDWARE = w("hardware|quincaillerie|outil\\w*|tools?|equip\\w*|[eé]quip\\w*|building (?:cent(?:re|er)|suppl\\w+)|home cent(?:re|er)|co-?op\\w*|ladders?|general store|lawn|small engines?|power|supply|mat[eé]riaux");
const EVENTS = w("events?|weddings?|part(?:y|ies)|f[eê]tes?|[eé]v[eé]nement\\w*|mariages?|d[eé]cor\\w*|tents?|chapiteaux?|balloons?|ballons?|celebrations?|occasions?|entertainment|animation|productions?|props|florals?|inflatables?|gonflables?|audio|sound|son|dj|lighting|displays?|exhibits?|stag(?:e|ing)|linens?|chairs?|affairs?|festiv\\w*|soir[eé]es?|games?|jeux|amusements?|casino|carnival|bounc\\w*|sanitation|vintage");
const SPORTS = w("sports?|skis?|snow\\w*|skat\\w+|patins?|hockey|cycles?|cyclery|bikes?|bicycles?|v[eé]los?|outdoors?|outfitters?|plein air|surf\\w*|golf|adventures?|aventures?|mountain|alpine|boards?|boardshop|fitness|treadmills?|exercise|scuba|div(?:e|ing)|tents?|camping|climbing|escalade|billiards?|hot tubs?");
const ASK: Record<string, [string, RegExp?]> = {
  party_supply_store: ['party'], event_technology_service: ['av'], audio_visual_equipment_store: ['av'], b2b_audio_visual_production: ['av'], dj_service: ['av'],
  medical_supply_store: ['medical'], b2b_surgical_appliances_and_supplies: ['medical'], b2b_hospital_equipment_and_supplies: ['medical'], b2b_medical_support_service: ['medical'],
  ski_and_snowboard_store: ['ski'], ski_resort: ['ski'], bike_store: ['bicycle'], bicycle_shop: ['bicycle'], scuba_diving_center: ['sport'], surf_store: ['sport'], golf_equipment_store: ['sport'], outdoor_store: ['camping'],
  forklift_dealer: ['equipment'], crane_service: ['equipment'], tractor_dealer: ['equipment'], farm_equipment_and_supply: ['equipment'], trailer_dealer: ['trailer'], hydraulic_equipment_supplier: ['equipment'], welding_supply_store: ['equipment'], b2b_oil_and_gas_equipment: ['equipment'], b2b_industrial_and_machine_service: ['equipment'],
  musical_instrument_store: ['music'], costume_store: ['costume'], formal_wear_store: ['formal_wear'], bridal_shop: ['formal_wear'], home_staging: ['furniture'], kids_recreation_and_party: ['party', EVENTS], baby_gear_and_nursery_store: ['kids'], hot_tub_and_pool_store: ['garden'], fitness_exercise_store: ['fitness'],
  junk_removal_and_hauling: ['bin', BINS], garbage_collection_service: ['bin', BINS], b2b_cleaning_and_waste_management: ['bin', BINS], septic_service: ['toilet', w('sanit\\w+|portables?|toilets?|toilettes?|pott(?:y|ies)|septic|septique|pumping|vacuum')],
  hardware_store: ['tools', HARDWARE], do_it_yourself_store: ['tools', HARDWARE], hardware_home_and_garden_store: ['tools', HARDWARE], party_and_event_planning: ['party', EVENTS], event_or_party_service: ['party', EVENTS], wedding_planning: ['party'], camera_and_photography_store: ['camera'], restaurant_equipment_and_supply: ['party'], sporting_goods_store: ['sport', SPORTS],
  arcade: ['game', w('arcades?|games?|gaming|jeux|amusements?|vr|virtual|simul\\w*|pinball|entertainment|retro')], circus_venue: ['party'], safety_equipment_store: ['equipment'],
  mens_clothing_store: ['formal_wear', w("formals?|tux\\w*|suits?|mens ?wear|men['\u2019]?s ?wear|clothiers?|groom\\w*|mariages?|smokings?|habits?")], music_production: ['av', w('audio|sound|sonor\\w*|lighting|backline|mobile|dj')],
  industrial_equipment_manufacturer: ['equipment', w("equip\\w*|[eé]quip\\w*|machinery|machinerie|lifts?|lifting|levage|hoists?|cranes?|grues?|fork ?lifts?|manutention|material handling|pumps?|pompes?|compress\\w+|power|generat\\w+|g[eé]n[eé]ratrices?|scaffold\\w*|[eé]chafaud\\w*|trailers?|remorques?|containers?|conteneurs?|tract\\w+|dewater\\w*")]
};
// any other shop or contractor is asked only when its name says a thing that is mostly rented
const ASK_WIDE = /^$|^(contractor|professional_service|building_supply_store|building_or_construction_service|shopping|home_service|home_improvement_store|commercial_industrial|industrial_company|supplier_or_distributor|b2b_service|manufacturer|wholesaler|agricultural_service|arts_and_entertainment|energy_company|b2b_energy_and_utility_service|recycling_center|excavation_service|hvac_service|hvac_supplier|plumbing|welder|metal_fabricator|landscaping|nursery_and_gardening_store|electronics_store|flowers_and_gifts_store|florist|caterer|sports_and_recreation|photography_service|event_photography_service|mover|fence_and_gate_sales_service|packing_supply_store|appliance_store|furniture_store|interior_design|linen_store|home_decor_store|home_goods_store|lighting_store|toy_store|sign_making|uniform_store|home_health_care|videographer|land_surveying|elevator_service|electrical_supply_store|paint_store|b2b_oil_and_gas|computer_store|office_supply_store|electronic_equipment_supplier|computer_wholesaler|video_film_production|movie_television_studio)$/;
const ASK_ITEM = w("scaffold\\w*|[eé]chafaud\\w*|cranes?|grues?|fork ?lifts?|chariots? [eé]l[eé]vateurs?|man-?lifts?|nacelles?|aerial|generators?|g[eé]n[eé]ratrices?|compressors?|compresseurs?|equipments?|[eé]quipements?|machinery|machinerie|outil\\w*|tools?|tents?|tentes?|chapiteaux?|canop(?:y|ies)|marquees?|sea ?cans?|c-cans?|containers?|conteneurs?|trailers?|remorques?|bins?|dumpsters?|disposal|bennes?|portable toilets?|toilettes?|sanitation|audio ?-?visual|audiovisuels?|av|audio|sound|sonorisation|stag(?:e|ing)|scenery|props|parties|party|weddings?|mariages?|events?|[eé]v[eé]nement\\w*|r[eé]ceptions?|balloons?|ballons?|photo ?booths?|inflatables?|gonflables?|costumes?|tuxedos?|(?:camera|grip|film|cin[eé]ma?) (?:equipment|gear|supply|house)|table ?cloths?|linens?|stagers?|e-?bikes?|bikes?|cycles?|v[eé]los?|skis?|snowboards?|mobility|wheelchairs?|stair ?lifts?|medical|pianos?|temporary (?:fenc\\w+|power|heat)|dehumidif\\w*|heaters?|laptops?|projectors?|copiers?|photocopieurs?|telehandlers?|bobcat|skid ?steers?|barricades?");
const NOT_ASK = w("tool (?:&|and) (?:die|mou?ld|gauge|machine)|die|mou?lds?|moules?|matrices?|abrasives?|carbide|cutting|coupe|precision|machine-?outils?|machine (?:&|and )?tools?|machining|usinage|gas bar|cardlock|propane|petroleum|post sound|veterinary|appraisals?|officiant|gowns? preservation|invitations?|soccer|apparel|\\w*wear|clothing|v[eê]tements?|shoes|chaussures|tack|saddl\\w+|tactical|martial|boxing|business cent(?:re|er)|corporate cent(?:re|er)|barns?|gardens? cent(?:re|er)|awnings?|auvents?|restoration|makeup|hair|coiffure|motorsports?|nutrition|bikinis?|embroidery|photograph\\w*|fotogra\\w*|banquets?|cent(?:re|er) for|convention|congr[eè]s|ballrooms?|estates?|winery|vineyards?|vignoble|farms?|ferme|clubs?|clubhouse|lounge|caf[eé]|bistro|restaurant|grill|bakery|p[aâ]tisserie|catering|traiteur|cake\\w*|hospitality|speakers?|travel|voyages?|churche?s?|minist\\w+|municipalit\\w+|municipal\\w*|city of|town of|ville de|village of|region(?:al)? of|foundation|fondation|festivals?|theat(?:re|er)s?|th[eé][aâ]tres?|academy|acad[eé]mie|institute?|college|universit\\w+|clinics?|clinique|hearing|auditi\\w+|dental|dentaire|pharma\\w*|laborator\\w+|massage|consult\\w*|engineering|ing[eé]nierie|software|logiciels?|marketing|communications?|magazine|law|lawyers?|accounting|staffing|recruit\\w*|plastics?|plastiques?|packaging|emballages?|coffee|caf[eé]s|tattoos?|jewel\\w*|bijou\\w*|locks(?:mith)?\\w*|serrur\\w*|garage doors?|portes?|doors?|windows?|fen[eê]tres?|roof\\w*|toitures?|kitchens?|cuisines?|cabinets?|floor(?:ing|s)|paints?|peinture|blinds|stores? [aà]|bottle|bouteilles?|scrap|metals?|m[eé]taux|landfill|transfer station|union|trampoline|playground|playland|indoor|daycare|garderie|mortuary|wrecking|salvage|atm|charger|dealership|wholesale|grossiste|online|import\\w*|export\\w*|distribut\\w+");
// a directory page or a stall in a web market is not the shop's own website, and one page of a store finder is a chain's branch
const DIRECTORY = /^(https?:\/\/)?([\w-]+\.)*((yp|pagesjaunes|411habitation|411|etsy|ebay|amazon|n49|cylex|brownbook)\.(ca|com)|share\.google)(\/|$)/i;
const BRANCH = /^https?:\/\/(www\.)?(stores?|locations?|magasins?|branches|dealers?|find)\.|\/(stores?|locations?|magasins?|succursales?|branch(es)?|store-?(locator|finder|details?|pages?)|dealers?|trouver[\w-]*|find-a[\w-]*|our-(stores|locations)|nos-magasins)(\/[^/]|$)/i;
/** Below this the map itself is unsure that the place exists. */
const SURE = 0.6;
/** Below this a shop that only might rent is not worth asking. */
const ASK_SURE = 0.4;

export function pickRental(p: OverturePlace): SourceElement | null {
  const name = (p.names?.primary ?? '').split(' | ')[0]!.replace(/[\u0000-\u001f<>]/g, ' ').replace(/[\u2013\u2014]/g, '-').replace(/\s+/g, ' ').trim();
  const kind = p.taxonomy?.primary ?? '', a = p.addresses?.[0];
  if (name.length < 3 || (p.operating_status && p.operating_status !== 'open') || OTHER_NAME.test(name.replace(HOME_OK, ' '))) return null;
  const region = regionOf(a?.region, a?.postcode);
  if (!region || (a?.country && a.country !== 'CA')) return null;
  const french = (region === 'QC' && LOUE.test(name)) || LOUE_SURE.test(name);
  const says = (RENTS.test(name) || french) && !NOT_RENTS.test(name);
  const every = [...new Set(BY_NAME.filter(([re]) => re.test(name)).map(([, t]) => t))];
  // "medical equipment" and "video equipment" are not construction equipment
  const plain = /(?<!\p{L})[eé]quip(?:e?ments?)(?!\p{L})/giu, named = every.filter((t) => t !== 'equipment' || every.length < 2 || every.includes('tools') || BY_NAME.at(-1)![0].test(name.replace(plain, ' '))).slice(0, 4);
  const odd = OTHER_KIND.test(kind), own = ownSite(p.websites?.filter((u) => !DIRECTORY.test(u)));
  // a kind that rents no goods is out, unless the name itself says which goods it rents, or the map often mixes the kind up
  if (odd && !(says && (HARD_KIND.test(kind) ? PAIR.test(name) : named.length > 0 || (own && WRONG_KIND.test(kind))))) return null;
  const always = !says && ALWAYS.test(name) && ALWAYS_KIND.test(kind) && !TRADE.test(name);
  const ask = ASK[kind], trade = !says && !odd && !!own && !BRANCH.test(own) && !TRADE.test(name) && !NOT_ASK.test(name) && (p.confidence ?? 0) >= ASK_SURE
    && (ask ? !ask[1] || ask[1].test(name) : ASK_WIDE.test(kind) && ASK_ITEM.test(name) && named.length > 0);
  const maybe = !says && !RENTAL_KIND.has(kind) && (MAYBE_KIND.test(kind) ? named.some((t) => MAYBE_TAG.has(t) || (t === 'party' && kind === 'party_supply_store')) : named.some((t) => t === 'bouncy' || t === 'photo_booth')) && !TRADE.test(name);
  if (!says && !RENTAL_KIND.has(kind) && !maybe && !trade && !always) return null;
  if (!says && kind === 'rental_service' && !named.length) return null;
  const phone = p.phones?.[0], website = own ?? p.websites?.map(plainSite).find(Boolean), email = p.emails?.[0];
  if (!says && !own && !named.length) return null;
  const tags = named.length ? named : [BY_KIND[kind] ?? (says ? 'general' : ask?.[0] ?? 'general')];
  // listed only when the name says it rents and what (or it is a shop of goods), or its category is one item kind and the name agrees
  const kindTag = BY_KIND[kind], alike = (t: string) => t === kindTag || (kindTag === 'equipment' && /^(tools|scaffold|power|climate|container)$/.test(t)) || (kindTag === 'party' && /^(bouncy|linen|photo_booth)$/.test(t)) || (kindTag === 'av' && t === 'camera') || (kindTag === 'bicycle' && t === 'ebike') || (kindTag === 'bin' && t === 'container');
  const agrees = !says && RENTAL_KIND.has(kind) && kind !== 'rental_service' && named.some(alike) && !/\b(sales|vente|supply|supplies)\b/iu.test(name) && !TRADE.test(name);
  const listed = !(odd && HARD_KIND.test(kind) && named.includes('trailer')) && ((says && (named.length > 0 || RENTAL_KIND.has(kind) || (!french && GOODS_KIND.test(kind)))) || agrees || always) && (!DOUBT.test(name) || PAIR.test(name)) && !(TRADE.test(name) && !named.length) && (p.confidence ?? 0) >= SURE && !!(phone || website);
  const town = (a?.locality ?? '').replace(/\s*\(.*$|\s+(twp|r\.?m\.?|m\.?d\.?|county|mrc|township|regional municipality)\.?$/i, '').trim();
  const out: Record<string, string> = { name: name.slice(0, 120), shop: 'rental', rental: tags.join(';') };
  if (phone) out.phone = phone; if (website) out.website = website; if (email) out.email = email;
  if (a?.freeform) out['addr:street'] = a.freeform; if (town) out['addr:city'] = town;
  return { type: 'overture', id: p.id, lat: p.lat, lon: p.lng, region, listed, tags: out };
}
