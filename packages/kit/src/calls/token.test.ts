import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { callsConfig, mintToken, roomName, signHs256, ticketFor, verifyHs256, verifyWebhook, videoGrant, webhookEvent, TOKEN_SECONDS } from './token.ts';

const ID = 'u-11111111-2222-3333-4444-555555555555';
const SECRET = 'secret-of-32-characters-at-least!!';
const claims = (t: string) => JSON.parse(Buffer.from(t.split('.')[1]!, 'base64url').toString('utf8')) as Record<string, unknown> & { video: Record<string, unknown> };

test('a short token for one person and one room', () => {
  const now = Date.parse('2026-11-25T18:00:00Z');
  const t = mintToken('APIkey1', SECRET, { room: 'hub-meeting-20261130', identity: ID, name: 'Sam', role: 'member' }, now);
  const c = claims(t);
  assert.equal(c.iss, 'APIkey1');
  assert.equal(c.sub, ID);
  assert.equal(c.exp, now / 1000 + TOKEN_SECONDS);
  assert.equal(c.video.room, 'hub-meeting-20261130');
  assert.equal(c.video.roomAdmin, false);
  assert.equal(JSON.parse(String(c.metadata)).role, 'member');
  assert.ok(verifyHs256(t, SECRET, now));
  assert.equal(verifyHs256(t, 'another-secret-of-32-characters-xx', now), null);
  assert.equal(verifyHs256(t, SECRET, now + 3_600_000), null);
  assert.throws(() => mintToken('k', SECRET, { room: 'Bad Room!', identity: ID, name: 'x', role: 'member' }));
  assert.throws(() => mintToken('k', SECRET, { room: 'iv-room-1', identity: 'admin', name: 'x', role: 'member' }));
  assert.throws(() => mintToken('k', 'short', { room: 'iv-room-1', identity: ID, name: 'x', role: 'member' }));
});

test('the presenter and the interviewer moderate; a guest does not', () => {
  assert.equal(videoGrant({ room: 'r', identity: ID, name: 'A', role: 'presenter' }).roomAdmin, true);
  assert.equal(videoGrant({ room: 'r', identity: ID, name: 'A', role: 'host' }).roomAdmin, true);
  assert.equal(videoGrant({ room: 'r', identity: ID, name: 'A', role: 'guest' }).roomAdmin, false);
});

test('the webhook is checked (key, secret, the body hash) and read', () => {
  const body = JSON.stringify({ event: 'participant_joined', room: { name: 'hub-meeting-20261130' }, participant: { identity: ID }, createdAt: 1764093600 });
  const h = createHash('sha256').update(body).digest('base64');
  const t = Math.floor(Date.now() / 1000);
  const sign = (sha: string, secret = SECRET, iss = 'key') => signHs256({ iss, sha256: sha, iat: t, exp: t + 300 }, secret);
  assert.equal(verifyWebhook('key', SECRET, body, `Bearer ${sign(h)}`), true);
  assert.equal(verifyWebhook('key', SECRET, body + ' ', sign(h)), false);
  assert.equal(verifyWebhook('key', SECRET, body, sign(h, 'other-secret-of-32-characters-yy')), false);
  assert.equal(verifyWebhook('key', SECRET, body, sign(h, SECRET, 'other')), false);
  assert.equal(verifyWebhook('key', SECRET, body, null), false);
  assert.deepEqual(webhookEvent(JSON.parse(body)), { room: 'hub-meeting-20261130', identity: ID, event: 'joined', at: '2025-11-25T18:00:00.000Z' });
  assert.equal(webhookEvent({ event: 'room_started', room: { name: 'x' } }), null);
});

test('off until configured; fake never in production', () => {
  const env = (o: Record<string, string>) => (k: string) => o[k];
  assert.equal(callsConfig(env({})).provider, 'off');
  assert.equal(callsConfig(env({ CALLS_PROVIDER: 'livekit', LIVEKIT_URL: 'wss://calls.example.test' })).provider, 'off');
  assert.equal(callsConfig(env({ CALLS_PROVIDER: 'livekit', LIVEKIT_URL: 'https://calls.example.test', LIVEKIT_API_KEY: 'k', LIVEKIT_API_SECRET: SECRET })).provider, 'off');
  const lk = callsConfig(env({ CALLS_PROVIDER: 'livekit', LIVEKIT_URL: 'wss://calls.example.test', LIVEKIT_API_KEY: 'k', LIVEKIT_API_SECRET: SECRET }));
  assert.equal(lk.provider, 'livekit');
  assert.ok(ticketFor(lk, { room: 'hub-meeting-1', identity: ID, name: 'Sam', role: 'member' }).token);
  assert.equal(callsConfig(env({ CALLS_PROVIDER: 'fake' }), false).provider, 'fake');
  assert.equal(callsConfig(env({ CALLS_PROVIDER: 'fake' }), true).provider, 'off');
  assert.equal(ticketFor(callsConfig(env({})), { room: 'hub-meeting-1', identity: ID, name: 'Sam', role: 'member' }).token, null);
});

test('rooms carry the build prefix', () => {
  assert.equal(roomName('hub', 'meeting', '2026-11-30'), 'hub-meeting-2026-11-30');
  assert.equal(roomName('boook', 'Interview', 'A B'), 'boook-interview-a-b');
});
