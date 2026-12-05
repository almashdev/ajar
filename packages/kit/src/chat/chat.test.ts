import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runAgent, type BrandChat, type ModelCall, type Step } from './agent.ts';
import { amountsIn, checkReply, escalationFor, tidy } from './guardrails.ts';
import { localModel } from './model.ts';
import { handoffFor } from './reply-path.ts';

const brand: BrandChat = {
  brand: 'ExampleCo', about: 'the ExampleCo assistant on example.test, a cleaning company.',
  facts: () => 'Visit price: from $120.00. Hours: 9 to 5.', allowed: () => ({ cents: [12000], percents: [] }),
  faqs: [{ topic: 'hours', test: /\bhours\b/, reply: () => 'We are open 9 to 5.' }],
  tools: { quote: { description: 'price for a size', run: async () => ({ ok: true, note: 'total_cents 15000', values: { total_cents: 15000 } }) } },
  lead: async (a) => (a.email ? { ok: true, reference: 'R-1' } : { ok: false, missing: 'email' })
};
const steps = (...s: Step[]): ModelCall => { let i = 0; return async () => ({ ok: true, data: s[Math.min(i++, s.length - 1)]!, usage: { inputTokens: 1, outputTokens: 1 }, model: 'stub' }); };
const input = { history: [], text: 'How much for a small house?' };

test('amounts and escalation', () => {
  assert.deepEqual(amountsIn('It is $1,234.56 or 59 dollars'), [123456, 5900]);
  assert.equal(escalationFor('I want to speak to a manager'), 'person');
  assert.equal(escalationFor('what are your hours'), null);
});
test('a reply with an unknown amount is refused', () => {
  const ctx = { allowedCents: new Set([12000]), allowedPercents: new Set<number>(), neverSay: [] };
  assert.equal(checkReply('It costs $99.00.', ctx).ok, false);
  assert.equal(checkReply('From $120.00.', ctx).ok, true);
  assert.equal(tidy('a \u2014 b', 'ExampleCo'), 'a, b');
});
test('faq needs no model call', async () => {
  const r = await runAgent(brand, steps(), { history: [], text: 'what are your hours' });
  assert.equal(r.model, 'faq'); assert.match(r.reply!, /9 to 5/);
});
test('tool result amounts may be repeated, others not', async () => {
  const ok = await runAgent(brand, steps({ action: 'tool', tool: 'quote', args: {} }, { action: 'reply', reply: 'That is $150.00.' }), input);
  assert.match(ok.reply!, /\$150/);
  const bad = await runAgent(brand, steps({ action: 'reply', reply: 'That is $150.00.' }), input);
  assert.ok(bad.handoff);
});
test('lead needs an email, then thanks', async () => {
  const r = await runAgent(brand, steps({ action: 'start_request', name: 'Sam Lee' }, { action: 'start_request', name: 'Sam Lee', email: 'sam@example.test' }), input);
  assert.match(r.reply!, /R-1/);
});
test('model failure hands over with a note', async () => {
  const fail: ModelCall = async () => ({ ok: false, reason: 'timeout', message: 'slow' });
  const r = await runAgent(brand, fail, input);
  assert.equal(r.ok, false);
  assert.match(handoffFor(r).note!, /could not reply/);
});
test('local model parses a step and reports bad JSON', async () => {
  const f = (body: string) => (async () => new Response(JSON.stringify({ message: { content: body } }), { status: 200 })) as unknown as typeof fetch;
  const good = await localModel({ base: 'http://x', model: 'm', schema: {}, fetch: f('{"action":"reply","reply":"hi"}') })('s', 'p');
  assert.equal(good.ok, true);
  const bad = await localModel({ base: 'http://x', model: 'm', schema: {}, fetch: f('nope') })('s', 'p');
  assert.equal(bad.ok, false);
});

import { visitorAction, staffAction, type ChatDb } from './server.ts';
const tok = 'a'.repeat(64);
const mkdb = (st: Record<string, unknown>) => {
  const calls: string[] = [];
  const db: ChatDb = {
    open: async () => ({ ok: true, token: tok }), poll: async () => ({ ok: true, status: 'ai', messages: [] }), typing: async () => true,
    visitorMessage: async () => st, aiReply: async (_t, p) => { calls.push('aiReply:' + (p.body ?? 'null')); return { ok: true }; },
    handoff: async (_t, r) => { calls.push('handoff:' + r); return { ok: true }; }, contact: async () => ({ ok: true }), staffNote: async (_t, n) => { calls.push('note'); return { ok: true, n }; }
  };
  return { db, calls };
};
test('visitor send: the assistant replies and the reply is stored', async () => {
  const { db, calls } = mkdb({ ok: true, ai: true, history: [] });
  await visitorAction({ db, answer: async () => ({ ok: true, usage: { inputTokens: 0, outputTokens: 0 }, reply: 'Hello', meta: { tools: [] } }) }, { action: 'send', token: tok, text: 'hi' });
  assert.deepEqual(calls, ['aiReply:Hello']);
});
test('visitor send: no reply hands over with a note', async () => {
  const { db, calls } = mkdb({ ok: true, ai: true, history: [] });
  await visitorAction({ db, answer: async () => ({ ok: false, error: 'timeout: slow', usage: { inputTokens: 0, outputTokens: 0 }, meta: { tools: [] } }) }, { action: 'send', token: tok, text: 'hi' });
  assert.deepEqual(calls, ['aiReply:null', 'note', 'handoff:the assistant is not available']);
});
test('visitor send: a chat a person has taken is not answered by the assistant', async () => {
  const { db, calls } = mkdb({ ok: true, ai: false });
  await visitorAction({ db, answer: async () => { throw new Error('must not run'); } }, { action: 'send', token: tok, text: 'hi' });
  assert.deepEqual(calls, []);
});
test('visitor: a bad token and an unknown action', async () => {
  const { db } = mkdb({});
  assert.equal((await visitorAction({ db, answer: async () => { throw new Error('x'); } }, { action: 'poll', token: 'bad' })).error, 'not_found');
  assert.equal((await visitorAction({ db, answer: async () => { throw new Error('x'); } }, { action: 'zzz', token: tok })).error, 'action');
});
test('staff: unknown actions are refused; errors become answers', async () => {
  const db = { inbox: async () => ({ chats: [] }), counts: async () => ({}), thread: async () => { throw new Error('No such chat'); }, act: async () => ({ ok: true }) };
  assert.equal((await staffAction(db, 'u', { action: 'drop' })).error, 'action');
  assert.equal((await staffAction(db, 'u', { action: 'thread', id: 'x' })).error, 'No such chat');
});
