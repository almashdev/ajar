// Which Overture Maps places are rental businesses, and what they rent (REQ-030, platform REQ-105). The answer has the
// shape of a map answer, so the one importer (app.source_import) reads both sources. A place that is clearly something
// else (cars, boats, property, offices) is left out. A place that might be one comes in hidden: staff see the count,
// visitors never see it.
export interface OverturePlace {
  id: string; confidence: number | null; operating_status?: string | null;
  names: { primary?: string | null } | null; taxonomy: { primary?: string | null; hierarchy?: string[] | null } | null;
  websites?: string[] | null; phones?: string[] | null; emails?: string[] | null;
  addresses?: Array<{ freeform?: string | null; locality?: string | null; country?: string | null }> | null;
  lat: number; lng: number;
}
export interface SourceElement { type: 'overture'; id: string; lat: number; lon: number; listed: boolean; tags: Record<string, string> }

// cars and boats have their own sites in the Toronto area; homes, desks, parking and storage are not items to rent
const OTHER_NAME = /\b(cars?|autos?|automobiles?|automotive|trucks?|trucking|vans?|vehicles?|limos?|limousines?|u-?haul|rvs?|motorhomes?|motor(cycle|bike|sport)s?|boats?|yachts?|marinas?|canoes?|kayaks?|apartments?|condos?|condominiums?|propert(y|ies)|homes?|houses?|housing|villas?|realty|real estate|realtors?|cottages?|chalets?|suites?|rooms?|offices?|regus|workspaces?|co-?working|storage|parking|leasing|tenants?|landlords?|short[- ]?terms?|jet[- ]?skis?|sea-?doos?|polaris|buses|bus|bixi|penske|ryder|hertz|avis|sixt|enterprise|discount|airbnb|vacations?|residen\w+|towers?|plaza|studios?|halls?|venues?|spaces?|basements?|insurance|mortgages?|scooter share|(bike|cycle|scooter)[ -]?shar\w*)\b/i;
const OTHER_KIND = /car_rental|truck_rental|rv_rental|motorcycle|boat|canoe|jet_ski|holiday_rental|real_estate|property_manage|apartment|condominium|insurance|travel|hotel|storage|parking|auto_|automotive|vehicle|limo|bus_rental|housing|landlord|office_space|coworking|taxi|government|historic|school|church|worship/;
const RENTS = /\b(rentals?|rent|rents|rent-?alls?)\b/i;
const NOT_RENTS = /\b(for rent|to rent|rent (control|assist\w*|bank)|rental (assist\w*|board|units?|policy|spaces?|management))\b/i;

// what the name says it rents, the first match wins
const BY_NAME: Array<[RegExp, string]> = [
  [/photo ?booth|photobooth/i, 'photo_booth'],
  [/\b(tuxedos?|tux|formal ?wear|gowns?|dress(es)?|suits?)\b/i, 'formal_wear'], [/\bcostumes?\b/i, 'costume'],
  [/\b(party|parties|events?|tents?|weddings?|chairs?|tables?|tableware|linens?|bounc\w*|inflatables?|decor)\b/i, 'party'],
  [/\b(audio|video|visual|av|a\/v|sound|lighting|lights?|projectors?|stag(e|ing)|led|cameras?|cine\w*|film|lens(es)?|grip)\b/i, 'av'],
  [/\b(e-?bikes?|e-?rentals)\b/i, 'ebike'], [/\b(bikes?|bicycles?|cycles?)\b/i, 'bicycle'],
  [/\b(skis?|snowboards?)\b/i, 'ski'], [/\btrailers?\b/i, 'trailer'],
  [/\b(bins?|dumpsters?|disposal)\b/i, 'bin'], [/\bfurniture\b/i, 'furniture'],
  [/\b(tools?|rent-?alls?)\b/i, 'tools'],
  [/\b(equipment|machinery|scaffold\w*|cranes?|lifts?|excavat\w*|forklifts?|generators?|compressors?|pumps?|power|hvac|heaters?|construction|industrial)\b/i, 'equipment']
];
// what the map's own category says it rents
const BY_KIND: Record<string, string> = {
  party_equipment_rental: 'party', bounce_house_rental: 'party', party_supply_store: 'party', photo_booth_rental: 'photo_booth', audiovisual_equipment_rental: 'av',
  bike_rental: 'bicycle', clothing_rental: 'formal_wear', costume_store: 'costume', furniture_rental_service: 'furniture', trailer_rental_service: 'trailer',
  dumpster_rental: 'bin', machine_and_tool_rental: 'equipment', rental_service: 'general', sport_equipment_rental: 'general', video_and_video_game_rental: 'general'
};
const RENTAL_KIND = new Set(Object.keys(BY_KIND).filter((k) => /rental/.test(k)));
// shops of goods, where "X Rentals" with no item in the name is still a rental shop (at a mover or an adviser it is not)
const GOODS_KIND = /^(party_supply_store|furniture_store|electronics_store|appliance_store|building_supply_store|hardware_store|industrial_equipment_manufacturer|camera_and_photography_store|sporting_goods_store|outdoor_store|medical_supply_store|b2b_hospital_equipment_and_supplies|b2b_surgical_appliances_and_supplies|b2b_audio_visual_production)$/;
// says it rents, but reads as an advert, a home on an island or a film shop: kept hidden
const DOUBT = /\b(for rent|to rent|ads?|island rentals?|video rentals?)\b/i;
/** Below this the map itself is unsure that the place exists. */
const SURE = 0.7;

export function pickRental(p: OverturePlace): SourceElement | null {
  const name = (p.names?.primary ?? '').split(' | ')[0]!.replace(/\s+/g, ' ').trim();
  const kind = p.taxonomy?.primary ?? '';
  const says = RENTS.test(name) && !NOT_RENTS.test(name);
  if (!name || !(says || RENTAL_KIND.has(kind)) || OTHER_KIND.test(kind) || OTHER_NAME.test(name)) return null;
  if (p.operating_status && p.operating_status !== 'open') return null;
  const tag = BY_NAME.find(([re]) => re.test(name))?.[1];
  const phone = p.phones?.[0]; const website = p.websites?.[0]; const email = p.emails?.[0]; const a = p.addresses?.[0];
  // listed only when the name says it rents and what (or it is a shop of goods), or its category is one item kind and the name agrees
  const agrees = !!tag && !/\bsales\b/i.test(name) && RENTAL_KIND.has(kind) && kind !== 'rental_service' && (tag === BY_KIND[kind] || (tag === 'tools' && BY_KIND[kind] === 'equipment'));
  if (!says && kind === 'rental_service' && !tag) return null;
  const listed = ((says && (!!tag || RENTAL_KIND.has(kind) || GOODS_KIND.test(kind))) || agrees) && !DOUBT.test(name) && (p.confidence ?? 0) >= SURE && !!(phone || website);
  const tags: Record<string, string> = { name: name.slice(0, 120), shop: 'rental', rental: tag ?? (says ? 'general' : BY_KIND[kind] ?? 'general') };
  if (phone) tags.phone = phone; if (website) tags.website = website; if (email) tags.email = email;
  if (a?.freeform) tags['addr:street'] = a.freeform; if (a?.locality) tags['addr:city'] = a.locality;
  return { type: 'overture', id: p.id, lat: p.lat, lon: p.lng, listed, tags };
}
