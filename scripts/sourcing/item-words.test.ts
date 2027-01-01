import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanName, isChrome, isThing, tagOf } from './item-words.ts';

// what the reader keeps of a name on a shop's page, or null when it is not a thing to rent (REQ-118)
const read = (raw: string, kinds: string[] = []): string | null => { const t = cleanName(raw); return t && isThing(t, kinds) && !(tagOf(t, kinds) === null && isChrome(t)) ? t : null; };
const refused = (names: string[]) => { for (const n of names) assert.equal(read(n), null, n); };

test('good names stay as they are', () => {
  for (const n of ['Wheelchair', 'Generator', 'Chair', 'Needle scaler', 'Honda EU2200i', 'Honda water pump', 'Shure SM58', 'Bottle jack', 'Belt sander', 'Oil filled heater', 'Seed spreader', 'Office chair', 'Home gym', 'Cabin tent', 'Adult ski package', 'Obstacle course', 'Hot dog roller', 'Cotton Candy Machine', 'T-shirt cannon',
    'Edison bulb string lights', 'Hand sanitizer dispenser', 'Ivory Table Runner', 'Dusty Rose Napkin', 'White Linen Napkin', 'Round tables', 'Wine glasses', 'Champagne tower', 'Welcome sign', 'Black light', 'Light stand', 'Sound system', 'Portable bar', 'Quad cane', 'Santa suit', 'Masquerade mask', 'V-mount battery', 'Battery charger', '14 Yard Bin', 'PS5', 'iPad Pro',
    'Marteau piqueur', 'Machine à barbe à papa', 'Batterie électronique', 'Coupe à vin', 'Masque de soudure', "Bonbonne d'hélium", 'Lève-personne', 'Poussette double']) assert.equal(read(n), n);
});
test('a word that says nothing, a whole category and a heading are not items', () => {
  refused(['Bin', 'Large bin', 'Gear', 'Machine', 'Party set', 'Gear on our shelves', 'Wedding Rental Packages', 'Gold Package', 'Spring Collection', 'Our Tents', 'Shop all tables', 'All tents', 'Tents', 'Tables & Chairs', 'Wedding Linens', 'Power Tools', 'Tents for every occasion', 'Why rent from us', 'Tents are available in many sizes', 'Size chart', '3 Hours', 'Forfaits mariage', 'Tables et chaises', 'Toutes nos tentes', 'Vélos à vendre']);
});
test('a colour, a pattern or a first name alone is not an item', () => {
  refused(['Kimchi', 'Aimee', 'Ivory', 'Dusty Rose', 'Dusty Rose Satin', 'Buffalo Plaid', 'Hunter Green', 'Aimee Dusty Rose', 'Lavender', 'Rose poudré']);
});
test('goods that are sold, used up or worn are not items', () => {
  refused(['Breast milk collector', 'Nursing pads', 'Beanie - Black', 'Logo T-shirt', 'Stickers', 'Water Bottle 500ml', 'Socks (pair)', 'Gift set', 'Books', 'Hand cream', 'Face masks', 'AA batteries', 'Light bulb', 'Vinyl tubing 10 ft', 'Replacement hose', 'Grass seed', 'Fog juice', 'Box of nails', 'Granola bar', 'Chandail', "Bouteille d'eau", 'Savon à mains', "Coussinets d'allaitement", 'Pièces de rechange']);
});
test('rides and cars of a limousine company are not items', () => {
  refused(['Airport transfer', 'Hourly service', 'Night out package', 'Mercedes Sprinter', 'Lincoln Navigator', 'Ford Transit', 'Dodge Charger', 'Honda', 'Honda HR-V', '14 passenger', 'Navette aéroport']);
});
test('"indoor / light commercial" of an inflatables shop is not a lamp', () => {
  assert.deepEqual([read('Indoor Light'), read('Indoor Light', ['bouncy', 'party']), read('Light Commercial / Indoor', ['bouncy'])], [null, null, null]);
  assert.deepEqual([tagOf('Indoor Light', ['bouncy']), tagOf('Indoor Light', ['av']), read('Indoor Light', ['av'])], [null, 'av', 'Indoor Light']);
});
test('a word with two meanings is a tool only in a shop that rents tools', () => {
  assert.deepEqual([tagOf('Red Diamond', ['formalwear']), tagOf('Laser Cube 1.2W', ['av']), tagOf('Impact light stand', ['camera'])].includes('tools'), false);
  assert.deepEqual([tagOf('Laser level', ['party']), tagOf('Diamond core drill', ['tools']), tagOf('Impact driver', ['tools']), tagOf('Pipe clamp', ['tools'])], ['tools', 'tools', 'tools', 'tools']);
  refused(['Adjustable power levels - Yes']);
});
test('codes, prices, notices, open ends and shouting are taken off', () => {
  const want: Record<string, string> = { 'Bike for': 'Bike', 'Rent a Scissor Lift': 'Scissor Lift', 'Rental of Folding Chairs - White': 'Folding Chairs - White', 'NEW! Round Table': 'Round Table', 'Folding Table (copy)': 'Folding Table', 'Tent Rental - 20x40': 'Tent 20x40', 'SKU: TB-102 Folding Table': 'Folding Table', '10045 - Folding Chair': 'Folding Chair', 'Folding Chair $2.50 each': 'Folding Chair',
    'Projector $45-$60 / day + tax': 'Projector', 'Scissor lift - SOLD OUT': 'Scissor lift', 'Folding Chair Folding Chair': 'Folding Chair', 'STIHL TS420 CUT-OFF SAW': 'Stihl TS420 cut-off saw', 'FOLDING Table (White)': 'Folding Table (White)', 'Heavy duty folding table whi...': 'Heavy duty folding table', 'Drill<br': 'Drill', "Location d'une chaise haute": 'Chaise haute', 'À louer : tondeuse': 'Tondeuse', 'Tente 10x20 à louer': 'Tente 10x20', 'Perceuse 25 $ par jour': 'Perceuse' };
  for (const [raw, t] of Object.entries(want)) assert.equal(read(raw), t, raw);
  for (const n of ['10x10', "20' x 40'", '120 inch', 'TBL60RD', '(copy)', 'Sold out', '$45/day']) assert.equal(cleanName(n), null, n);
});
test('a hostile name is read in time', () => {
  const at = Date.now();
  for (const p of ['a ', 'chair ', '9', '$1 - ', '(', '<', '- ', 'A-1', 'rental ', '[a_', ' ', '#1 ', 'sku: ', 'new ']) { cleanName(p.repeat(200_000)); const s = p.repeat(400); isThing(s); tagOf(s); isChrome(s); }
  assert.ok(Date.now() - at < 3000, `${Date.now() - at} ms`);
});
test('a table runner, a bakery mixer and a podium are not camera gear', () => {
  const shop = ['av', 'party'];
  assert.deepEqual(['Blush Pink and Light Blue Floral Runner', 'Variable Speed Spiral Floor Mixer 52 Qt', 'Acrylic Podium', 'Wooden Easel Sign Stand', 'Yamaha 6 Channel Mixer', 'Light Stand', 'Megaphone'].map((n) => tagOf(n, shop)),
    ['linen', 'kitchen', 'party', 'party', 'av', 'av', 'av']);
});
