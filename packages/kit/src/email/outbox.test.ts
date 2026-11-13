import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeSender, inQuiet, resendSender, retryDelayMs, runOutbox, unsubscribeHeaders, type OutboxRow, type OutboxState } from './outbox.ts';

const row = (o: Partial<OutboxRow> = {}): OutboxRow => ({ id: 'r1', to: 'Pat@Example.test', subject: 'Hi', html: '<p>x</p>', text: 'x', category: 'transactional', attempts: 0, ...o });
const state = (o: Partial<OutboxState> = {}): OutboxState => ({ now: Date.UTC(2026, 10, 12, 15, 0), suppressed: new Set(), sesUsedToday: 0, sesDailyCap: 10, sesEnabled: true, resendUsedToday: 0, resendDailyCap: 100, ...o });

test('routing by category: transactional through SES, marketing through Resend, never the other way', async () => {
  const mk = (id: string, category: string) => row({ id, category: category as OutboxRow['category'], unsubscribeUrl: category === 'marketing' ? 'https://example.test/u/1' : undefined });
  const ses = new FakeSender(), rs = new FakeSender();
  const cats = ['transactional', 'booking', 'payment', 'account', 'staff', 'owner', 'order', 'marketing'];
  let o = await runOutbox(cats.map((c) => mk(c, c)), 'Shop <hi@example.test>', { ses, resend: rs }, state({ sesDailyCap: 50 }));
  assert.deepEqual(o.map((x) => [x.id, (x as { provider?: string }).provider]), cats.map((c) => [c, c === 'marketing' ? 'resend' : 'ses']));
  assert.equal(ses.sent.length, 7); assert.equal(rs.sent.length, 1);
  // SES full, off or resting: transactional mail waits, it does not use up the marketing provider
  for (const st of [state({ sesUsedToday: 10 }), state({ sesEnabled: false }), state({ sesResting: true })]) {
    o = await runOutbox([row()], 'x', { ses, resend: rs }, st); assert.deepEqual(o[0], { id: 'r1', status: 'held', reason: 'no_provider' });
  }
  // unless the business turned the fallback on
  o = await runOutbox([row()], 'x', { ses, resend: rs }, state({ sesUsedToday: 10, transactionalFallback: true })); assert.equal((o[0] as { provider: string }).provider, 'resend');
  // marketing with no Resend (no key, or over the free plan): held, and SES is never tried, even with the fallback on
  const before = ses.sent.length;
  o = await runOutbox([mk('m', 'marketing')], 'x', { ses }, state({ transactionalFallback: true })); assert.deepEqual(o[0], { id: 'm', status: 'held', reason: 'no_provider' });
  o = await runOutbox([mk('m', 'marketing')], 'x', { ses, resend: rs }, state({ resendUsedToday: 100 })); assert.deepEqual(o[0], { id: 'm', status: 'held', reason: 'no_provider' });
  rs.failWith = { error: 'resend is down' };
  o = await runOutbox([mk('m', 'marketing')], 'x', { ses, resend: rs }, state({ transactionalFallback: true })); assert.equal(o[0]!.status, 'retry');
  assert.equal(ses.sent.length, before, 'no marketing reached SES');
  assert.ok(ses.sent.every((m) => !m.headers?.['List-Unsubscribe']));
});

test('a row without a known category is failed, not sent', async () => {
  const ses = new FakeSender(), rs = new FakeSender();
  for (const category of [undefined, '', 'digest', 'newsletter']) {
    const o = await runOutbox([row({ category: category as never })], 'x', { ses, resend: rs }, state({ transactionalFallback: true }));
    assert.equal(o[0]!.status, 'failed', String(category));
  }
  assert.equal(ses.sent.length + rs.sent.length, 0);
});

test('unsubscribed people never get marketing and still get transactional mail', async () => {
  const ses = new FakeSender(), rs = new FakeSender();
  const st = state({ unsubscribed: new Set(['pat@example.test']), transactionalFallback: true });
  const o = await runOutbox([row({ id: 'm', category: 'marketing', unsubscribeUrl: 'https://example.test/u/1' }), row({ id: 'm2', to: ' PAT@example.test ', category: 'marketing', unsubscribeUrl: 'https://example.test/u/1' }),
    row({ id: 'b', category: 'booking' }), row({ id: 'other', to: 'sam@example.test', category: 'marketing', unsubscribeUrl: 'https://example.test/u/2' })], 'x', { ses, resend: rs }, st);
  assert.deepEqual(o.map((x) => x.status), ['suppressed', 'suppressed', 'sent', 'sent']);
  assert.deepEqual(rs.sent.map((m) => m.to), ['sam@example.test']); assert.deepEqual(ses.sent.map((m) => m.to), ['Pat@Example.test']);
  // a bounce or complaint stops everything
  const o2 = await runOutbox([row({ category: 'payment' })], 'x', { ses, resend: rs }, state({ suppressed: new Set(['pat@example.test']) })); assert.equal(o2[0]!.status, 'suppressed');
});

test('suppression, quiet hours for marketing, unsubscribe link required, headers added', async () => {
  const ses = new FakeSender(), resend = new FakeSender();
  const q = { from: 21, until: 8, offsetMinutes: -300 };
  assert.equal(inQuiet(Date.UTC(2026, 10, 12, 3, 0), q), true); assert.equal(inQuiet(Date.UTC(2026, 10, 12, 15, 0), q), false);
  let o = await runOutbox([row()], 'x', { ses }, state({ suppressed: new Set(['pat@example.test']) })); assert.equal(o[0]!.status, 'suppressed');
  o = await runOutbox([row({ category: 'marketing', unsubscribeUrl: 'u' })], 'x', { ses, resend }, state({ now: Date.UTC(2026, 10, 12, 3, 0), quiet: q })); assert.deepEqual(o[0], { id: 'r1', status: 'held', reason: 'quiet_hours' });
  o = await runOutbox([row({ category: 'marketing' })], 'x', { ses, resend }, state()); assert.equal(o[0]!.status, 'failed');
  await runOutbox([row({ category: 'marketing', unsubscribeUrl: 'https://example.test/u/1' })], 'x', { ses, resend }, state());
  assert.equal(ses.sent.length, 0);
  assert.equal(resend.sent[0]!.headers!['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click'); assert.deepEqual(unsubscribeHeaders('u')['List-Unsubscribe'], '<u>');
});

test('a failure backs off and finally gives up; a bad address does not try the second provider', async () => {
  const ses = new FakeSender(), rs = new FakeSender(); ses.failWith = { error: 'down', kind: 'account' }; rs.failWith = { error: 'also down' };
  const fb = { transactionalFallback: true };
  let o = await runOutbox([row({ attempts: 1 })], 'x', { ses, resend: rs }, state(fb)); assert.deepEqual(o[0], { id: 'r1', status: 'retry', retryAt: state().now + 5 * 60_000, error: 'also down' });
  o = await runOutbox([row({ attempts: 5 })], 'x', { ses, resend: rs }, state(fb)); assert.equal(o[0]!.status, 'failed');
  ses.failWith = { error: 'bad address', kind: 'email' }; rs.failWith = null;
  o = await runOutbox([row()], 'x', { ses, resend: rs }, state(fb)); assert.equal(rs.sent.length, 0); assert.equal(o[0]!.status, 'retry');
  assert.equal(retryDelayMs(1), 60_000); assert.equal(retryDelayMs(99), 360 * 60_000);
});

test('daily caps hold across a batch', async () => {
  const ses = new FakeSender();
  const o = await runOutbox([row({ id: 'a' }), row({ id: 'b' }), row({ id: 'c' })], 'x', { ses }, state({ sesDailyCap: 2 }));
  assert.deepEqual(o.map((x) => x.status), ['sent', 'sent', 'held']);
});

test('the Resend adapter posts JSON with a bearer key and reads the id or the error', async () => {
  let seen: { url: string; init: RequestInit } | null = null;
  const ok = resendSender('k', (async (url: string, init: RequestInit) => { seen = { url, init }; return new Response(JSON.stringify({ id: 'abc' }), { status: 200 }); }) as unknown as typeof fetch);
  assert.deepEqual(await ok.send({ from: 'a@b.test', to: 'c@d.test', subject: 's', html: 'h', text: 't' }), { id: 'abc' });
  assert.equal((seen!.init.headers as Record<string, string>).authorization, 'Bearer k');
  const bad = resendSender('k', (async () => new Response(JSON.stringify({ message: 'slow down' }), { status: 429 })) as unknown as typeof fetch);
  assert.deepEqual(await bad.send({ from: 'a@b.test', to: 'c@d.test', subject: 's', html: 'h', text: 't' }), { error: 'slow down', kind: 'throttle' });
});
