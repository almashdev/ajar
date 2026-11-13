import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeSender, inQuiet, resendSender, retryDelayMs, runOutbox, unsubscribeHeaders, type OutboxRow, type OutboxState } from './outbox.ts';

const row = (o: Partial<OutboxRow> = {}): OutboxRow => ({ id: 'r1', to: 'Pat@Example.test', subject: 'Hi', html: '<p>x</p>', text: 'x', category: 'transactional', attempts: 0, ...o });
const state = (o: Partial<OutboxState> = {}): OutboxState => ({ now: Date.UTC(2026, 10, 12, 15, 0), suppressed: new Set(), sesUsedToday: 0, sesDailyCap: 10, sesEnabled: true, resendUsedToday: 0, resendDailyCap: 100, ...o });

test('SES first, Resend when SES is full or off, nothing for marketing on Resend', async () => {
  const ses = new FakeSender(), rs = new FakeSender();
  let o = await runOutbox([row()], 'Shop <hi@example.test>', { ses, resend: rs }, state());
  assert.equal(o[0]!.status, 'sent'); assert.equal(ses.sent.length, 1);
  o = await runOutbox([row()], 'x', { ses, resend: rs }, state({ sesUsedToday: 10 })); assert.equal((o[0] as { provider: string }).provider, 'resend');
  o = await runOutbox([row({ category: 'marketing', unsubscribeUrl: 'https://example.test/u/1' })], 'x', { ses, resend: rs }, state({ sesEnabled: false })); assert.deepEqual(o[0], { id: 'r1', status: 'held', reason: 'no_provider' });
});

test('suppression, quiet hours for marketing, unsubscribe link required, headers added', async () => {
  const ses = new FakeSender();
  const q = { from: 21, until: 8, offsetMinutes: -300 };
  assert.equal(inQuiet(Date.UTC(2026, 10, 12, 3, 0), q), true); assert.equal(inQuiet(Date.UTC(2026, 10, 12, 15, 0), q), false);
  let o = await runOutbox([row()], 'x', { ses }, state({ suppressed: new Set(['pat@example.test']) })); assert.equal(o[0]!.status, 'suppressed');
  o = await runOutbox([row({ category: 'marketing', unsubscribeUrl: 'u' })], 'x', { ses }, state({ now: Date.UTC(2026, 10, 12, 3, 0), quiet: q })); assert.deepEqual(o[0], { id: 'r1', status: 'held', reason: 'quiet_hours' });
  o = await runOutbox([row({ category: 'marketing' })], 'x', { ses }, state()); assert.equal(o[0]!.status, 'failed');
  await runOutbox([row({ category: 'marketing', unsubscribeUrl: 'https://example.test/u/1' })], 'x', { ses }, state());
  assert.equal(ses.sent[0]!.headers!['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click'); assert.deepEqual(unsubscribeHeaders('u')['List-Unsubscribe'], '<u>');
});

test('a failure backs off and finally gives up; a bad address does not try the second provider', async () => {
  const ses = new FakeSender(), rs = new FakeSender(); ses.failWith = { error: 'down', kind: 'account' }; rs.failWith = { error: 'also down' };
  let o = await runOutbox([row({ attempts: 1 })], 'x', { ses, resend: rs }, state()); assert.deepEqual(o[0], { id: 'r1', status: 'retry', retryAt: state().now + 5 * 60_000, error: 'also down' });
  o = await runOutbox([row({ attempts: 5 })], 'x', { ses, resend: rs }, state()); assert.equal(o[0]!.status, 'failed');
  ses.failWith = { error: 'bad address', kind: 'email' }; rs.failWith = null;
  o = await runOutbox([row()], 'x', { ses, resend: rs }, state()); assert.equal(rs.sent.length, 0); assert.equal(o[0]!.status, 'retry');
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
