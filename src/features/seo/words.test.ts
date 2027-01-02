import assert from 'node:assert/strict';
import { test } from 'node:test';
import { article, label, mid, plural, words } from './words.ts';
import { cityOf, heritageAhead, hoursOf, lightOf, longWeekends, monthRun, placeCards } from './place-cards.ts';
import { draftFaults, draftPrompt, parseDraft, reasonText, type RefreshOne } from './refresh.ts';
import { itemPagesQuery, stateLine } from './item-pages.ts';

test('a name takes the right article', () => {
  for (const [n, a] of [['extension ladder', 'an extension ladder'], ['Air Compressor', 'an air compressor'], ['DSLR camera', 'a DSLR camera'], ['Trekking poles', 'trekking poles'], ['LED light', 'an LED light'], ['UV Lamp', 'a UV lamp'], ['Ukulele', 'a ukulele'], ['hourglass', 'an hourglass'], ['utility trailer', 'a utility trailer'],
    ['umbrella', 'an umbrella'], ['MP3 player', 'an MP3 player'], ['RV', 'an RV'], ['Dress', 'a dress'], ['Compass', 'a compass'], ['Camping Equipment', 'camping equipment'], ['Bagpipes', 'bagpipes'], ['8-channel mixer', 'an 8-channel mixer'], ['Fishing Maps & Charts', 'fishing maps and charts']] as const) assert.equal(words(n).a, a);
  assert.equal(words('Dune', 'book').a, 'a copy of Dune');
  assert.equal(words('Canon EOS 5D', 'model').a, 'a Canon EOS 5D');
  assert.equal(article('one-man tent'), 'a');
});
test('capitals stay where English keeps them', () => {
  assert.equal(mid('French Horn'), 'French horn'); assert.equal(mid('Phillips Screwdriver'), 'Phillips screwdriver'); assert.equal(mid('Sit-On-Top Kayak'), 'sit-on-top kayak'); assert.equal(mid('C-Arm'), 'C-arm');
  assert.equal(label('Air Compressor'), 'Air compressor'); assert.equal(label('Fishing Maps & Charts'), 'Fishing maps & charts');
});
test('one or many', () => {
  assert.equal(plural('Trekking poles'), true); assert.equal(plural('Kids table'), false); assert.equal(plural('Canvas'), false); assert.equal(words('Skis').it, 'them'); assert.equal(words('Tent for boats').it, 'it');
});

const now = new Date('2026-12-24T12:00:00Z');
test('long weekends come from the public holidays on a Friday or a Monday', () => {
  const w = longWeekends(now, 4);
  assert.deepEqual(w.map((x) => x.name), ['Christmas Day', 'New Year\'s Day', 'Family Day', 'Good Friday']);
  assert.equal(w[2]!.from.toISOString().slice(0, 10), '2027-02-13'); assert.equal(w[2]!.to.toISOString().slice(0, 10), '2027-02-15');
});
test('months read as one run round the year', () => {
  assert.equal(monthRun([0, 1, 2, 11]), 'December to March'); assert.equal(monthRun([5, 6, 7]), 'June to August'); assert.equal(monthRun([6]), 'July'); assert.equal(monthRun([1, 6]), null); assert.equal(monthRun([]), null);
});
test('a place card shows only where it helps a decision, and always with its source', () => {
  const tor = { slug: 'canada-ontario-toronto', name: 'Toronto', kind: 'city' };
  const ids = (category: string, side: 'rent' | 'own', seasons: string[] = []) => placeCards(tor, { side, category, seasons, now }).sections.map((s) => s.id);
  assert.deepEqual(ids('tools', 'rent'), ['noise']);
  assert.deepEqual(ids('outdoor-camping', 'rent', ['summer']), ['long-weekends', 'season']);
  assert.deepEqual(ids('books-media', 'rent'), []);
  assert.ok(ids('tools', 'own').includes('homes'));
  const all = placeCards(tor, { side: 'own', now });
  assert.ok(all.sources.length >= 3 && all.sources.every((s) => s.name && s.url.startsWith('https://')));
  assert.doesNotMatch(JSON.stringify(all.sections), /\d ?(am|pm|a\.m\.|p\.m\.)/i); // the kit has no by-law hours, so none is shown
});
test('winter gear shows the cold months, summer gear the warm ones, and an unknown place nothing', () => {
  const s = (seasons: string[]) => placeCards({ slug: 'canada-ontario-toronto', name: 'Toronto' }, { side: 'rent', category: 'sports', seasons, now }).sections.find((x) => x.id === 'season')!.stats!.map((x) => x.value);
  assert.deepEqual(s(['winter']), ['Dec to Feb', '122']); assert.deepEqual(s(['summer']), ['Jun to Sep']);
  assert.deepEqual(placeCards({ slug: 'france-ile-de-france', name: 'Ile-de-France' }, { side: 'rent', now }).sections, []);
});

const one: RefreshOne = { id: '1', path: '/blog/x', reason: 'stale', status: 'queued', clicks: 9, impressions: 100, position: 6, queries: [{ query: 'rent a tent' }], draft: null, draft_by: null, drafted_at: null, changed_at: '2026-01-01',
  now: { title: 'Renting a tent', body: `The fee is 10 percent. Read [how it works](/how-it-works). ${'Check the poles and the pegs before you leave. '.repeat(5)}`, meta_title: 'Renting a tent for the first time', meta_description: 'What to check when you rent a tent from a neighbour, from poles to pegs, and how to bring it back.' }, facts: { 'Lister commission percent': 12 }, categories: ['Tools', 'Sports'] };
test('a draft may only use figures and links that are already there', () => {
  assert.deepEqual(draftFaults(one, { ...one.now, body: one.now.body.replace('10 percent', '12 percent') }), []);
  assert.match(draftFaults(one, { ...one.now, body: `${one.now.body} 94 percent of renters agree.` }).join(), /94/);
  assert.match(draftFaults(one, { ...one.now, body: `${one.now.body} [Buy](https://example.com)` }).join(), /link/);
  assert.match(draftFaults(one, { ...one.now, body: `${one.now.body} Dry it \u2014 always.` }).join(), /dash/);
  assert.match(draftFaults(one, { ...one.now, meta_title: 'Short' }).join(), /search title/);
});
test('the prompt carries the reason, the facts and the text; the answer is read strictly', () => {
  const p = draftPrompt(one); assert.match(p.user, /not changed for 180 days/); assert.match(p.user, /commission percent: 12/); assert.match(p.user, /Tools, Sports/);
  assert.equal(parseDraft('not json'), null); assert.equal(parseDraft('{"title":"x"}'), null);
  assert.deepEqual(parseDraft('```json\n{"title":" T ","body":"B","meta_title":"M","meta_description":"D"}\n```'), { title: 'T', body: 'B', meta_title: 'M', meta_description: 'D' });
  assert.equal(reasonText('staff'), 'Added by a person');
});
test('the staff screen reads only safe values from its address', () => {
  const g = (o: Record<string, string>) => itemPagesQuery((k) => o[k]);
  assert.deepEqual(g({ state: 'x', category: 'a b', page: '-4', slug: '../x' }), { q: '', category: '', state: 'shown', reason: '', page: 1, slug: '' });
  assert.equal(g({ reason: 'weapon' }).state, 'hidden');
  assert.equal(stateLine({ hidden_reason: 'weapon', popular: true, popular_sort: 1 }), 'Hidden: weapon or ammunition');
});
test('an item nobody lists asks for a request, and never says it is there', async () => {
  const { itemAnswer } = await import('./copy.ts');
  const none = itemAnswer({ w: words('Acoustic guitar'), dayCents: null, buyCents: null, breakEven: null, count: 0, minCents: null, where: 'on Ajar', category: 'music gear' });
  assert.match(none, /^Looking for an acoustic guitar to rent\?/); assert.match(none, /Ask for one/); assert.doesNotMatch(none, /You can rent/);
  const shops = itemAnswer({ w: words('Cordless drill'), dayCents: null, buyCents: null, breakEven: null, count: 0, shops: 12, minCents: null, where: 'on Ajar', category: 'tools' });
  assert.match(shops, /^You can rent a cordless drill/); assert.match(shops, /12 from rental shops are/); assert.doesNotMatch(shops, /yet/);
});
test('daylight: the length everywhere, a clock time only where the kit has the right clock', () => {
  const tor = lightOf({ slug: 'canada-ontario-toronto', lat: 43.7, lng: -79.4 }, 2027, 5)!, van = lightOf({ slug: 'canada-british-columbia-vancouver', lat: 49.25, lng: -123.12 }, 2027, 0)!;
  assert.equal(tor.set, '9:00 pm'); assert.ok(Math.abs(tor.minutes - 926) < 5, hoursOf(tor.minutes));
  assert.equal(van.set, null); assert.ok(van.minutes > 500 && van.minutes < 535);
  assert.equal(lightOf({ slug: 'canada-ontario-kenora', lat: 49.8, lng: -94.5 }, 2027, 5)!.set, null);
  const card = (side: 'rent' | 'own', category: string) => placeCards({ slug: 'canada-ontario-toronto', name: 'Toronto', lat: 43.7, lng: -79.4 }, { side, category, now }).sections.map((s) => s.id);
  assert.ok(card('rent', 'cameras-electronics').includes('light')); assert.ok(!card('own', 'cameras-electronics').includes('light'));
});
test('a card for who could rent it, and the heritage months from this one on', () => {
  const kids = placeCards({ slug: 'canada-ontario-toronto', name: 'Toronto' }, { side: 'own', category: 'games-toys', now }).sections.find((s) => s.id === 'people')!;
  assert.match(JSON.stringify(kids), /2,794,356.*15%.*under 15/);
  assert.deepEqual(heritageAhead(now, 2).map((x) => x.when), ['January', 'February']);
  assert.equal(cityOf('canada-ontario-toronto-leslieville'), 'canada-ontario-toronto'); assert.equal(cityOf('canada-ontario-toronto'), null);
  assert.ok(placeCards({ slug: 'canada-ontario', name: 'Ontario' }, { side: 'rent', now }).sections.some((s) => s.id === 'long-weekends'));
});
