import { createHmac, timingSafeEqual } from 'node:crypto';

// The shared phone line's provider (Quo, formerly OpenPhone) webhook (from CarmaCars src/features/phone/webhook.ts,
// migration 0085, r48). Verify on the RAW body, then read the delivery into one event the hub records.
//
// Two signature schemes exist (Quo's docs, "Validate webhook signatures" and "Migrate from legacy webhooks"):
//   current (webhooks made with POST /webhooks and Quo-Api-Version 2026-03-30, the ones `ensureWebhook` makes):
//     headers webhook-id, webhook-timestamp (Unix seconds), webhook-signature ("v1,<base64>" entries, space separated);
//     HMAC-SHA256 over "<id>.<timestamp>.<raw body>" with the key "whsec_<base64>" (prefix removed, base64 decoded).
//   legacy (webhooks made in the Quo app or the old /v1/webhooks endpoints):
//     header openphone-signature "hmac;1;<timestamp>;<base64>" (comma separated if several); HMAC-SHA256 over
//     "<timestamp>.<raw body>" with the base64-decoded signing secret.
// Both fail closed: no secret, no header, a timestamp outside the tolerance or no matching signature is refused.

export const QUO_TOLERANCE_SECONDS = 300;

function keyBytes(secret: string): Buffer | null {
  const b = Buffer.from(secret.trim().replace(/^whsec_/, '').replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  return b.length ? b : null;
}
const hmac = (key: Buffer, data: string): Buffer => createHmac('sha256', key).update(data).digest();
const same = (given: string, want: Buffer): boolean => {
  const g = Buffer.from(given, 'base64');
  return g.length === want.length && timingSafeEqual(g, want);
};

export type HeaderGet = (name: string) => string | null | undefined;
export interface QuoVerified { ok: boolean; scheme?: 'current' | 'legacy'; id?: string; reason?: 'no_secret' | 'timestamp' | 'signature' | 'no_header' }

/** Checks a delivery against one or more secrets (a rotated key and the previous one, or the env and the stored key). */
export function verifyQuo(o: { rawBody: string; get: HeaderGet; secrets: ReadonlyArray<string | null | undefined>; nowSeconds?: number }): QuoVerified {
  const keys = o.secrets.filter((s): s is string => !!s && !!s.trim()).map(keyBytes).filter((k): k is Buffer => !!k);
  if (!keys.length) return { ok: false, reason: 'no_secret' };
  const now = o.nowSeconds ?? Math.floor(Date.now() / 1000);
  const id = o.get('webhook-id'), ts = o.get('webhook-timestamp'), sig = o.get('webhook-signature');
  if (id && ts && sig) {
    const t = Number(ts);
    if (!/^\d+$/.test(ts) || Math.abs(now - t) > QUO_TOLERANCE_SECONDS) return { ok: false, reason: 'timestamp' };
    const given = sig.split(' ').map((e) => e.split(',')).filter(([v, s]) => v === 'v1' && !!s).map(([, s]) => s!);
    for (const k of keys) {
      const want = hmac(k, `${id}.${ts}.${o.rawBody}`);
      if (given.some((g) => same(g, want))) return { ok: true, scheme: 'current', id };
    }
    return { ok: false, reason: 'signature' };
  }
  const legacy = o.get('openphone-signature');
  if (legacy) {
    // several parts (a rotation): a stale part is skipped, never the end of the check
    let stale = false;
    for (const part of legacy.split(',')) {
      const [scheme, version, stamp, s] = part.trim().split(';');
      if (scheme !== 'hmac' || version !== '1' || !stamp || !s || !/^\d+$/.test(stamp)) continue;
      const n = Number(stamp);
      const secs = n > 1e11 ? Math.floor(n / 1000) : n;
      if (Math.abs(now - secs) > QUO_TOLERANCE_SECONDS) { stale = true; continue; }
      for (const k of keys) if (same(s, hmac(k, `${stamp}.${o.rawBody}`))) return { ok: true, scheme: 'legacy' };
    }
    return { ok: false, reason: stale ? 'timestamp' : 'signature' };
  }
  return { ok: false, reason: 'no_header' };
}

/** Signs a body the current way (tests and local deliveries). */
export function signQuo(rawBody: string, secret: string, id: string, ts = Math.floor(Date.now() / 1000)): Record<string, string> {
  const k = keyBytes(secret);
  if (!k) throw new Error('bad secret');
  return { 'webhook-id': id, 'webhook-timestamp': String(ts), 'webhook-signature': `v1,${hmac(k, `${id}.${ts}.${rawBody}`).toString('base64')}` };
}
/** Signs a body the legacy way (timestamp in milliseconds). */
export function signQuoLegacy(rawBody: string, secret: string, tsMs = Date.now()): Record<string, string> {
  const k = keyBytes(secret);
  if (!k) throw new Error('bad secret');
  return { 'openphone-signature': `hmac;1;${tsMs};${hmac(k, `${tsMs}.${rawBody}`).toString('base64')}` };
}

// ---------------------------------------------------------------- the payload
/** One delivery in the shape the hub records (app.comms_record). The caller is the outside party (`their_number`). */
export interface QuoEvent {
  event_id: string | null;
  type: string;
  kind: 'call' | 'text';
  /** the call's id for every call event (recording, transcript, summary and voicemail name the call), the message id for a text */
  quo_id: string | null;
  direction: 'in' | 'out';
  their_number: string | null;
  /** our side: the line's number when the payload names it */
  line_number: string | null;
  phone_number_id: string | null;
  user_id: string | null;
  text: string | null;
  status: string | null;
  error_code: string | null;
  media: Array<{ url: string; type: string | null }>;
  at: string | null;
  answered_at: string | null;
  completed_at: string | null;
  duration: number | null;
  missed: boolean;
  recordings: Array<{ id: string | null; url: string; duration: number | null; type: string | null }>;
  summary: string[];
  next_steps: string[];
  transcript: Array<{ who: 'us' | 'them'; text: string; start: number | null; end: number | null }>;
  voicemail_text: string | null;
  voicemail_url: string | null;
}

export const QUO_EVENTS = ['message.received', 'message.delivered', 'message.failed', 'message.undelivered', 'call.ringing', 'call.answered',
  'call.completed', 'call.missed', 'call.forwarded', 'call.recording.completed', 'call.summary.completed', 'call.transcript.completed', 'call.voicemail.completed'] as const;
const HANDLED = new Set<string>(QUO_EVENTS);

// call statuses that mean nobody answered an incoming call (legacy: "no-answer", "missed"; current: "missed", "unanswered")
const MISSED = new Set(['missed', 'no-answer', 'no_answer', 'unanswered', 'abandoned', 'busy', 'canceled', 'cancelled']);

type J = Record<string, unknown>;
const obj = (v: unknown): J => (v && typeof v === 'object' && !Array.isArray(v) ? (v as J) : {});
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() && Number.isFinite(Number(v)) ? Number(v) : null);
// Quo sends some durations with decimals (12.345678): the hub keeps whole seconds
const secs = (v: unknown): number | null => { const n = num(v); return n === null || n > 1e7 ? null : Math.max(0, Math.round(n)); };
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const strs = (v: unknown): string[] => arr(v).map(str).filter((x): x is string => !!x);
/** An ISO time Quo sent, or null when it is not one (so a bad value never reaches the database). */
const iso = (v: unknown): string | null => { const t = str(v); if (!t || t.length > 40) return null; const ms = Date.parse(t); return Number.isFinite(ms) && ms > 946684800000 && ms < 4102444800000 ? new Date(ms).toISOString() : null; };
const https = (v: unknown): string | null => { const s = str(v); return s && /^https:\/\/[^\s]+$/.test(s) && s.length <= 2000 ? s : null; };
/** "+16475550100" from what Quo wrote; null when it is not a phone number. */
export function quoE164(v: unknown): string | null {
  const s = str(v); if (!s) return null;
  const d = s.replace(/[^0-9]/g, '');
  if (/^[2-9]\d{9}$/.test(d)) return `+1${d}`;
  if (/^1[2-9]\d{9}$/.test(d)) return `+${d}`;
  return s.startsWith('+') && d.length >= 8 && d.length <= 15 ? `+${d}` : null;
}

/** Reads one delivery (current envelope data.resource/data.context, or legacy data.object). Null when it is not an event
 *  the hub keeps (acknowledge and ignore). `lineNumbers` are the shared line's numbers: they tell our side from theirs. */
export function parseQuo(raw: string, deliveryId?: string | null, lineNumbers: readonly string[] = []): QuoEvent | null {
  let b: J;
  try { b = obj(JSON.parse(raw)); } catch { return null; }
  const type = str(b.type);
  if (!type || !HANDLED.has(type)) return null;
  const data = obj(b.data);
  const legacy = 'object' in data && !('resource' in data);
  const r = legacy ? obj(data.object) : obj(data.resource);
  const c = legacy ? {} : obj(data.context);
  const ours = new Set(lineNumbers.map(quoE164).filter((x): x is string => !!x));
  const isOurs = (n: string | null) => !!n && ours.has(n);
  const isCall = type.startsWith('call.');
  const callId = isCall ? str(r.callId) ?? str(r.id) : null;
  const quoId = isCall ? callId : str(r.id);
  let dir: 'in' | 'out' = str(r.direction) === 'outgoing' || str(r.direction) === 'outbound' ? 'out' : 'in';
  if (type === 'call.missed') dir = 'in';
  let their: string | null = null, line: string | null = null;
  if (!isCall) {
    const sender = quoE164(c.senderIdentifier) ?? quoE164(r.from);
    const recips = [...strs(c.recipientIdentifiers), ...(Array.isArray(r.to) ? strs(r.to) : [str(r.to)].filter((x): x is string => !!x))].map(quoE164).filter((x): x is string => !!x);
    if (!str(r.direction)) dir = isOurs(sender) ? 'out' : 'in';
    their = dir === 'in' ? sender : recips.find((x) => !isOurs(x)) ?? recips[0] ?? null;
    line = dir === 'in' ? recips.find(isOurs) ?? recips[0] ?? null : sender;
  } else {
    const parts = obj(c.participants);
    their = strs(parts.external).map(quoE164).find((x) => !!x) ?? null;
    line = strs(parts.workspace).map(quoE164).find((x) => !!x) ?? null;
    if (!their) {
      // legacy call objects (and voicemails) carry from and to
      const from = quoE164(r.from), to = quoE164(Array.isArray(r.to) ? r.to[0] : r.to);
      their = dir === 'in' ? from : to;
      line ??= dir === 'in' ? to : from;
      if (!their || isOurs(their)) their = [from, to].find((x) => x && !isOurs(x)) ?? null;
      if (!their) their = strs(r.participants).map(quoE164).find((x) => x && !isOurs(x)) ?? null;
    }
  }
  if (!quoId || quoId.length > 128 || !their) return null;
  const status = str(r.status) ?? (type === 'call.missed' ? 'missed' : null);
  const answeredAt = iso(r.answeredAt);
  const missed = isCall && dir === 'in' && (type === 'call.missed' || (type === 'call.completed' && ((status !== null && MISSED.has(status)) || (!answeredAt && status !== 'answered' && status !== 'completed'))));
  const recordings = [...arr(r.recordings), ...(legacy ? arr(r.media) : [])].map(obj)
    .map((x) => ({ id: str(x.id), url: https(x.url) ?? '', duration: secs(x.duration), type: str(x.type) })).filter((x) => x.url).slice(0, 10);
  const dialogue = arr(r.dialogue).map(obj).map((d) => ({ who: (str(d.userId) || isOurs(quoE164(d.identifier)) ? 'us' : 'them') as 'us' | 'them', text: (str(d.content) ?? '').slice(0, 2000), start: num(d.start), end: num(d.end) }))
    .filter((d) => d.text).slice(0, 400);
  const vm = obj(r.voicemail);
  return {
    event_id: str(deliveryId) ?? str(b.id),
    type, kind: isCall ? 'call' : 'text', quo_id: quoId, direction: dir, their_number: their, line_number: line,
    phone_number_id: str(c.phoneNumberId) ?? str(r.phoneNumberId),
    user_id: str(c.userId) ?? str(r.userId),
    text: isCall ? null : (str(r.text) ?? str(r.body))?.slice(0, 1600) ?? null,
    status: status?.slice(0, 40) ?? null, error_code: str(r.errorCode)?.slice(0, 40) ?? null,
    media: isCall ? [] : arr(r.media).map(obj).map((m) => ({ url: https(m.url) ?? '', type: str(m.type) })).filter((m) => m.url).slice(0, 10),
    at: iso(r.createdAt), answered_at: answeredAt, completed_at: iso(r.completedAt), duration: secs(r.duration), missed, recordings,
    summary: strs(r.summary).slice(0, 20), next_steps: strs(r.nextSteps).slice(0, 20),
    transcript: type === 'call.transcript.completed' ? dialogue : [],
    voicemail_text: (type === 'call.voicemail.completed' ? str(r.transcript) : str(vm.transcript))?.slice(0, 4000) ?? null,
    voicemail_url: type === 'call.voicemail.completed' ? https(r.recordingUrl) : https(vm.url)
  };
}

/** The status the hub keeps for an event (hub.comms_event.status); null leaves the stored one as it is. */
export function quoStatus(e: QuoEvent): string | null {
  switch (e.type) {
    case 'call.ringing': return 'ringing';
    case 'call.answered': return 'answered';
    case 'call.missed': return 'missed';
    case 'call.completed': return e.missed ? 'missed' : 'ended';
    case 'message.received': return 'received';
    case 'message.delivered': return 'delivered';
    case 'message.failed': case 'message.undelivered': return 'failed';
    default: return null;
  }
}
