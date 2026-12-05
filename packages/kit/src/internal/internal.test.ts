import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInternalHandler, ApiFailure, healthPayload, MemoryIdempotency, once, type Route } from './handler.ts';
import { signRequest, verifySignature, SKEW_S } from './sign.ts';
import { decodeCursor, encodeCursor, page, parseLimit, plainSentence } from './envelope.ts';
import { checkShape, ORDER } from './schemas.ts';
import { runConformance, report } from './conformance.ts';
import { FakeHub } from '../sso/fake-hub.ts';
import { HubKeys } from '../sso/verify.ts';

const SECRET = 's'.repeat(40), OTHER = 'o'.repeat(40);

test('signing: a good request verifies; stale, tampered, unknown key and missing secret fail closed', () => {
  const body = JSON.stringify({ a: 1 });
  const h = signRequest({ keyId: 'hub-to-x-2026a', secret: SECRET, method: 'POST', pathAndQuery: '/internal/v1/actions?x=1', body, now: 1_000_000_000_000 });
  const v = (over: Partial<Parameters<typeof verifySignature>[0]> = {}) => verifySignature({ headers: (n) => h[n], method: 'POST', pathAndQuery: '/internal/v1/actions?x=1', body, keys: { 'hub-to-x-2026a': SECRET }, now: 1_000_000_000_000, ...over });
  assert.deepEqual(v(), { ok: true, keyId: 'hub-to-x-2026a' });
  assert.equal(v({ body: body + ' ' }).ok, false, 'body tampered');
  assert.equal(v({ pathAndQuery: '/internal/v1/actions?x=2' }).ok, false, 'query tampered');
  assert.equal(v({ method: 'GET' }).ok, false, 'method tampered');
  assert.deepEqual(v({ now: 1_000_000_000_000 + (SKEW_S + 1) * 1000 }), { ok: false, reason: 'stale_timestamp' });
  assert.deepEqual(v({ keys: { 'hub-to-x-2026a': OTHER } }), { ok: false, reason: 'bad_signature' });
  assert.deepEqual(v({ keys: {} }), { ok: false, reason: 'unknown_key' });
  assert.deepEqual(v({ keys: { 'hub-to-x-2026a': undefined } }), { ok: false, reason: 'no_secret' }, 'fails closed');
  assert.deepEqual(v({ keys: { 'hub-to-x-2026a': '' } }), { ok: false, reason: 'no_secret' });
  assert.equal(v({ keys: { 'hub-to-x-2026a': SECRET, 'hub-to-x-2026b': OTHER } }).ok, true, 'two key ids during a rotation');
  assert.equal(v({ keys: { ['__proto__']: 'x' } as never }).ok, false);
});

test('envelope helpers', () => {
  assert.equal(parseLimit(null), 50); assert.equal(parseLimit('10'), 10); assert.equal(parseLimit('9999'), 200); assert.equal(parseLimit('-3'), 50); assert.equal(parseLimit('abc'), 50);
  const c = encodeCursor({ t: '2026-01-01', id: 'a' });
  assert.deepEqual(decodeCursor(c), { t: '2026-01-01', id: 'a' }); assert.equal(decodeCursor('%%%'), null);
  const p = page([1, 2, 3], 2, (n) => ({ n })); assert.deepEqual(p.rows, [1, 2]); assert.deepEqual(decodeCursor(p.next), { n: 2 });
  assert.equal(page([1], 2, (n) => n).next, null);
  assert.equal(plainSentence('Order paid'), true); assert.equal(plainSentence('Refund for a@b.test'), false); assert.equal(plainSentence('Call 416 555 0142'), false);
});

test('schemas flag a missing field, a wrong kind and a non-integer cents value', () => {
  const ok = { id: '1', kind: 'order', number: 'Z-1', status: 'paid', status_group: 'done', placed_at: '2026-11-01T10:00:00Z', starts_at: null, ends_at: null, customer_id: null, customer_name: null, total_cents: 100, paid_cents: 100, balance_cents: 0, currency: 'CAD', assignee_staff_id: null, url: null };
  assert.deepEqual(checkShape(ok, ORDER), []);
  assert.ok(checkShape({ ...ok, total_cents: 10.5 }, ORDER).some((p) => /integer/.test(p)));
  assert.ok(checkShape({ ...ok, placed_at: 'yesterday' }, ORDER).length);
  const { id: _id, ...noId } = ok; assert.ok(checkShape(noId, ORDER).some((p) => /id: missing/.test(p)));
});

test('idempotency: the same key runs once', async () => {
  const store = new MemoryIdempotency(); let runs = 0;
  const a = await once(store, 'k1', async () => ({ n: ++runs })), b = await once(store, 'k1', async () => ({ n: ++runs }));
  assert.deepEqual(a, b); assert.equal(runs, 1);
  await assert.rejects(() => once(store, null, async () => 1), ApiFailure);
});

test('a handler built on the kit passes the conformance test', async () => {
  const hub = await FakeHub.create();
  const server = await hub.listen({ staff: { id: 'u', email: 'a@example.test', name: 'A', role: 'finance' }, redirects: {} });
  try {
    const row = { id: '1', created_at: '2026-11-01T10:00:00Z', status: 'new', source: 'form', name: 'A', has_email: true, has_phone: false, assignee_staff_id: null, last_contact_at: null, next_step: null, value_cents: null, currency: 'CAD', customer_id: null, url: null };
    const list = (rows: unknown[]): Route => ({ async handle(ctx) { const from = ctx.cursor ? ctx.limit : 0; const all = rows.slice(from, from + ctx.limit + 1); const keep = all.slice(0, ctx.limit); return { data: keep, next_cursor: all.length > ctx.limit ? 'next' : null }; } });
    const days = [{ day: '2026-11-01', currency: 'CAD', gross_cents: 100, refunds_cents: 0, fees_cents: 3, net_cents: 97, payouts_cents: 0, outstanding_cents: 0, orders_count: 1, average_order_cents: 100, by_method: { card: 100 } }];
    const internal = createInternalHandler({
      slug: 'zillions', schemaMarker: '0007', keys: { 'hub-to-zillions-2026a': SECRET }, hubKeys: new HubKeys(server.url),
      routes: {
        'GET /health': { handle: async () => ({ data: healthPayload({ slug: 'zillions', version: 'abc', schema: '0007', dbSchema: '0007' }) }) },
        'GET /meta': { handle: async () => ({ data: { biz: 'zillions', name: 'Zillions', roles: [], order_kinds: ['order'], lead_statuses: ['new'], order_statuses: ['paid'], actions: [], metrics: [] } }) },
        'GET /changes': { handle: async () => ({ data: { todos: [], alerts: [], activity: [], counts: { open_todos: 0 } } }) },
        'GET /todos': list([]), 'GET /alerts': list([]), 'GET /activity': list([]), 'GET /orders': list([]), 'GET /staff': list([]),
        'GET /leads': list([row, { ...row, id: '2' }]),
        'GET /money/summary': { actor: true, roles: ['finance', 'admin'], handle: async () => ({ data: { ...days[0], day: undefined } }) },
        'GET /money/days': { handle: async () => ({ data: days }) },
        'GET /customers/changes': { handle: async () => ({ data: [] }) },
        'POST /staff/revoke': { handle: async () => ({ data: { ok: true } }) },
        'POST /actions': { actor: true, handle: async (ctx) => { if (!ctx.idempotencyKey) throw new ApiFailure(400, 'idempotency_key_required', 'Idempotency-Key header is required.'); return { data: { ok: true } }; } }
      }
    });
    const money = await hub.actor({ aud: 'zillions', staffId: 'u1', role: 'finance' });
    const noMoney = await hub.actor({ aud: 'zillions', staffId: 'u2', role: 'support' });
    const checks = await runConformance({ fetcher: internal, key: { id: 'hub-to-zillions-2026a', secret: SECRET }, otherKey: { id: 'hub-to-cleanguys-2026a', secret: OTHER }, actors: { money, noMoney } });
    const r = report(checks);
    assert.equal(r.failed, 0, r.text);
    assert.ok(r.passed > 30);
    // an actor minted for another business is refused
    const wrong = await hub.actor({ aud: 'cleanguys', staffId: 'u1', role: 'finance' });
    const res = await internal(new Request('http://x/internal/v1/money/summary', { headers: signRequest({ keyId: 'hub-to-zillions-2026a', secret: SECRET, method: 'GET', pathAndQuery: '/internal/v1/money/summary', actor: wrong }) }));
    assert.equal(res.status, 401);
  } finally { await server.close(); }
});

test('a rate limit of 600 a minute per key answers 429 with retry-after', async () => {
  const hub = await FakeHub.create();
  const server = await hub.listen({ staff: { id: 'u', email: 'a@example.test', name: 'A', role: 'x' }, redirects: {} });
  try {
    const internal = createInternalHandler({ slug: 'z', schemaMarker: '1', keys: { k: SECRET }, hubKeys: new HubKeys(server.url), rateLimitPerMinute: 3, routes: { 'GET /health': { handle: async () => ({ data: {} }) } } });
    const go = () => internal(new Request('http://x/internal/v1/health', { headers: signRequest({ keyId: 'k', secret: SECRET, method: 'GET', pathAndQuery: '/internal/v1/health' }) }));
    const codes = []; for (let i = 0; i < 5; i++) codes.push((await go()).status);
    assert.deepEqual(codes, [200, 200, 200, 429, 429]);
    const r = await go(); assert.ok(Number(r.headers.get('retry-after')) >= 1);
  } finally { await server.close(); }
});

import { parseApprovalAction, parseDoorCall, bridgeFailure } from './bridge.ts';
test('hub bridge: approval actions parse, a decline needs a reason', () => {
  assert.equal(parseApprovalAction({ action: 'todo.close' }), null);
  assert.deepEqual(parseApprovalAction({ action: 'approval.approve', target: { id: 'social_post:abc-1' } }), { id: 'social_post:abc-1', approve: true, reason: null });
  assert.throws(() => parseApprovalAction({ action: 'approval.decline', target: { id: 'review:1' } }), /why/);
  assert.equal(parseApprovalAction({ action: 'approval.decline', target: { id: 'review:1' }, reason: ' Off brand ' })?.reason, 'Off brand');
  assert.throws(() => parseApprovalAction({ action: 'approval.approve', target: { id: "x'; drop" } }));
  assert.throws(() => parseApprovalAction({ action: 'approval.approve', target: { id: 'refund:1' } }), /business portal/);
});
test('hub bridge: door calls are checked and private params dropped', () => {
  assert.deepEqual(parseDoorCall({ call: 'staff_read', name: 'visitors', params: { _via: 'x', q: 1 } }), { call: 'staff_read', name: 'visitors', params: { q: 1 } });
  assert.throws(() => parseDoorCall({ call: 'root', name: 'x' }));
  assert.throws(() => parseDoorCall({ call: 'staff_do', name: 'Bad-Name' }));
});
test('hub bridge: refusals map to API errors', () => {
  assert.equal(bridgeFailure('P0003', 'm').status, 409);
  assert.equal(bridgeFailure('42501', 'm').status, 403);
  assert.equal(bridgeFailure('42883', 'm').code, 'not_supported');
});
