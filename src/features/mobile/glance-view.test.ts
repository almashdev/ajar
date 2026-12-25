import { test } from 'node:test';
import assert from 'node:assert/strict';
import { textProblem } from '@almash/kit/glance';
import { glanceView, readCard, readPhone, VOCAB, type GlanceFacts, type GlanceRental } from './glance-view.ts';

const NOW = Date.parse('2026-06-10T14:00:00Z'); // 10:00 a.m. in Toronto
const ID = '0b9c1f7e-6f5f-4c52-8d2f-5d9f0b7a1c11', PAGE = `/account/requests/${ID}`;
const rental = (o: Partial<GlanceRental> = {}): GlanceRental => ({ id: ID, number: 'AJ-10001', status: 'confirmed', handoff: 'pickup', side: 'renter', day: '2026-06-10', at: '2026-06-10T15:30:00Z', ...o });
const see = (f: GlanceFacts, now = NOW) => { const r = glanceView(f, now); assert.deepEqual(r.refused, []); return r.view; };
const mine = (rentals: GlanceRental[], asks: Array<{ id: string; number: string; status: string }> = [], now = NOW) => see({ kind: 'member', rentals, asks }, now);

test('pickup day: the card counts down to the time, then says it is due', () => {
  const v = mine([rental()]);
  assert.deepEqual(v.live, [{ kind: 'pickup', id: ID, icon: 'key', title: 'Pickup today', step: 'AJ-10001 at 11:30 a.m.', short: 'Today', startsAt: null, endsAt: '2026-06-10T15:30:00Z', staleAt: null, path: PAGE }]);
  assert.deepEqual([v.board!.lead.value, v.board!.lead.label, v.board!.lead.until], ['11:30 a.m.', 'Next pickup', '2026-06-10T15:30:00Z']);
  const due = mine([rental()], [], Date.parse('2026-06-10T15:40:00Z')).live[0]!;
  assert.deepEqual([due.kind, due.short, due.endsAt], ['pickup', 'Due now', null]);
  assert.equal(mine([rental()], [], Date.parse('2026-06-10T12:00:00Z')).live.length, 0, 'not more than three hours before');
  assert.equal(mine([rental()], [], Date.parse('2026-06-10T20:31:00Z')).live.length, 0, 'not more than five hours after');
});
test('return day: another card, in the words of each side', () => {
  const back = { status: 'active' as const, at: null };
  assert.deepEqual(mine([rental(back)]).live.map((l) => [l.kind, l.title, l.step]), [['return', 'Return today', 'Rental AJ-10001']]);
  assert.equal(mine([rental({ ...back, side: 'lister' })]).live[0]!.title, 'Coming back today');
  assert.equal(mine([rental({ side: 'lister' })]).live[0]!.title, 'Hand-over today');
  assert.equal(mine([rental({ handoff: 'delivery' })]).live[0]!.title, 'Delivery today');
  assert.equal(mine([rental({ handoff: 'shipping' })]).live.length, 0, 'a parcel has no card');
});
test('a rental with no time shows its card by day only', () => {
  const at = (iso: string) => mine([rental({ at: null })], [], Date.parse(iso)).live.length;
  assert.deepEqual([at('2026-06-10T04:30:00Z'), at('2026-06-10T13:00:00Z'), at('2026-06-10T23:59:00Z'), at('2026-06-11T00:00:00Z'), at('2026-06-11T14:00:00Z')], [0, 1, 1, 0, 0]);
});
test('the widget: the next rental, then what waits for the person', () => {
  const v = mine([rental({ day: '2026-06-12', at: null })], [{ id: 'a', number: 'AJ-10002', status: 'new' }, { id: 'b', number: 'AJ-10003', status: 'offered' }, { id: 'c', number: 'AJ-10004', status: 'accepted' }]);
  assert.equal(v.board!.lead.value, 'Fri, Jun 12');
  assert.deepEqual(v.board!.rows.map((r) => [r.title, r.note]), [['Rental AJ-10001', 'Pickup'], ['Request AJ-10002', 'New request'], ['Request AJ-10003', 'Offer to answer']]);
  assert.deepEqual(mine([], [{ id: 'c', number: 'AJ-10004', status: 'accepted' }]).board!.lead, { value: '1', label: 'Waiting for you', icon: 'alert', tone: 'warn', until: null, path: '/account/requests/c' });
  const late = mine([rental({ status: 'active', day: '2026-06-09', at: null })]).board!;
  assert.deepEqual([late.lead.value, late.rows[0]!.note, late.rows[0]!.tone], ['Late', 'Return is late', 'bad']);
  assert.equal(mine([]).board, null);
  assert.deepEqual(see({ kind: 'none' }), { at: new Date(NOW).toISOString(), board: null, more: [], live: [] });
});
test('staff: what waits for the role, without an area turned off, and no card', () => {
  const f = (role: string, off: string[] = []): GlanceFacts => ({ kind: 'staff', role, off, handovers: 6, late: 1, requests: 3, chats: 2, ids: 4, claims: 5, collect: 2, refunds: 1, leads: 7 });
  const rows = (x: GlanceFacts) => see(x).board!.rows.map((r) => `${r.title} ${r.time}`), lead = (x: GlanceFacts) => `${see(x).board!.lead.label} ${see(x).board!.lead.value}`;
  assert.deepEqual(rows(f('admin')), ['Late returns 1', 'Chats waiting 2', 'Claims to decide 5']);
  assert.deepEqual(rows(f('support')), ['Late returns 1', 'Chats waiting 2', 'New requests 3']);
  assert.equal(lead(f('support')), 'pickups and returns 6');
  // a desk without the pickups leads with its own most pressing line
  assert.equal(lead(f('trust_safety')), 'Late returns 1'); assert.deepEqual(rows(f('trust_safety')), ['Claims to decide 5', 'IDs to check 4']);
  assert.equal(lead(f('trust_safety', ['rentals'])), 'IDs to check 4'); assert.deepEqual(rows(f('trust_safety', ['rentals'])), []);
  assert.equal(lead(f('finance')), 'Claims to collect 2'); assert.equal(lead(f('marketing')), 'New leads 7');
  assert.equal(lead({ ...f('marketing'), leads: 0 } as GlanceFacts), 'Nothing is waiting 0');
  assert.deepEqual(see(f('admin')).live, []);
});
test('Edit Widget, Show: the person picks another of their own boards, and an empty one says so', () => {
  const v = mine([rental({ status: 'active', day: '2026-06-09', at: null }), rental({ id: 'r2', number: 'AJ-10005', day: '2026-06-12', at: null })], [{ id: 'a', number: 'AJ-10002', status: 'new' }]);
  assert.deepEqual(v.more!.map((m) => [m.name, m.board.lead.value, m.board.rows.map((r) => r.title)]), [
    ['Waiting for you', '1', ['Request AJ-10002']], ['Out now', 'Late', ['Rental AJ-10001']], ['Coming up', 'Fri, Jun 12', ['Rental AJ-10005']]]);
  const idle = mine([], [{ id: 'a', number: 'AJ-10002', status: 'new' }]).more!;
  assert.deepEqual([idle[1]!.board.lead.value, idle[1]!.board.nothing, idle[1]!.board.rows.length], ['0', 'Nothing is out', 0]);
  assert.deepEqual(mine([]).more, []);
  const f = (role: string, off: string[] = []): GlanceFacts => ({ kind: 'staff', role, off, handovers: 6, late: 0, requests: 3, chats: 2, ids: 0, claims: 5, collect: 2, refunds: 1, leads: 7 });
  const names = (x: GlanceFacts) => see(x).more!.map((m) => `${m.name} ${m.board.lead.value}`);
  assert.deepEqual(names(f('admin')), ['Late returns 0', 'Chats waiting 2', 'Claims to decide 5', 'IDs to check 0', 'Refunds to approve 1', 'New requests 3']);
  assert.deepEqual(names(f('support')), ['Late returns 0', 'Chats waiting 2', 'New requests 3', 'New leads 7']);
  assert.deepEqual(names(f('support', ['rentals'])), [], 'one desk left is no choice');
  assert.deepEqual([names(f('finance')), names(f('marketing'))], [[], []]);
  assert.deepEqual(see(f('admin')).more![1]!.board.rows.map((r) => r.title), ['Claims to decide', 'Refunds to approve', 'Claims to collect']);
});
test('the corner says what needs somebody, and never repeats what the board leads with', () => {
  const out = (n: number) => rental({ id: `o${n}`, number: `AJ-1001${n}`, status: 'active', day: '2026-06-09', at: null }), ask = { id: 'a', number: 'AJ-10002', status: 'new' };
  assert.deepEqual(mine([out(1), out(2)], [ask]).board!.chip, { text: '2 late', tone: 'bad' });
  assert.deepEqual(mine([out(1)], [ask]).board!.chip, { text: '1 waiting', tone: 'warn' });
  assert.deepEqual([mine([out(1)]).board!.chip, mine([], [ask]).board!.chip, mine([rental()]).board!.chip], [undefined, undefined, undefined]);
  assert.deepEqual(mine([out(1)], [ask]).more![0]!.board.chip, { text: '1 late', tone: 'bad' }, 'seen from the board of requests too');
  const f = (role: string, late: number): GlanceFacts => ({ kind: 'staff', role, off: [], handovers: 6, late, requests: 3, chats: 2, ids: 4, claims: 5, collect: 2, refunds: 1, leads: 7 });
  assert.deepEqual([see(f('admin', 3)).board!.chip?.text, see(f('admin', 0)).board!.chip?.text, see(f('trust_safety', 3)).board!.chip, see(f('finance', 3)).board!.chip], ['3 late', '2 waiting', undefined, undefined]);
});
test('free words never reach a Lock Screen', () => {
  const r = glanceView({ kind: 'member', rentals: [rental({ number: '12 Example Street' })], asks: [] }, NOW);
  assert.ok(!JSON.stringify(r.view).includes('Example Street')); assert.ok(r.refused.length > 0);
  for (const p of Object.values(VOCAB.phrases)) assert.equal(textProblem(p.replace('{ref}', 'AJ-10001').replace('{time}', '9:30 a.m.').replace('{n}', '2'), VOCAB), null, p);
});
test('reads only what a phone may say', () => {
  const token = 'a'.repeat(40);
  assert.deepEqual(readPhone({ token, platform: 'ios', app: '1.1.0', start: 'ab'.repeat(20), draws: false, who: 'staff:1' }), { token, platform: 'ios', app: '1.1.0', start: 'ab'.repeat(20), draws: false });
  assert.deepEqual(readPhone({ token: 'short', app: 'x', start: 'zz' }), { token: null, platform: 'ios', app: null, start: null, draws: true });
  assert.deepEqual(readCard({ token, over: 'swiped' }), { token, over: 'swiped' });
  assert.deepEqual(readCard({ token, key: `pickup:${ID}`, activity: 'x', live: null }), { token, key: `pickup:${ID}`, activity: 'x', live: null });
  assert.equal(readCard({ token, key: 'visit:1', activity: 'x' }), null);
});
test('the widget carries the item\u2019s own photo, small; the card on the Lock Screen never does', () => {
  const v = glanceView({ kind: 'member', rentals: [rental({ pic: 'listing/abc/1.jpg' })], asks: [{ id: ID, number: 'AJ-10002', status: 'offered', pic: null }] }, NOW).view;
  assert.equal(v.board?.lead.pic, '/media/listing/abc/1.jpg?w=256');
  assert.deepEqual(v.board?.rows.map((r) => r.pic), ['/media/listing/abc/1.jpg?w=256', undefined]);
  assert.ok(!JSON.stringify(v.live).includes('/media/'));
});
