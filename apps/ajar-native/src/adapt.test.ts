import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Block } from '@almash/kit/native-app/view';
import { across, adaptBlocks, addMonths, dayOff, dayText, monthGrid, once, pageOf, readDay } from './adapt.ts';
import { alertPath, appPath } from './alerts.ts';
import { isTab, portalsFor } from './portals.ts';

const keys = (b: Block[]) => adaptBlocks(b).map((x) => (x.t === 'custom' ? x.key : x.t));
test('photos in a row become one gallery, listing cards one grid', () => {
  const img = { t: 'image', src: 'a', alt: 'b' } as const;
  assert.deepEqual(keys([img, img, { t: 'p', text: 'x' }, img]), ['gallery', 'p', 'image']);
  const card = (n: string): Block => ({ t: 'card', to: `/listing/${n}`, blocks: [img, { t: 'h3', text: n }, { t: 'p', text: '$5 a day' }] });
  assert.deepEqual(keys([card('a'), card('b')]), ['cards']);
  assert.deepEqual(keys([{ t: 'card', to: '/x', blocks: [{ t: 'h3', text: 'No picture' }] }]), ['card']);
  assert.deepEqual(keys([{ t: 'card', to: '/x', blocks: [img, { t: 'button', label: 'Go', to: '/y' }] }]), ['card'], 'a card with its own button stays a card');
});
test('the next page of a feed gives its cards and where the one after it is', () => {
  const card = { to: '/request/1', title: 'Tent', price: '$45', unit: 'a day', lines: ['Mississauga, 12 km'] }, page = (next?: string): Block[] => [{ t: 'quiet', text: 'x' }, { t: 'custom', key: 'cards', props: { cards: [card], ...(next ? { next } : {}) } }];
  assert.deepEqual(pageOf({ title: 'a', blocks: page('/rent?page=3') }), { cards: [card], next: '/rent?page=3' });
  assert.equal(pageOf({ title: 'a', blocks: page() }).next, undefined, 'the last page ends the feed');
  assert.deepEqual(pageOf({ title: 'a', blocks: [{ t: 'quiet', text: 'That is everything here.' }] }), { cards: [] });
  assert.equal(once([card, { ...card }, { ...card, to: '/request/2' }]).length, 2);
});
test('forms, lists and wide tables use the phone parts, also inside a card, and keep their anchor', () => {
  const form: Block = { t: 'form', id: 'f', fields: [{ id: 'd', kind: 'date', label: 'Day' }], submit: { act: 'a', label: 'Go' } };
  assert.deepEqual(keys([form, { t: 'list', items: [] }, { t: 'table', head: ['a', 'b'], rows: [] }, { t: 'table', head: ['a', 'b', 'c', 'd'], rows: [] }]), ['form', 'rows', 'table', 'records']);
  const inside = adaptBlocks([{ t: 'panel', id: 'here', blocks: [form] }])[0] as Extract<Block, { t: 'panel' }>;
  assert.equal(inside.id, 'here');
  assert.equal(inside.blocks[0]!.t, 'custom');
  assert.deepEqual(keys([{ ...form, fields: [{ id: 'x', kind: 'file', label: 'PDF', accept: 'application/pdf', maxBytes: 9 }] } as Block]), ['form'], 'the kit draws a form with a file');
  assert.equal(adaptBlocks([{ ...form, fields: [{ id: 'x', kind: 'file', label: 'PDF', accept: 'application/pdf', maxBytes: 9 }] } as Block])[0]!.t, 'form');
});
test('large text puts fewer cards side by side', () => {
  assert.deepEqual([1, 1.3, 2].map((f) => across('compact', 375, f)), [2, 1, 1]);
  assert.deepEqual([1, 1.3, 2].map((f) => across('medium', 700, f)), [3, 2, 1]);
  assert.deepEqual([1, 1.2, 2].map((f) => across('expanded', 1100, f)), [5, 5, 3]);
  assert.equal(across('medium', 1024), 4);
  assert.equal(across('compact', 320), 1);
});
test('the calendar knows its months', () => {
  assert.deepEqual(monthGrid(2027, 2).flat().filter(Boolean).length, 28);
  assert.equal(monthGrid(2027, 1)[0]!.indexOf(1), 5, 'January 1 2027 is a Friday');
  assert.deepEqual(addMonths(2026, 12, 1), { y: 2027, m: 1 });
  assert.deepEqual(addMonths(2027, 1, -1), { y: 2026, m: 12 });
  assert.equal(readDay('2027-02-30'), null);
  assert.equal(dayText(readDay('2027-02-03')!), '2027-02-03');
});
test('an alert or a link opens only pages of this site', () => {
  assert.equal(appPath('/account/requests/1'), '/account/requests/1');
  assert.equal(appPath('https://ajar.rent/listing/tent?x=1'), '/listing/tent?x=1');
  assert.equal(appPath('https://ajar.rent'), '/');
  for (const bad of ['https://evil.test/a', '//evil.test', 'javascript:alert(1)', 'https://ajar.rent.evil.test/', '', null, 5]) assert.equal(appPath(bad), null, String(bad));
  assert.equal(alertPath({ data: { url: '/account' } }), '/account');
  assert.equal(alertPath({ notification: { request: { content: { data: {} }, trigger: { payload: { url: '/account/updates' } } } } }), '/account/updates');
});
test('each role sees its own portals, and an Admin without a member account no member page', () => {
  assert.deepEqual(portalsFor([]).map((p) => p.id), ['site']);
  assert.deepEqual(portalsFor(['staff', 'admin']).map((p) => p.id), ['staff', 'admin', 'site']);
  assert.ok(!portalsFor(['staff', 'admin']).flatMap((p) => p.tabs).some((t) => t.path === '/account'));
  assert.equal(portalsFor(['member'])[0]!.tabs.length, 5);
});
test('the calendar does not offer a taken day, a day with no pickup or a rental over a taken day', () => {
  const days = { booked: [{ from: '2027-03-10', to: '2027-03-12' }], closed: [{ from: '2027-03-07', to: '2027-03-07' }], min: '2027-03-02', max: '2027-06-30' };
  assert.deepEqual(['2027-03-01', '2027-03-02', '2027-03-07', '2027-03-10', '2027-03-12', '2027-03-13', '2027-07-01'].map((d) => dayOff(d, days)), ['not open', null, 'no pickup or return', 'taken', 'taken', null, 'not open']);
  assert.deepEqual(['2027-03-04', '2027-03-09', '2027-03-13'].map((d) => dayOff(d, days, '2027-03-05')), ['not open', null, 'taken'], 'the last day: not before the first, not past a taken day, over a closed day');
  assert.equal(dayOff('2027-03-20', days, '2027-03-13'), null, 'a booking before the first day does not count');
});
test('a link to a tab is that tab, for the person who has it', () => {
  assert.equal(isTab('/account', ['member']), true);
  assert.equal(isTab('/account', []), false);
  assert.equal(isTab('/', []), true);
  assert.equal(isTab('/listing/tent', ['member']), false);
});
