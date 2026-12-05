import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeSender, inQuiet, retryDelayMs, runOutbox, unsubscribeHeaders, type OutboxRow, type OutboxState } from './outbox.ts';

const row = (o: Partial<OutboxRow> = {}): OutboxRow => ({ id: 'r1', to: 'Pat@Example.test', subject: 'Hi', html: '<p>x</p>', text: 'x', category: 'transactional', attempts: 0, ...o });
const state = (o: Partial<OutboxState> = {}): OutboxState => ({ now: Date.UTC(2026, 10, 12, 15, 0), suppressed: new Set(), sesUsedToday: 0, sesDailyCap: 10, sesEnabled: true, ...o });

test('routing by category: every category goes through SES, marketing keeps its unsubscribe headers', async () => {
  const mk = (id: string, category: string) => row({ id, category: category as OutboxRow['category'], unsubscribeUrl: category === 'marketing' ? 'https://example.test/u/1' : undefined });
  const ses = new FakeSender();
  const cats = ['transactional', 'booking', 'payment', 'account', 'staff', 'owner', 'order', 'marketing'];
  let o = await runOutbox(cats.map((c) => mk(c, c)), 'Shop <hi@example.test>', { ses }, state({ sesDailyCap: 50 }));
  assert.deepEqual(o.map((x) => [x.id, (x as { provider?: string }).provider]), cats.map((c) => [c, 'ses']));
  assert.equal(ses.sent.length, 8);
  assert.equal(ses.sent.filter((m) => m.headers?.['List-Unsubscribe']).length, 1);
  // SES full, off, resting or missing: mail waits, nothing else sends it
  for (const [st, senders] of [[state({ sesUsedToday: 10 }), { ses }], [state({ sesEnabled: false }), { ses }], [state({ sesResting: true }), { ses }], [state(), {}]] as const) {
    o = await runOutbox([row()], 'x', senders, st); assert.deepEqual(o[0], { id: 'r1', status: 'held', reason: 'no_provider' });
  }
});

test('a row without a known category is failed, not sent', async () => {
  const ses = new FakeSender();
  for (const category of [undefined, '', 'digest', 'newsletter']) {
    const o = await runOutbox([row({ category: category as never })], 'x', { ses }, state());
    assert.equal(o[0]!.status, 'failed', String(category));
  }
  assert.equal(ses.sent.length, 0);
});

test('unsubscribed people never get marketing and still get transactional mail', async () => {
  const ses = new FakeSender();
  const st = state({ unsubscribed: new Set(['pat@example.test']) });
  const o = await runOutbox([row({ id: 'm', category: 'marketing', unsubscribeUrl: 'https://example.test/u/1' }), row({ id: 'm2', to: ' PAT@example.test ', category: 'marketing', unsubscribeUrl: 'https://example.test/u/1' }),
    row({ id: 'b', category: 'booking' }), row({ id: 'other', to: 'sam@example.test', category: 'marketing', unsubscribeUrl: 'https://example.test/u/2' })], 'x', { ses }, st);
  assert.deepEqual(o.map((x) => x.status), ['suppressed', 'suppressed', 'sent', 'sent']);
  assert.deepEqual(ses.sent.map((m) => m.to), ['Pat@Example.test', 'sam@example.test']);
  // a bounce or complaint stops everything
  const o2 = await runOutbox([row({ category: 'payment' })], 'x', { ses }, state({ suppressed: new Set(['pat@example.test']) })); assert.equal(o2[0]!.status, 'suppressed');
});

test('suppression, quiet hours for marketing, unsubscribe link required, headers added', async () => {
  const ses = new FakeSender();
  const q = { from: 21, until: 8, offsetMinutes: -300 };
  assert.equal(inQuiet(Date.UTC(2026, 10, 12, 3, 0), q), true); assert.equal(inQuiet(Date.UTC(2026, 10, 12, 15, 0), q), false);
  let o = await runOutbox([row()], 'x', { ses }, state({ suppressed: new Set(['pat@example.test']) })); assert.equal(o[0]!.status, 'suppressed');
  o = await runOutbox([row({ category: 'marketing', unsubscribeUrl: 'u' })], 'x', { ses }, state({ now: Date.UTC(2026, 10, 12, 3, 0), quiet: q })); assert.deepEqual(o[0], { id: 'r1', status: 'held', reason: 'quiet_hours' });
  o = await runOutbox([row({ category: 'marketing' })], 'x', { ses }, state()); assert.equal(o[0]!.status, 'failed');
  await runOutbox([row({ category: 'marketing', unsubscribeUrl: 'https://example.test/u/1' })], 'x', { ses }, state());
  assert.equal(ses.sent.length, 1);
  assert.equal(ses.sent[0]!.headers!['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click'); assert.deepEqual(unsubscribeHeaders('u')['List-Unsubscribe'], '<u>');
});

test('a failure backs off and finally gives up', async () => {
  const ses = new FakeSender(); ses.failWith = { error: 'down', kind: 'account' };
  let o = await runOutbox([row({ attempts: 1 })], 'x', { ses }, state()); assert.deepEqual(o[0], { id: 'r1', status: 'retry', retryAt: state().now + 5 * 60_000, error: 'down' });
  o = await runOutbox([row({ attempts: 5 })], 'x', { ses }, state()); assert.equal(o[0]!.status, 'failed');
  assert.equal(retryDelayMs(1), 60_000); assert.equal(retryDelayMs(99), 360 * 60_000);
});

test('daily caps hold across a batch', async () => {
  const ses = new FakeSender();
  const o = await runOutbox([row({ id: 'a' }), row({ id: 'b' }), row({ id: 'c' })], 'x', { ses }, state({ sesDailyCap: 2 }));
  assert.deepEqual(o.map((x) => x.status), ['sent', 'sent', 'held']);
});
