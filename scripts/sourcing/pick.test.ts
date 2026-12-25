import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickRental, type OverturePlace } from './pick.ts';
import { areasOf, boxOf, looksWhole, townsOf } from './places.ts';

const place = (name: string, kind: string, more: Partial<OverturePlace> = {}): OverturePlace => ({ id: 'x', confidence: 0.9, names: { primary: name }, taxonomy: { primary: kind }, phones: ['+1 555 010 0100'], addresses: [{ region: 'CA-ON', locality: 'Toronto', country: 'CA' }], lat: 43.7, lng: -79.4, ...more });
const got = (name: string, kind: string, more?: Partial<OverturePlace>) => { const e = pickRental(place(name, kind, more)); return e && `${e.listed ? 'listed' : 'hidden'} ${e.tags.rental}`; };

test('a shop whose name says it rents an item is listed under that item', () => {
  assert.equal(got('Sample Party & Tent Rentals', 'party_supply_store'), 'listed party');
  assert.equal(got('Sample Equipment Rentals', 'clothing_rental'), 'listed equipment');
  assert.equal(got('Sample Rent-All Ltd', 'rental_service'), 'listed tools');
  assert.equal(got('Sample Gown & Tux Rental', 'clothing_store'), 'listed formal_wear');
  assert.equal(got('Sample Rentals', 'hardware_store'), 'listed general');
  assert.equal(got('Sample Audio Visual', 'audiovisual_equipment_rental'), 'listed av');
  assert.equal(got('Sample Tent, Table and Audio Rentals', 'rental_service'), 'listed party;av');
  assert.equal(got('Sample Wheelchair Rentals', 'medical_supply_store'), 'listed medical');
  assert.equal(got('Sample Portable Toilet Rentals', 'contractor'), 'listed toilet');
  assert.equal(got('Sample Bouncy Castles', 'party_equipment_rental'), 'listed bouncy');
  assert.equal(pickRental(place('Sample Booths | Photo booth rental', 'photo_booth_rental', { websites: ['https://example-booths.test'] }))?.tags.name, 'Sample Booths');
});
test('a doubtful place comes in hidden', () => {
  assert.equal(got('Sample Consulting', 'machine_and_tool_rental', { websites: ['https://example-tools.test'] }), 'hidden equipment');
  assert.equal(got('Rent-A-Sample', 'mover'), 'hidden general');
  assert.equal(got('Sample Party Rentals', 'party_supply_store', { confidence: 0.4 }), 'hidden party');
  assert.equal(got('Sample Party Rentals', 'party_supply_store', { phones: null }), 'hidden party');
  assert.equal(got('Sample Trailer Sales', 'trailer_rental_service'), 'hidden trailer');
});
test('cars, boats, property, offices, share docks and closed shops stay out', () => {
  for (const [n, k] of [['Sample Car Rentals', 'rental_service'], ['Thrifty Rentals', 'rental_service'], ['Driving Force Rentals', 'rental_service'], ['Sample Rentals', 'car_rental_service'], ['Sample Yacht Rentals', 'rental_service'], ['Regus Sample', 'rental_service'], ['60 Sample Street West', 'rental_service'],
    ['Sample Apartments for Rent', 'real_estate_service'], ['Sample Bike Share', 'bike_rental'], ['Sample Jet Ski Rentals', 'sport_equipment_rental'], ['Sample Bakery', 'bakery'], ['Sample Event Space Rentals', 'event_venue']] as const) assert.equal(got(n, k), null, n);
  assert.equal(got('Sample Party Rentals', 'party_supply_store', { operating_status: 'permanently_closed' }), null);
});
test('an advert, an island let or a film shop stays hidden', () => {
  assert.equal(got('Trailers for rent', 'trailer_rental_service'), 'hidden trailer');
  assert.equal(got('Sample Island Rentals Inc', 'sport_equipment_rental'), 'hidden sport');
  assert.equal(got('Sample Video Rental', 'video_and_video_game_rental'), 'hidden av');
  assert.equal(got('Sample Video Equipment Rentals', 'audiovisual_equipment_rental'), 'listed av');
});

test('a broken release is not imported', () => {
  assert.deepEqual([looksWhole(340, 330), looksWhole(250, 330), looksWhole(240, 330), looksWhole(4, 0)], [true, true, false, true]);
});
test('French names: a rental shop is listed, an address, a flat or a car is not', () => {
  const qc = { addresses: [{ region: 'CA-QC', locality: 'Laval', country: 'CA' }] };
  assert.equal(got("Location d'outils Exemple", 'rental_service', qc), 'listed tools');
  assert.equal(got('Location de chapiteaux Exemple', 'party_supply_store', qc), 'listed party');
  assert.equal(got('Location Exemple Inc', 'shopping', qc), 'hidden general');
  assert.equal(got("Location d'autos Exemple", 'rental_service', qc), null);
  assert.equal(got('Appartements à louer Exemple', 'rental_service', qc), null);
  assert.equal(got('Sample Parcels Access Point location', 'shopping'), null);
  assert.equal(got('Sample Hardware Downtown Location', 'hardware_store'), null);
});
test('a shop that may rent comes in hidden, a shop with no province or another country stays out', () => {
  assert.equal(got('Sample Mobility Centre', 'medical_supply_store'), 'hidden medical');
  assert.equal(got('Sample Costumes', 'costume_store'), 'hidden costume');
  assert.equal(got('Sample Maids Rental', 'rental_service'), null);
  assert.equal(got('Sample Party Rentals', 'party_supply_store', { addresses: [{ region: 'NY', country: 'US' }] }), null);
  assert.equal(got('Sample Party Rentals', 'party_supply_store', { addresses: [] }), null);
});
test('a rental shop the map files wrongly, or with an excluded word in its name, is listed', () => {
  assert.equal(got('Sample Equipment Rentals', 'auto_dealer'), 'listed equipment');
  assert.equal(got('The Rental House Sample', 'machine_and_tool_rental'), 'listed equipment');
  assert.equal(got('Sample Bike & Kayak Rentals', 'bike_store'), 'listed bicycle');
  assert.equal(got('Sample Transport and Trailer Rentals', 'professional_service'), 'listed trailer');
  assert.equal(got('Sample Portable Toilets', 'professional_service'), 'listed toilet');
  assert.equal(got('Sample Photobooth', 'event_photography_service'), 'listed photo_booth');
  assert.equal(got('Sample Rentals', 'automotive_repair', { websites: ['https://example-shop.test'] }), 'hidden general');
  for (const [n, k] of [['Sample Rentals', 'auto_dealer'], ['Sample Kayak Rentals', 'sport_equipment_rental'], ['Sample Travel Trailer Rentals', 'trailer_rental_service'], ['Sample Rentals', 'automotive_repair']] as const) assert.equal(got(n, k), null, n);
});
test('a shop of a trade that often rents comes in hidden, and only with its own website', () => {
  const site = (u: string) => ({ websites: [u] }), own = site('https://example-shop.test/');
  assert.equal(got('Sample Music', 'musical_instrument_store', own), 'hidden music');
  assert.equal(got('Sample Hardware', 'hardware_store', own), 'hidden tools');
  assert.equal(got('Sample Cranes', 'contractor', own), 'hidden equipment');
  for (const u of ['https://www.yp.ca/bus/1', 'https://stores.example-chain.test/1', 'https://example-chain.test/stores/laval', 'https://facebook.com/sample']) assert.equal(got('Sample Music', 'musical_instrument_store', site(u)), null, u);
  assert.equal(got('Sample Music', 'musical_instrument_store'), null);
  assert.equal(got('Sample Music', 'musical_instrument_store', { ...own, confidence: 0.2 }), null);
  for (const [n, k] of [['Sample Music School', 'musical_instrument_store'], ['Sample Roofing', 'contractor'], ['Sample Tool & Die', 'manufacturer'], ['Sample Banquet Events', 'party_and_event_planning'], ['Sample Tools', 'cafe']] as const) assert.equal(got(n, k, own), null, n);
});
test('areas and towns', () => {
  assert.deepEqual(areasOf('on, qc'), ['ON', 'QC']); assert.equal(areasOf('all').length, 13); assert.throws(() => areasOf('ON,ZZ'), /no such area/);
  assert.deepEqual(boxOf(['PE', 'NS']), { west: -66.5, south: 43.3, east: -59.6, north: 47.1 });
  const at = (id: string, city: string, lat: number) => pickRental(place(`Sample ${id} Party Rentals`, 'party_supply_store', { id, lat, addresses: [{ region: 'CA-QC', locality: city, country: 'CA' }] }))!;
  assert.deepEqual(townsOf([at('a', 'QUEBEC', 46.8), at('b', 'Québec', 46.9), at('c', 'Quebec', 47), at('d', 'Sample Twp', 48)]), [{ name: 'Québec', region: 'QC', lat: 46.9, lng: -79.4, shops: 3 }, { name: 'Sample', region: 'QC', lat: 48, lng: -79.4, shops: 1 }]);
});
test('a website that hides another host behind an @ is not taken in, the shop is', () => {
  const site = (u: string) => pickRental(place('Sample Equipment Rentals', 'rental_service', { websites: [u] }))?.tags.website;
  for (const u of ['https://pine-rentals.example.test:x@evil.example.test/', 'https://evil.example.test\\@pine-rentals.example.test/', 'https://facebook.com@evil.example.test/']) assert.equal(site(u), undefined, u);
  assert.equal(site('https://www.facebook.com/sample'), 'https://www.facebook.com/sample');
});
