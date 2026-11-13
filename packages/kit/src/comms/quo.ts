import { createHmac, timingSafeEqual } from 'node:crypto';

// The shared phone line's provider (Quo, formerly OpenPhone) webhook. Verify on the RAW body, then normalise to a small
// event the rest of the kit understands. Failing closed: no secret, no header, bad format or a stale timestamp is a refusal.
// Header: openphone-signature: hmac;1;<timestamp ms>;<base64 digest>, digest = HMAC-SHA256(base64decode(secret), `${timestamp}.${body}`).

export type QuoVerify = { ok: true } | { ok: false; reason: 'no_secret' | 'no_header' | 'bad_format' | 'stale' | 'bad_signature' };
export function verifyQuo(o: { secret: string | undefined; header: string | null | undefined; rawBody: string; now?: number; toleranceMs?: number }): QuoVerify {
  if (!o.secret) return { ok: false, reason: 'no_secret' };
  if (!o.header) return { ok: false, reason: 'no_header' };
  const p = o.header.split(';');
  if (p.length !== 4 || p[0] !== 'hmac' || p[1] !== '1' || !/^\d+$/.test(p[2]!)) return { ok: false, reason: 'bad_format' };
  if (Math.abs((o.now ?? Date.now()) - Number(p[2])) > (o.toleranceMs ?? 300_000)) return { ok: false, reason: 'stale' };
  const want = createHmac('sha256', Buffer.from(o.secret, 'base64')).update(`${p[2]}.${o.rawBody}`).digest();
  const got = Buffer.from(p[3]!, 'base64');
  return got.length === want.length && timingSafeEqual(got, want) ? { ok: true } : { ok: false, reason: 'bad_signature' };
}
export const signQuoForTest = (secret: string, rawBody: string, ts: number): string => `hmac;1;${ts};${createHmac('sha256', Buffer.from(secret, 'base64')).update(`${ts}.${rawBody}`).digest('base64')}`;

export type PhoneEvent =
  | { kind: 'call'; id: string; phase: 'ringing' | 'answered' | 'ended'; missed: boolean; direction: 'in' | 'out'; number: string; line: string; at: number; answeredAt: number | null; endedAt: number | null; userId: string | null }
  | { kind: 'message'; id: string; direction: 'in' | 'out'; number: string; line: string; at: number; body: string };

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const time = (v: unknown): number | null => { const t = typeof v === 'string' ? Date.parse(v) : NaN; return Number.isFinite(t) ? t : null; };
const s = (v: unknown): string => (typeof v === 'string' ? v : '');

/** The caller is the far end: `from` for inbound, `to` for outbound. Unknown event types return null (acknowledge and ignore). */
export function parseQuo(raw: string): PhoneEvent | null {
  let j: Record<string, unknown>;
  try { j = obj(JSON.parse(raw)); } catch { return null; }
  const type = s(j.type), o = obj(obj(j.data).object);
  const direction = s(o.direction) === 'outgoing' || s(o.direction) === 'outbound' ? 'out' : 'in';
  const number = direction === 'in' ? s(o.from) : (Array.isArray(o.to) ? s(o.to[0]) : s(o.to));
  const line = direction === 'in' ? (Array.isArray(o.to) ? s(o.to[0]) : s(o.to)) : s(o.from);
  const id = s(o.id) || s(j.id);
  if (!id || !number) return null;
  if (type.startsWith('call.')) {
    const status = s(o.status);
    const missed = type === 'call.completed' && ['missed', 'no-answer', 'voicemail', 'canceled'].includes(status);
    const phase = type === 'call.ringing' ? 'ringing' : type === 'call.completed' ? 'ended' : 'answered';
    return { kind: 'call', id, phase, missed, direction, number, line, at: time(o.createdAt) ?? Date.now(), answeredAt: time(o.answeredAt), endedAt: time(o.completedAt), userId: s(o.userId) || null };
  }
  if (type === 'message.received' || type === 'message.delivered') return { kind: 'message', id, direction: type === 'message.received' ? 'in' : 'out', number, line, at: time(o.createdAt) ?? Date.now(), body: s(o.text) || s(o.body) };
  return null;
}
