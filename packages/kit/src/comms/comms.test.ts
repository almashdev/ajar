import { test } from 'node:test';
import assert from 'node:assert/strict';
import { callerTitle, greetingFor, itemsView, missedCallText, notesView, recordTabs, ringList, scriptTabs, tagChoice, visibleCalls, type LiveCall } from './calls.ts';
import { greeting, lookupAll, routeCaller, type Brand, type BusinessRecord, type OpenItem } from './brand.ts';
import { applyKeyword, composeText, inbox, isStart, isStop, maySend, unreadTotal, type Thread } from './messages.ts';
import { parseQuo, signQuoForTest, verifyQuo } from './quo.ts';
import { cleanLead } from '../track/leads.ts';

const brands: Brand[] = [{ id: 'zillions', name: 'Zillions Cleaning' }, { id: 'cleanguys', name: 'CleanGuys', hoursLine: 'Mon to Fri 9 to 5' }];
const NOW = Date.UTC(2026, 10, 12, 15, 0), DAY = 86_400_000;
const item = (o: Partial<OpenItem>): OpenItem => ({ kind: 'lead', id: 'i', label: 'x', brand: 'zillions', status: 'new', at: NOW, open: true, ...o });

const rec = (brand: string, items: OpenItem[], name = 'Pat Example'): BusinessRecord => ({ brand, customerId: `${brand}-1`, name, items });

test('routing by which business database the number exists in', async () => {
  assert.deepEqual([routeCaller([], brands).mode, routeCaller([], brands).tagged], ['none', null]);
  const one = routeCaller([rec('cleanguys', [])], brands); assert.deepEqual([one.mode, one.tagged], ['one', 'cleanguys']);
  const two = routeCaller([rec('zillions', [item({ brand: 'zillions', at: NOW - 5 * DAY })]), rec('cleanguys', [item({ brand: 'cleanguys', at: NOW - DAY })])], brands);
  assert.deepEqual([two.mode, two.tagged, two.records.map((r) => r.brand)], ['several', 'cleanguys', ['cleanguys', 'zillions']]);
  const open = routeCaller([rec('zillions', [item({ brand: 'zillions', at: NOW - 5 * DAY })]), rec('cleanguys', [item({ brand: 'cleanguys', at: NOW - DAY, open: false })])], brands);
  assert.equal(open.tagged, 'zillions', 'an open item beats a newer closed one');
  assert.equal(routeCaller([rec('gone', [])], brands).mode, 'none', 'unknown businesses are ignored');
  // the live lookup asks every business; a failing or slow one is reported, never blocking
  const m = await lookupAll('+14165550142', { zillions: async () => rec('x', [item({})]), cleanguys: async () => null, ajar: async () => { throw new Error('down'); } }, [...brands, { id: 'ajar', name: 'AJAR' }], 200);
  assert.deepEqual([m.mode, m.tagged, m.unreachable], ['one', 'zillions', ['ajar']]);
  const slow = await lookupAll('+1', { zillions: () => new Promise(() => {}) }, brands, 20); assert.deepEqual([slow.mode, slow.unreachable], ['none', ['zillions']]);
});
const call = (o: Partial<LiveCall> = {}): LiveCall => ({ id: 'c1', thread_id: 't1', number: '+14165550142', display: '(416) 555-0142', at: '2026-11-12T15:00:00Z', answered_at: null, ended_at: null, missed: false, live: true, match: routeCaller([rec('zillions', [item({ id: 'a', brand: 'zillions', kind: 'job', label: 'Mug order' }), item({ id: 'c', brand: null, label: 'Loose lead', at: NOW - 2 * DAY })]), rec('cleanguys', [item({ id: 'b', brand: 'cleanguys', kind: 'booking', label: 'Deep clean', open: false, at: NOW - DAY })])], brands), past: { calls: 3, texts: 5, lastAt: null }, notes: [{ id: '1', brand: 'zillions', body: 'a', at: '2026-01-01', author: '', from_call: false }, { id: '2', brand: 'cleanguys', body: 'b', at: '2026-01-02', author: '', from_call: true }, { id: '3', brand: null, body: 'c', at: '2026-01-03', author: '', from_call: false }], ...o });
test('pop-up: one person across all businesses, every item and note labelled; greeting has no business', () => {
  const c = call();
  assert.equal(callerTitle(c), 'Pat Example'); assert.equal(callerTitle(call({ match: routeCaller([], brands) })), 'Unknown caller');
  assert.deepEqual(itemsView(c, brands).map((i) => [i.id, i.label_brand]), [['a', 'Zillions Cleaning'], ['c', 'Not tagged'], ['b', 'CleanGuys']]);
  assert.deepEqual(notesView(c, brands).map((n) => [n.id, n.label_brand]), [['3', 'Not tagged'], ['2', 'CleanGuys'], ['1', 'Zillions Cleaning']]);
  assert.equal(greetingFor(c, 'Sam'), 'Hi Pat, this is Sam. How can I help?'); assert.equal(greetingFor(call({ match: routeCaller([], brands) }), 'Sam'), 'Hello, this is Sam. How can I help?');
  for (const b of brands) assert.ok(!greeting('Sam', 'Pat').includes(b.name));
  assert.equal(visibleCalls([call({ id: 'a' }), call({ id: 'b' })], { a: 1 }).length, 1);
});
test('tag choice follows the match; several matches show each record, default first, staff can switch', () => {
  const c = call(), t = tagChoice(c, brands);
  assert.equal(t.suggested, 'zillions'); assert.deepEqual(t.options.map((o) => o.id), ['zillions', 'cleanguys', null]);
  assert.equal(tagChoice(call({ match: routeCaller([], brands) }), brands).suggested, null);
  assert.deepEqual(recordTabs(c, brands).map((r) => [r.record.brand, r.active]), [['zillions', true], ['cleanguys', false]]);
  assert.equal(recordTabs(c, brands, 'cleanguys').find((r) => r.active)!.record.brand, 'cleanguys'); assert.equal(recordTabs(c, brands, 'nope').find((r) => r.active)!.record.brand, 'zillions');
});
test('script tabs: one per business, default tab is the suggestion, staff can switch', () => {
  const all = { zillions: { situations: [], faq: [] }, cleanguys: { situations: [], faq: [] }, '*': { situations: [], faq: [] } };
  assert.deepEqual(scriptTabs(brands, all, 'cleanguys').map((t) => [t.id, t.active]), [['zillions', false], ['cleanguys', true], ['*', false]]);
  assert.equal(scriptTabs(brands, all, 'cleanguys', 'zillions').find((t) => t.active)!.id, 'zillions');
  assert.equal(scriptTabs(brands, all, null).find((t) => t.active)!.id, 'zillions'); assert.equal(scriptTabs(brands, all, 'nope')[0]!.active, true);
  assert.equal(scriptTabs(brands, { '*': all['*'] }, 'zillions')[0]!.label, 'All businesses');
});

test('every call rings everyone on duty', () => {
  assert.deepEqual(ringList([{ id: '1', name: 'A', onDuty: true }, { id: '2', name: 'B', onDuty: true }, { id: '3', name: 'C', onDuty: false }]).map((a) => a.id), ['1', '2']);
});
test('missed-call text: signed with a name only, once a day, not in quiet hours', () => {
  const q = { from: 21, until: 8, offsetMinutes: -300 }, base = { call: { missed: true }, signer: 'Sam', sentToday: false, now: NOW, quiet: q };
  const t = missedCallText(base)!; assert.match(t, /^Sorry we missed your call\..*\n- Sam$/); for (const b of brands) assert.ok(!t.includes(b.name));
  assert.match(missedCallText({ ...base, hoursLine: 'Mon to Fri 9 to 5' })!, /\(Mon to Fri 9 to 5\)/);
  assert.equal(missedCallText({ ...base, sentToday: true }), null); assert.equal(missedCallText({ ...base, now: Date.UTC(2026, 10, 12, 4, 0) }), null); assert.equal(missedCallText({ ...base, call: { missed: false } }), null);
});

test('texts: one thread per number; STOP stops marketing from every business, transactional about an open item still goes', () => {
  const t = (id: string, phone: string, unread = 0, lastAt = 1): Thread => ({ id, phone, lastAt, unread, marketingOptOut: false });
  const threads = [t('1', '+14165550142', 2, 5), t('2', '+14165550199', 1, 9)];
  const after = applyKeyword(threads, '+14165550142', 'STOP.');
  assert.deepEqual(after.map((x) => x.marketingOptOut), [true, false]); assert.deepEqual(applyKeyword(after, '+14165550142', 'start').map((x) => x.marketingOptOut), [false, false]);
  assert.deepEqual(applyKeyword(threads, '+14165550142', 'hello').map((x) => x.marketingOptOut), [false, false]);
  assert.equal(isStop(' Stop '), true); assert.equal(isStop('please stop by'), false); assert.equal(isStart('yes'), false);
  assert.deepEqual(inbox(threads).map((x) => x.id), ['2', '1']); assert.equal(unreadTotal(threads), 3);
  assert.equal(composeText(' Hi ', 'Sam', 'transactional'), 'Hi\n- Sam'); assert.equal(composeText('Hi', 'Sam', 'marketing'), 'Hi\n- Sam\nReply STOP to stop marketing texts.');
  assert.deepEqual(maySend(after[0]!, 'marketing', { marketingConsent: true }), { ok: false, reason: 'opted_out' });
  assert.deepEqual(maySend(after[0]!, 'transactional', { aboutOpenItem: true }), { ok: true });
  assert.deepEqual(maySend(null, 'marketing', {}), { ok: false, reason: 'no_consent' }); assert.deepEqual(maySend(null, 'transactional', {}), { ok: false, reason: 'no_open_item' });
});

test('Quo: signature verified on the raw body; events normalised; unknown types ignored', () => {
  const secret = Buffer.from('shared-secret').toString('base64'); const now = 1_800_000_000_000;
  const body = JSON.stringify({ id: 'EV1', type: 'call.completed', data: { object: { id: 'AC1', direction: 'incoming', from: '+14165550142', to: ['+14165550100'], status: 'missed', createdAt: '2026-11-12T15:00:00Z' } } });
  const hdr = signQuoForTest(secret, body, now);
  assert.equal(verifyQuo({ secret, header: hdr, rawBody: body, now }).ok, true);
  assert.deepEqual(verifyQuo({ secret, header: hdr, rawBody: body + ' ', now }), { ok: false, reason: 'bad_signature' }); assert.deepEqual(verifyQuo({ secret, header: hdr, rawBody: body, now: now + 1e7 }), { ok: false, reason: 'stale' });
  assert.deepEqual(verifyQuo({ secret: undefined, header: hdr, rawBody: body }), { ok: false, reason: 'no_secret' }); assert.deepEqual(verifyQuo({ secret, header: 'x', rawBody: body, now }), { ok: false, reason: 'bad_format' });
  const e = parseQuo(body)!; assert.equal(e.kind, 'call'); if (e.kind === 'call') { assert.equal(e.missed, true); assert.equal(e.number, '+14165550142'); assert.equal(e.line, '+14165550100'); }
  assert.equal(parseQuo(JSON.stringify({ type: 'message.received', data: { object: { id: 'M1', direction: 'incoming', from: '+14165550142', to: ['+14165550100'], text: 'STOP', createdAt: '2026-11-12T15:00:00Z' } } }))!.kind, 'message');
  assert.equal(parseQuo('{"type":"contact.updated","data":{"object":{"id":"x","from":"y"}}}'), null); assert.equal(parseQuo('nope'), null);
});

test('a lead carries the business as an optional tag', () => {
  const r = cleanLead({ email: 'a@b.test', brand: 'zillions' }); assert.ok(r.ok && r.lead.brand === 'zillions');
  const u = cleanLead({ email: 'a@b.test' }); assert.ok(u.ok && u.lead.brand === null);
});

test('hub call intent: E.164, a hub staff id, a short about; signed POST; never throws', async () => {
  const { hubCallBody, requestHubCall } = await import('./hub-call.ts');
  const staff = '0b8f6a52-6c1e-4c3b-9d7e-2a1f3c4d5e6f';
  assert.equal(hubCallBody({ to: 'nope', staffId: staff }).ok, false);
  assert.equal(hubCallBody({ to: '416 555 0142', staffId: 'x' }).ok, false);
  const ok = hubCallBody({ to: '416 555 0142', staffId: staff, about: { kind: 'job', id: 'J-12' }, name: ' Sam ' });
  assert.deepEqual(ok, { ok: true, body: { to: '+14165550142', staff_id: staff, about: { kind: 'job', id: 'J-12' }, name: 'Sam' } });
  assert.deepEqual(hubCallBody({ to: '+14165550142', staffId: staff, about: { kind: 'Bad Kind', id: '1' } }), { ok: true, body: { to: '+14165550142', staff_id: staff, about: null, name: null } });
  assert.equal((await requestHubCall(null, { to: '+14165550142', staffId: staff })).ok, false);
  let seen: Headers | null = null;
  const f = (async (_u: string, init: RequestInit) => { seen = new Headers(init.headers); return new Response(JSON.stringify({ data: { id: 'i1', url: 'https://hub.example.test/phone/call/i1' } }), { status: 200 }); }) as unknown as typeof fetch;
  assert.deepEqual(await requestHubCall({ base: 'http://hub:3000', keyId: 'k', secret: 's'.repeat(32) }, { to: '+14165550142', staffId: staff }, f), { ok: true, id: 'i1', url: 'https://hub.example.test/phone/call/i1' });
  assert.match(seen!.get('x-almash-signature') ?? '', /^v1=/);
  const down = (async () => { throw new Error('down'); }) as unknown as typeof fetch;
  assert.equal((await requestHubCall({ base: 'http://hub:3000', keyId: 'k', secret: 's'.repeat(32) }, { to: '+14165550142', staffId: staff }, down)).ok, false);
});
