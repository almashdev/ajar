// Kit calls (reference platform release 50, 5010): LiveKit's access token and webhook check, with node:crypto only (no
// SDK). A token is a JWT (HS256) signed with the media server's API secret: who (sub, name), which room and what they may
// do there (the video grant), for ten minutes to connect (LiveKit renews it while connected). The media server checks
// it; nothing else is trusted. One LiveKit on the Almash server serves every build: each build gets its own key and
// secret pair there, and its rooms carry the build's prefix, so builds never meet in a room.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { CallRole } from './adapter.ts';

export interface Grant { room: string; identity: string; name: string; role: CallRole }

/** Everyone talks, shows a camera, shares a screen and chats; the presenter and the interviewer also moderate. */
export function videoGrant(g: Grant): Record<string, unknown> {
  const admin = g.role === 'presenter' || g.role === 'host';
  return { room: g.room, roomJoin: true, canPublish: true, canSubscribe: true, canPublishData: true, canUpdateOwnMetadata: true, roomAdmin: admin,
    canPublishSources: ['camera', 'microphone', 'screen_share', 'screen_share_audio'] };
}

export const TOKEN_SECONDS = 10 * 60;
export const ROOM = /^[a-z0-9-]{6,80}$/;
export const IDENTITY = /^(u|g)-[0-9a-f-]{36}$/;

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url');

/** An HS256 JWT of these claims. */
export function signHs256(claims: Record<string, unknown>, secret: string): string {
  const head = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify(claims));
  const sig = createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url');
  return `${head}.${body}.${sig}`;
}

/** The claims of an HS256 JWT signed with this secret, inside its time (60 s of clock slack); null otherwise. */
export function verifyHs256(token: string, secret: string, now = Date.now()): Record<string, unknown> | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [h, b, s] = parts as [string, string, string];
  try {
    const head = JSON.parse(Buffer.from(h, 'base64url').toString('utf8')) as { alg?: string };
    if (head.alg !== 'HS256') return null;
    const want = createHmac('sha256', secret).update(`${h}.${b}`).digest();
    const got = Buffer.from(s, 'base64url');
    if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
    const c = JSON.parse(Buffer.from(b, 'base64url').toString('utf8')) as Record<string, unknown>;
    const t = Math.floor(now / 1000);
    if (typeof c.exp === 'number' && t > c.exp + 60) return null;
    if (typeof c.nbf === 'number' && t < c.nbf - 60) return null;
    return c;
  } catch { return null; }
}

/** A short token for one person and one room. */
export function mintToken(key: string, secret: string, g: Grant, now = Date.now()): string {
  if (!ROOM.test(g.room)) throw new Error('bad room');
  if (!IDENTITY.test(g.identity)) throw new Error('bad identity');
  if (!key || secret.length < 32) throw new Error('calls: the LiveKit key and a secret of 32 characters or more are needed');
  const t = Math.floor(now / 1000);
  return signHs256({ iss: key, sub: g.identity, nbf: t - 5, iat: t, exp: t + TOKEN_SECONDS, jti: `${g.identity}:${t}`, name: g.name.slice(0, 80),
    video: videoGrant(g), metadata: JSON.stringify({ role: g.role }) }, secret);
}

/** A webhook from the media server: its Authorization is a JWT by our key and secret whose sha256 claim is the body's. */
export function verifyWebhook(key: string, secret: string, body: string, auth: string | null | undefined, now = Date.now()): boolean {
  const tok = (auth ?? '').replace(/^Bearer\s+/i, '').trim();
  if (!tok || !key || !secret) return false;
  const c = verifyHs256(tok, secret, now);
  if (!c || c.iss !== key) return false;
  return typeof c.sha256 === 'string' && c.sha256 === createHash('sha256').update(body).digest('base64');
}

export interface CallEvent { room: string; identity: string; event: 'joined' | 'left'; at: string }
/** The webhook events that move attendance: a person joined or left a room. Anything else: null. */
export function webhookEvent(body: unknown): CallEvent | null {
  const b = body as { event?: string; room?: { name?: string }; participant?: { identity?: string }; createdAt?: string | number };
  const ev = b?.event === 'participant_joined' ? 'joined' : b?.event === 'participant_left' ? 'left' : null;
  const room = b?.room?.name, id = b?.participant?.identity;
  if (!ev || !room || !id || !IDENTITY.test(id)) return null;
  const s = Number(b.createdAt);
  return { room, identity: id, event: ev, at: new Date(Number.isFinite(s) && s > 0 ? s * 1000 : Date.now()).toISOString() };
}

// ------------------------------------------------------------------ the provider seam
export type CallsProvider = 'livekit' | 'fake' | 'off';
export interface CallsConfig { provider: CallsProvider; url: string | null; key: string | null; secret: string | null }

/** Off until configured: livekit only with CALLS_PROVIDER=livekit and its wss address, key and secret; fake only outside
 *  production (CI and local); anything else is off, and the page offers the outside call link instead. */
export function callsConfig(env: (k: string) => string | undefined, production = env('NODE_ENV') === 'production' && env('APP_ENV') !== 'test'): CallsConfig {
  const p = env('CALLS_PROVIDER');
  const url = env('LIVEKIT_URL') ?? '', key = env('LIVEKIT_API_KEY') ?? '', secret = env('LIVEKIT_API_SECRET') ?? '';
  if (p === 'livekit' && /^wss:\/\/[^\s/]+/.test(url) && key && secret.length >= 32) return { provider: 'livekit', url, key, secret };
  if (p === 'fake' && !production) return { provider: 'fake', url: null, key: null, secret: null };
  return { provider: 'off', url: null, key: null, secret: null };
}

export interface CallTicket { provider: CallsProvider; url: string | null; token: string | null; room: string; identity: string; name: string; role: CallRole }
/** The ticket the page joins with (a token only for livekit). */
export function ticketFor(cfg: CallsConfig, g: Grant, now = Date.now()): CallTicket {
  const token = cfg.provider === 'livekit' ? mintToken(cfg.key!, cfg.secret!, g, now) : null;
  return { provider: cfg.provider, url: cfg.url, token, ...g };
}

/** A room name with the build's prefix (so one LiveKit serves every Almash build without their rooms meeting). */
export function roomName(prefix: string, kind: string, id: string): string {
  const r = `${prefix}-${kind}-${id}`.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/-+/g, '-').slice(0, 80).replace(/-$/, '');
  if (!ROOM.test(r)) throw new Error('bad room');
  return r;
}
