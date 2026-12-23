import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickRental, type OverturePlace } from './pick.ts';
import { GTA_BOX, rangesIn, looksWhole } from './places.ts';
import type { FileMetaData } from 'hyparquet';

const place = (name: string, kind: string, more: Partial<OverturePlace> = {}): OverturePlace => ({ id: 'x', confidence: 0.9, names: { primary: name }, taxonomy: { primary: kind }, phones: ['+1 555 010 0100'], lat: 43.7, lng: -79.4, ...more });
const got = (name: string, kind: string, more?: Partial<OverturePlace>) => { const e = pickRental(place(name, kind, more)); return e && `${e.listed ? 'listed' : 'hidden'} ${e.tags.rental}`; };

test('a shop whose name says it rents an item is listed under that item', () => {
  assert.equal(got('Sample Party & Tent Rentals', 'party_supply_store'), 'listed party');
  assert.equal(got('Sample Equipment Rentals', 'clothing_rental'), 'listed equipment');
  assert.equal(got('Sample Rent-All Ltd', 'rental_service'), 'listed tools');
  assert.equal(got('Sample Gown & Tux Rental', 'clothing_store'), 'listed formal_wear');
  assert.equal(got('Sample Rentals', 'hardware_store'), 'listed general');
  assert.equal(got('Sample Audio Visual', 'audiovisual_equipment_rental'), 'listed av');
  assert.equal(pickRental(place('Sample Booths | Photo booth rental', 'photo_booth_rental'))?.tags.name, 'Sample Booths');
});
test('a doubtful place comes in hidden', () => {
  assert.equal(got('Sample Consulting', 'machine_and_tool_rental'), 'hidden equipment');
  assert.equal(got('Rent-A-Sample', 'mover'), 'hidden general');
  assert.equal(got('Sample Party Rentals', 'party_supply_store', { confidence: 0.4 }), 'hidden party');
  assert.equal(got('Sample Party Rentals', 'party_supply_store', { phones: null }), 'hidden party');
  assert.equal(got('Sample Trailer Sales', 'trailer_rental_service'), 'hidden trailer');
});
test('cars, boats, property, offices, share docks and closed shops stay out', () => {
  for (const [n, k] of [['Sample Car Rentals', 'rental_service'], ['Sample Rentals', 'car_rental_service'], ['Sample Yacht Rentals', 'rental_service'], ['Regus Sample', 'rental_service'], ['60 Sample Street West', 'rental_service'],
    ['Sample Apartments for Rent', 'real_estate_service'], ['Sample Bike Share', 'bike_rental'], ['Sample Jet Ski Rentals', 'sport_equipment_rental'], ['Sample Bakery', 'bakery'], ['Sample Event Space Rentals', 'event_venue']] as const) assert.equal(got(n, k), null, n);
  assert.equal(got('Sample Party Rentals', 'party_supply_store', { operating_status: 'permanently_closed' }), null);
});
test('only the file parts that touch the area are read', () => {
  const group = (rows: number, x0: number, x1: number, y0: number, y1: number) => ({ num_rows: BigInt(rows), columns: ([['xmin', x0, x1], ['ymin', y0, y1]] as const).map(([c, a, b]) => ({ meta_data: { path_in_schema: ['bbox', c], statistics: { min_value: a, max_value: b } } })) });
  const meta = { row_groups: [group(10, -100, -90, 43, 44), group(20, -80, -79, 43, 44), group(5, -79.5, -79, 50, 51)] } as unknown as FileMetaData;
  assert.deepEqual(rangesIn(meta, GTA_BOX), [[10, 30]]);
  assert.throws(() => rangesIn({ row_groups: [{ num_rows: 1n, columns: [] }] } as unknown as FileMetaData, GTA_BOX));
});

test('an advert, an island let or a film shop stays hidden', () => {
  assert.equal(got('Trailers for rent', 'trailer_rental_service'), 'hidden trailer');
  assert.equal(got('Sample Island Rentals Inc', 'sport_equipment_rental'), 'hidden general');
  assert.equal(got('Sample Video Rental', 'video_and_video_game_rental'), 'hidden av');
  assert.equal(got('Sample Video Equipment Rentals', 'audiovisual_equipment_rental'), 'listed av');
});

test('a broken release is not imported', () => {
  assert.deepEqual([looksWhole(340, 330), looksWhole(250, 330), looksWhole(240, 330), looksWhole(99, 0), looksWhole(100, 0)], [true, true, false, false, true]);
});
