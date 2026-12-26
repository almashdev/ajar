import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { DRAWN, FALL } from './drawn.ts';
import { examplePhoto, photoCredits, type ExampleEntry } from './match.ts';

const row = (title: string, tag: string | null = null, category_id = 'tools', id = '11111111-1111-4111-8111-111111111111') => ({ id, title, tag, category_id });
const kind = (title: string, tag: string | null = null, cat = 'tools') => examplePhoto(row(title, tag, cat), [])?.src.replace(/^.*\/|-\d\.svg$/g, '');
const root = new URL('../../../', import.meta.url);

test('the words of the name choose the drawing: the thing itself, not what it is for', () => {
  for (const [name, want] of Object.entries({
    '6 ft folding table': 'folding-table', 'White resin folding chairs': 'chair', 'Bouncy castle with slide': 'bouncy-castle', 'Folding table with 8 chairs': 'folding-table', 'Tent heater, 80,000 BTU': 'space-heater',
    '20x40 frame tent': 'party-tent', '4 person tent': 'camping-tent', 'Pool table': 'pool-table', 'Projector screen 100"': 'screen', 'Mini excavator 1.5 ton': 'excavator', 'Chain saw 18 in': 'chainsaw', '14" concrete saw': 'saw',
    'Skid steer trailer': 'trailer', 'Electric bike': 'ebike', '24-70mm lens': 'lens', 'Chaise pliante blanche': 'chair', 'Scie à chaîne 16 po': 'chainsaw', 'Location de tente 10x10': 'party-tent', 'Cotton candy machine': 'cotton-candy',
    'Guitar amp': 'amplifier', 'Drum kit': 'drums', 'Dumpster bin 14 yard': 'dumpster', 'Baby grand piano': 'piano', 'Wheelchair ramp': 'ramp', 'Snow blower': 'snow-blower', 'Champagne glasses': 'glassware', 'Moving boxes': 'moving-boxes'
  })) assert.equal(kind(name), want, name);
});
test('a name that says nothing falls back to its kind, then its category; every kind and category has a picture', () => {
  assert.equal(kind('Model 3000', 'climate', 'equipment-hire'), 'fan');
  assert.equal(kind('Model 3000', null, 'music-gear'), 'guitar');
  assert.equal(examplePhoto(row('Model 3000', null, 'no-such-category'), []), null);
  for (const k of Object.values(FALL)) assert.ok(k in DRAWN, k);
});
test('a photo of the library beats a drawing; the id chooses among several and always the same', () => {
  const lib: ExampleEntry[] = [{ kind: 'drill', files: [1, 2, 3].map((n) => ({ file: `examples/drill/${n}.webp`, source: 'https://photos.example.test/1', licence: 'CC0', author: 'A. Sample' })) }];
  const one = examplePhoto(row('Cordless drill'), lib)!;
  assert.match(one.src, /^\/examples\/drill\/\d\.webp$/); assert.equal(one.small, one.src.replace('.webp', '-s.webp'));
  assert.deepEqual(one.credit, { text: 'A. Sample, CC0', url: 'https://photos.example.test/1' });
  assert.deepEqual(examplePhoto(row('Cordless drill'), lib), one);
  assert.equal(new Set(Array.from({ length: 40 }, (_, i) => examplePhoto(row('Cordless drill', null, 'tools', `item-${i}`), lib)!.src)).size, 3);
  assert.match(examplePhoto(row('Trumpet', null, 'music-gear'), lib)!.src, /drawn\/trumpet/);
});
test('a library with a few kinds never puts its photo on another thing, and a new kind brings its words', () => {
  const file = (kind: string) => [{ file: `${kind}/1.webp`, source: 'https://photos.example.test/2', licence: 'CC BY 4.0', author: 'B. Sample' }];
  const lib: ExampleEntry[] = [{ kind: 'chair', files: file('chair') }, { kind: 'party-tent', files: file('party-tent') }, { kind: 'canoe', words: ['canoe', 'canot'], files: file('canoe') }];
  const src = (title: string, tag: string | null = null) => examplePhoto(row(title, tag), lib)!.src;
  assert.match(src('Folding table with 8 chairs'), /drawn\/folding-table/); assert.match(src('Tent heater'), /drawn\/space-heater/); assert.match(src('Kayak'), /drawn\/kayak/);
  assert.equal(src('White folding chair'), '/examples/chair/1.webp'); assert.equal(src('Canoe, 16 ft'), '/examples/canoe/1.webp');
  assert.deepEqual(photoCredits(lib)[2], { kind: 'canoe', small: '/examples/canoe/1-s.webp', author: 'B. Sample', licence: 'CC BY 4.0', source: 'https://photos.example.test/2' });
});
test('the library gives a canoe a canoe and a kayak a kayak', () => {
  assert.match(examplePhoto(row('Canoe, 16 ft'))!.src, /^\/examples\/canoe\//); assert.match(examplePhoto(row('Sea kayak'))!.src, /^\/examples\/kayak\//);
});
test('every photo of the library is free to use: CC0, public domain or CC BY, with its author and its Commons page', () => {
  for (const c of photoCredits()) {
    assert.match(c.licence, /^(CC0( 1\.0)?|Public domain|CC BY \d\.\d)$/, c.small); assert.ok(c.author, c.small); assert.match(c.source ?? '', /^https:\/\/commons\.wikimedia\.org\/wiki\/File:/, c.small);
  }
});
test('a cart never gets the wheelbarrow, a wheelbarrow does', () => {
  const of = (title: string, id: string) => examplePhoto({ id, title, tag: null, category_id: 'tools' })!.alt;
  for (const id of ['a', 'b', 'c', 'd']) { assert.match(of('Film tools collapsible film cart', id), /hand truck/); assert.match(of('Wheelbarrow, 6 cubic feet', id), /wheelbarrow/); }
});
test('a sign gets a sign, never crowd barriers', () => {
  const src = (title: string) => examplePhoto(row(title))!.src;
  for (const t of ['Mr & Mrs Neon Sign', 'Love neon letters', 'LED sign']) assert.match(src(t), /neon-sign/, t);
  for (const [t, kind] of [['Drum Mulcher', 'skid-steer'], ['Pad foot packer', 'roller'], ['Suspension fork', 'bicycle'], ['Range Rover Sport', 'car']] as const) assert.match(src(t), new RegExp(`/${kind}`), t);
  for (const t of ['Wedding welcome sign', 'A frame sign', 'Traffic sign', 'Sign holder']) assert.match(src(t), /drawn\/sign-/, t);
  assert.match(src('Crowd control barrier'), /stanchion/);
});
test('every picture named is in the repository', () => {
  for (const k of Object.keys(DRAWN)) for (const n of [1, 2, 3]) for (const x of ['svg', 'webp']) assert.ok(existsSync(new URL(`public/examples/drawn/${k}-${n}.${x}`, root)), `${k}-${n}.${x}`);
  for (const e of JSON.parse(readFileSync(new URL('data/examples.json', root), 'utf8')) as ExampleEntry[]) e.files.forEach((_, i) => {
    const p = examplePhoto({ id: 'x', title: '', tag: e.kind, category_id: '' }, [{ ...e, files: [e.files[i]!] }])!;
    for (const f of [p.src, p.small]) assert.ok(existsSync(new URL(`public${f}`, root)), f);
  });
});
