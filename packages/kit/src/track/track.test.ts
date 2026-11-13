import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanBeacon, cleanBeat, deviceOf, isBot, within, emailLinkCookie, MAX_BEACON_BYTES } from './shared.ts';
import { DEFAULT_WEIGHTS, hotAlertDue, intentScore, WINDOW_MS } from './signals.ts';
import { cleanLead, dedupeKey, mayMarket, nextAssignee, normalisePhone, unassignedDue, type Consent } from './leads.ts';

const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1';
const SID = '11111111-1111-4111-8111-111111111111', VID = '22222222-2222-4222-8222-222222222222';

test('beacons: bots and devices; only known kinds and short keys survive; typed text never does', () => {
  assert.equal(isBot('curl/8.0'), true); assert.equal(isBot(UA), false); assert.equal(isBot(undefined), true); assert.equal(isBot('Mozilla/5.0 HeadlessChrome/130 Safari/537.36'), true); assert.equal(isBot('Mozilla/5.0 HeadlessChrome/130 Safari/537.36', true), false);
  assert.equal(deviceOf(UA), 'phone'); assert.equal(deviceOf('Mozilla/5.0 (iPad; CPU OS 17_0)'), 'tablet'); assert.equal(deviceOf('Mozilla/5.0 (X11; Linux x86_64)'), 'desktop');
  assert.equal(cleanBeacon({ sid: 'x', vid: VID, events: [] }, UA), null);
  const b = cleanBeacon({ sid: SID, vid: VID, consent: 'analytics', ref: 'r'.repeat(500), utm: { source: 'a', evil: 'x' }, end: '1',
    events: [{ k: 'page_view', path: '/a' }, { k: 'exec', path: '/x' }, { k: 'step', d: { step: '2', typed: 'secret@example.test', total: 1234 } }, ...Array.from({ length: 40 }, () => ({ k: 'page_view' }))] }, UA)!;
  assert.equal(b.ref!.length, 120); assert.deepEqual(b.utm, { source: 'a' }); assert.equal(b.end, '1'); assert.equal(b.events.length <= 30, true);
  assert.ok(!b.events.some((e) => e.k === 'exec'));
  assert.deepEqual(b.events.find((e) => e.k === 'step')!.d, { step: '2', total: '1234' });
  const custom = cleanBeacon({ sid: SID, vid: VID, events: [{ k: 'booking_seen', d: { pickup: '2026-12-01' } }] }, UA, { kinds: ['booking_seen'], detailKeys: ['pickup'] })!;
  assert.deepEqual(custom.events[0]!.d, { pickup: '2026-12-01' });
  assert.deepEqual(cleanBeat({ beat: 1, sid: SID, vid: VID, path: '/a?q=1', end: '1' }), { sid: SID, vid: VID, path: '/a', end: '1' });
  assert.equal(cleanBeat({ sid: SID, vid: VID }), null); assert.ok(MAX_BEACON_BYTES > 0);
  assert.match(emailLinkCookie(`https://x.test/account/orders/1?m=${SID}`, true)!, /^al_m=.*Secure$/); assert.equal(emailLinkCookie('https://x.test/other?m=1', true), null);
});

test('within: the value, or undefined on a slow or failed promise', async () => {
  assert.equal(await within(Promise.resolve(5), 50), 5);
  assert.equal(await within(new Promise((r) => setTimeout(() => r(1), 200)), 20), undefined);
  assert.equal(await within(Promise.reject(new Error('x')), 50), undefined);
});

test('intent: strong actions make a visitor hot, repeats are capped, old signals fade, alerts fire once', () => {
  const now = 1_800_000_000_000;
  const ev = (k: string, ago = 0) => ({ k, at: now - ago });
  assert.equal(intentScore([ev('page_view')], now).level, 'cold');
  const keen = intentScore([ev('quote_seen'), ev('form_started'), ev('step'), ev('pay_left'), ev('contact_click')], now);
  assert.equal(keen.level, 'hot'); assert.ok(keen.score <= 100); assert.equal(keen.top[0], 'contact_click');
  const spam = intentScore(Array.from({ length: 50 }, () => ev('page_view')), now);
  assert.equal(spam.score, DEFAULT_WEIGHTS.page_view! * 3, 'a kind counts three times at most');
  assert.ok(intentScore([ev('form_started', WINDOW_MS - 1000)], now).score < intentScore([ev('form_started')], now).score);
  assert.equal(intentScore([ev('form_started', WINDOW_MS + 1)], now).score, 0);
  assert.equal(intentScore([ev('unknown_kind')], now).score, 0);
  assert.equal(hotAlertDue('warm', 'hot', false), true); assert.equal(hotAlertDue('hot', 'hot', true), false); assert.equal(hotAlertDue('warm', 'hot', true), false);
  assert.equal(hotAlertDue('cold', 'hot', true), true, 'cooled off and came back'); assert.equal(hotAlertDue('cold', 'warm', false), false);
});

test('leads: a way to reach the person is required; bad email or phone says which field', () => {
  assert.deepEqual(normalisePhone('(416) 555-0142'), '+14165550142'); assert.equal(normalisePhone('1-416-555-0142'), '+14165550142'); assert.equal(normalisePhone('+44 20 7946 0958'), '+442079460958'); assert.equal(normalisePhone('12'), null);
  const ok = cleanLead({ name: '  Pat   Example ', email: ' Pat@Example.TEST ', phone: '', message: 'Hi', consent_marketing: true });
  assert.ok(ok.ok && ok.lead.email === 'pat@example.test' && ok.lead.name === 'Pat Example' && ok.lead.source === 'site' && ok.lead.consent_marketing);
  assert.deepEqual(cleanLead({ name: 'x' }), { ok: false, field: 'contact', message: 'Add an email address or a phone number so we can reach you.' });
  const bad = cleanLead({ email: 'nope' }); assert.ok(!bad.ok && bad.field === 'email');
  const badP = cleanLead({ email: 'a@example.test', phone: '123' }); assert.ok(!badP.ok && badP.field === 'phone');
  assert.equal(dedupeKey({ email: 'a@example.test', phone: null, form: 'quote' }, '2026-11-12'), '|a@example.test|quote|2026-11-12');
  const long = cleanLead({ email: 'a@example.test', message: 'm'.repeat(5000) }); assert.ok(long.ok && long.lead.message!.length === 2000);
});

test('unassigned leads: only open, unassigned, old enough and not held; oldest first. Round-robin skips nobody', () => {
  const now = Date.parse('2026-11-12T12:00:00Z'); const mk = (id: string, min: number, extra = {}) => ({ id, status: 'new' as const, created_at: new Date(now - min * 60_000).toISOString(), assignee_staff_id: null, ...extra });
  const rows = [mk('a', 30), mk('b', 5), mk('c', 60), mk('d', 40, { assignee_staff_id: 's1' }), mk('e', 50, { status: 'won' as const }), mk('f', 45, { hold_until: new Date(now + 3600_000).toISOString() })];
  assert.deepEqual(unassignedDue(rows, now).map((r) => r.id), ['c', 'a']);
  assert.equal(nextAssignee([], null), null); assert.equal(nextAssignee(['b', 'a', 'c'], null), 'a'); assert.equal(nextAssignee(['b', 'a', 'c'], 'a'), 'b'); assert.equal(nextAssignee(['b', 'a', 'c'], 'c'), 'a'); assert.equal(nextAssignee(['a'], 'a'), 'a');
});

test('consent is per business and per channel; implied consent lapses; withdrawn wins', () => {
  const now = Date.parse('2026-11-12T00:00:00Z'); const c = (o: Partial<Consent>): Consent => ({ business: 'zillions', channel: 'email', status: 'granted', at: '2026-10-01T00:00:00Z', basis: 'express', ...o });
  assert.equal(mayMarket([c({})], 'zillions', 'email', now), true);
  assert.equal(mayMarket([c({})], 'cleanguys', 'email', now), false, 'another business');
  assert.equal(mayMarket([c({})], 'zillions', 'text', now), false, 'another channel');
  assert.equal(mayMarket([c({}), c({ status: 'withdrawn', at: '2026-11-01T00:00:00Z' })], 'zillions', 'email', now), false);
  assert.equal(mayMarket([c({ basis: 'implied', at: '2026-01-01T00:00:00Z' })], 'zillions', 'email', now), false, 'implied lapsed');
  assert.equal(mayMarket([c({ basis: 'express', at: '2024-01-01T00:00:00Z' })], 'zillions', 'email', now), true);
});
