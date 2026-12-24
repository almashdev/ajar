import type { OverturePlace } from '@almash/kit/src/supply/overture.ts';
import { ownSite, regionOf } from '@almash/kit/src/supply/kinds.ts';
export type { OverturePlace } from '@almash/kit/src/supply/overture.ts';

// Which Overture Maps places are rental businesses, and what they rent (REQ-030, REQ-031), in English and French. The
// answer has the shape of a map answer, so the one importer (app.source_import) reads both sources. A place that is
// clearly something else (cars, boats, property, offices, stays) is left out. A place that might be one comes in hidden:
// staff see the count, visitors never see it, until its own website shows what it rents (items.ts).
export interface SourceElement { type: 'overture'; id: string; lat: number; lon: number; region: string; listed: boolean; tags: Record<string, string> }

const w = (s: string, flags = 'iu') => new RegExp(`(?<![\\p{L}\\p{N}])(?:${s})(?![\\p{L}\\p{N}])`, flags);
// cars and boats come from their own sites; homes, desks, parking and storage are not items to rent
const OTHER_NAME = w('cars?|autos?|automobiles?|automotive|trucks?|trucking|vans?|vehicles?|limos?|limousines?|u-?haul|rvs?|motorhomes?|campers?|campervans?|motor(?:cycle|bike|sport)s?|atvs?|power ?sports?|snowmobiles?|sleds?|golf carts?|boats?|boating|yachts?|marinas?|watercraft|canoes?|kayaks?|paddle ?boards?|houseboats?'
  + '|apartments?|condos?|condominiums?|propert(?:y|ies)|homes?|houses?|housing|villas?|realty|real estate|realtors?|cottages?|chalets?|cabins?|suites?|rooms?|offices?|regus|workspaces?|co-?working|storage|warehouses?|parking|leasing|tenants?|landlords?|short[- ]?terms?|long[- ]?terms?|jet[- ]?skis?|sea-?doos?|polaris|buses|bus|bixi|penske|ryder|avis|sixt|enterprise|discount (?:car|truck|location)|airbnb|vacations?|residen\\w+|towers?|plaza|halls?|venues?|spaces?|basements?|insurance|mortgages?|mail ?box(?:es)?|farmland|acreages?|office(?:s)?|studios?|bungalows?|loft|lodge|resort|inn|motel|hotel|waterfront|lakefront|beachfront|oceanfront|cemetery'
  + '|(?:bike|cycle|scooter)[ -]?shar\\w*|scooter share|appartements?|logements?|immobili\\w+|bureaux?|locaux|entrep[oô]ts?|entreposage|mini-?entrep[oô]ts?|salles?|h[eé]bergements?|r[eé]sidences?|maisons?|camions?|camionnettes?|fourgonnettes?|voitures?|v[eé]hicules?|roulottes?|vr|motoneiges?|vtt|motos?|bateaux?|pontons?|autobus|autocars?|terrains?|gym|spa|quads?|side ?by ?sides?|exotics?|teslas?|trikes?|pilotage|aviation|aircraft|air charter|helicopters?|party bus(?:es)?');
// "home medical", "in-home care" and "home staging" goods are not homes to let
const HOME_OK = /\b(home (medical|health|healthcare|staging|care|oxygen|appliances?|improvement|building|hardware)|(?:maisons?|tente|structure)s? gonflables?|bounc\w+ (houses?|homes?))\b/giu;
const OTHER_KIND = /car_rental|truck_rental|truck_dealer|rv_|recreational_vehicle|motorcycle|boat|canoe|jet_ski|marina|yacht|holiday_rental|real_estate|property_manage|apartment|condominium|insurance|travel|hotel|motel|lodg|cottage|cabin|campground|resort|bed_and|storage|parking|auto_|automotive|vehicle|limo|bus_|taxi|housing|landlord|office|coworking|government|historic|school|church|worship|shipping_center|courier|post_office|library|^park$|museum|music_venue|event_venue|venue|karaoke_venue|bank|financial|employment|political|restaurant|bar$|cafe|pub$|hair|salon|spa$|dentist|doctor|hospital|clinic|lawyer|patent|atv_|golf_cart|scooter_rental|vending|theat|cinema|stadium|gym|fitness_center|farm$|airport|airline|service_apartment|vacation/;
const RENTS = w('rentals?|rent|rents|rent-?alls?|rentall|party hire|tool hire|equipment hire');
// in French "location" is a rental; in English it is an address. Outside Quebec it counts only in French order
const LOUE = w("location (?:d['’eu]\\w*|d['’]\\p{L}+|de|des|du|en)|^location|locations?|lou[eé]r?|locatech|loue tout|[àa] louer");
const LOUE_SURE = /^(centre de |centre d[e'’] ?)?locations? \p{L}|location (d['’]|de |des |du )/iu;
const NOT_RENTS = w("for rent|to rent|rent[- ]to[- ]own|rent (?:control|assist\\w*|bank)|rental (?:assist\\w*|board|units?|policy|spaces?|management|office|housing|suites?|agency)|[àa] louer|access point location|(?:new|our|main|north|south|east|west|downtown|warehouse) location|point de service|pick-?up|order point|closed|ferm[eé]|rent[- ]an?[- ](?:goalie|husband|friend|pony|nurse|maid|chef|son|wife|geek|hubby)|maids?|nann(?:y|ies)");

// what the name says it rents; every match counts, the first one leads
const BY_NAME: Array<[RegExp, string]> = [
  [/photo ?booths?|photobooth|photomaton|360 booth|mirror booth|selfie/iu, 'photo_booth'],
  [w('tuxedos?|tux|formal ?wear|gowns?|dress(?:es)?|suits?|habits? de noces?|robes?|smokings?'), 'formal_wear'], [w('costumes?|costumier|d[eé]guisements?|mascots?|mascottes?'), 'costume'],
  [w('bounc\\w*|inflatables?|jumpers?|jeux gonflables?|gonflables?|moonwalks?|dunk tanks?|foam part(?:y|ies)|water slides?'), 'bouncy'],
  [w('linens?|table ?cloths?|nappes?|lingerie de table|tableware|china|vaisselle|chair covers?'), 'linen'],
  [w('part(?:y|ies)|events?|tents?|weddings?|chairs?|tables?|tableware|decor|chapiteaux?|tentes?|f[eê]tes?|[eé]v[eé]nements?|[eé]v[eé]nementiel|r[eé]ceptions?|banquets?|canop(?:y|ies)|marquees?|concession|popcorn|amusements?|arches|backdrops?|dance ?floors?'), 'party'],
  [w('musical?|instruments?|pianos?|guitars?|drums?|violins?|keyboards?|band|musique|backline'), 'music'],
  [w('cameras?|cine\\w*|film|lens(?:es)?|grip|photo(?! ?booth)|photography|cam[eé]ras?'), 'camera'],
  [w('audio|video|visual|audio-?visual|audiovisuels?|av|a/v|sound|lighting|projectors?|stag(?:e|es|ing)|led|sonorisation|[eé]clairage|dj|karaoke|sc[eè]nes?'), 'av'],
  [w('e-?bikes?|e-?rentals'), 'ebike'], [w('bikes?|bicycles?|cycles?|cycling|v[eé]los?'), 'bicycle'],
  [w('skis?|snowboards?|board ?shop'), 'ski'], [w('skates?|patins?|hockey|sports?|golf|snowshoes?|raquettes?'), 'sport'],
  [w('camping|outfitters?|outdoors?|backpacking|plein air'), 'camping'],
  [w('trailers?|remorques?'), 'trailer'],
  [w('bins?|dumpsters?|disposal|bennes?|rebuts'), 'bin'],
  [w('porta-?pott(?:y|ies)|portable toilets?|toilets?|toilettes?|washrooms?|restrooms?|port-?a-?johns?|septic|sanitation'), 'toilet'],
  [w('containers?|conteneurs?|sea ?cans?'), 'container'],
  [w('scaffold\\w*|[eé]chafaud\\w*|shoring'), 'scaffold'],
  [w('generators?|power|g[eé]n[eé]ratrices?|electric'), 'power'],
  [w('heaters?|heating|hvac|air ?condition\\w*|climatis\\w+|chauffage|dehumidif\\w+|fans?|coolers?|refrigerat\\w+|r[eé]frig[eé]r\\w+|dryers?'), 'climate'],
  [w('furniture|staging|meubles?|mobilier|d[eé]cor\\w*|props?|plants|plantes'), 'furniture'],
  [w('appliances?|[eé]lectrom[eé]nagers?|fridges?|washers?|laundry|water heaters?|chauffe-?eau'), 'appliance'],
  [w('medical|mobility|wheelchairs?|scooters?|home ?care|healthcare|convalescent|hospital beds?|lifts? chairs?|m[eé]dic\\w+|orthop[eé]d\\w+|fauteuils? roulants?|crutches|walkers?|breast ?pumps?'), 'medical'],
  [w('moving|movers?|dolly|dollies|boxes'), 'moving'],
  [w('baby|kids|toys?|child(?:ren)?|strollers?|b[eé]b[eé]s?|jouets?'), 'kids'], [w('games?|arcades?|jeux|vr|virtual reality|casino|simulators?'), 'game'],
  [w('computers?|laptops?|ipads?|tablets?|copiers?|printers?|radios?'), 'computer'], [w('fitness|treadmills?|exercise'), 'fitness'],
  [w('hot tubs?|garden|lawn|landscap\\w*|jardin|paysag\\w*'), 'garden'],
  [w('tools?|rent-?alls?|outils?|outillage|floor sand\\w*|carpet clean\\w*'), 'tools'],
  [w('equipments?|[eé]quipements?|machinery|machinerie|cranes?|grues?|lifts?|nacelles?|excavat\\w*|excavatrices?|forklifts?|chariots? [eé]l[eé]vateurs?|compressors?|compresseurs?|pumps?|pompes?|hoists?|construction|industrial|industriel\\w*|contractors?|concrete|fences?|fencing|cl[oô]tures?|tracteurs?|tractors?|aerial|steel plates?|trench\\w*|bobcat|skid ?steers?|welding|soudure'), 'equipment']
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
/** Below this the map itself is unsure that the place exists. */
const SURE = 0.6;

export function pickRental(p: OverturePlace): SourceElement | null {
  const name = (p.names?.primary ?? '').split(' | ')[0]!.replace(/[\u0000-\u001f<>]/g, ' ').replace(/[\u2013\u2014]/g, '-').replace(/\s+/g, ' ').trim();
  const kind = p.taxonomy?.primary ?? '', a = p.addresses?.[0];
  if (name.length < 3 || (p.operating_status && p.operating_status !== 'open') || OTHER_KIND.test(kind) || OTHER_NAME.test(name.replace(HOME_OK, ' '))) return null;
  const region = regionOf(a?.region, a?.postcode);
  if (!region || (a?.country && a.country !== 'CA')) return null;
  const french = (region === 'QC' && LOUE.test(name)) || LOUE_SURE.test(name);
  const says = (RENTS.test(name) || french) && !NOT_RENTS.test(name);
  const every = [...new Set(BY_NAME.filter(([re]) => re.test(name)).map(([, t]) => t))];
  // "medical equipment" and "video equipment" are not construction equipment
  const plain = /(?<!\p{L})[eé]quip(?:e?ments?)(?!\p{L})/giu, named = every.filter((t) => t !== 'equipment' || every.length < 2 || every.includes('tools') || BY_NAME.at(-1)![0].test(name.replace(plain, ' '))).slice(0, 4);
  const maybe = !says && !RENTAL_KIND.has(kind) && (MAYBE_KIND.test(kind) ? named.some((t) => MAYBE_TAG.has(t) || (t === 'party' && kind === 'party_supply_store')) : named.some((t) => t === 'bouncy' || t === 'photo_booth')) && !TRADE.test(name);
  if (!says && !RENTAL_KIND.has(kind) && !maybe) return null;
  if (!says && kind === 'rental_service' && !named.length) return null;
  const phone = p.phones?.[0], website = ownSite(p.websites) ?? p.websites?.[0], email = p.emails?.[0];
  if (!says && !ownSite(p.websites) && !named.length) return null;
  const tags = named.length ? named : [BY_KIND[kind] ?? 'general'];
  // listed only when the name says it rents and what (or it is a shop of goods), or its category is one item kind and the name agrees
  const kindTag = BY_KIND[kind], alike = (t: string) => t === kindTag || (kindTag === 'equipment' && /^(tools|scaffold|power|climate|container)$/.test(t)) || (kindTag === 'party' && /^(bouncy|linen|photo_booth)$/.test(t)) || (kindTag === 'av' && t === 'camera') || (kindTag === 'bicycle' && t === 'ebike') || (kindTag === 'bin' && t === 'container');
  const agrees = !says && RENTAL_KIND.has(kind) && kind !== 'rental_service' && named.some(alike) && !/\b(sales|vente|supply|supplies)\b/iu.test(name) && !TRADE.test(name);
  const listed = ((says && (named.length > 0 || RENTAL_KIND.has(kind) || (!french && GOODS_KIND.test(kind)))) || agrees) && !DOUBT.test(name) && !(TRADE.test(name) && !named.length) && (p.confidence ?? 0) >= SURE && !!(phone || website);
  const town = (a?.locality ?? '').replace(/\s*\(.*$|\s+(twp|r\.?m\.?|m\.?d\.?|county|mrc|township|regional municipality)\.?$/i, '').trim();
  const out: Record<string, string> = { name: name.slice(0, 120), shop: 'rental', rental: tags.join(';') };
  if (phone) out.phone = phone; if (website) out.website = website; if (email) out.email = email;
  if (a?.freeform) out['addr:street'] = a.freeform; if (town) out['addr:city'] = town;
  return { type: 'overture', id: p.id, lat: p.lat, lon: p.lng, region, listed, tags: out };
}
