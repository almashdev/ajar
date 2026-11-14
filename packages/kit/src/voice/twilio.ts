// Calls in the browser through Twilio Voice (ported from the reference rental platform's release 44, migration 2790).
// Pure functions only: no imports, so they run in Node, in the browser and in the unit tests (voice.test.ts).
// Only Twilio's documented REST API, access token format and TwiML are used.
//   Outgoing: the staff browser connects through a TwiML App whose Voice URL is the hub's client webhook; the webhook
//   checks Twilio's signature, our own per-call token and that the browser is the staff member who started the call, then
//   dials the person with the shared line's number as caller ID (bridgeTwiml).
//   Incoming (optional, only when the shared number's voice is pointed at Twilio): the browsers of the staff online ring
//   together (ringBrowsersTwiml); nobody online or nobody answered gives a short message or a forward (noAnswerTwiml).
// Every webhook is checked against X-Twilio-Signature (HMAC-SHA1 of the full URL followed by every POST parameter, sorted
// by name, each name then its value; base64) with the account's Auth Token, fail closed.
// Never a staff member's own number: staff greet with their own name, the caller ID is always the shared line.

const enc = new TextEncoder();

export const TWILIO_API = 'https://api.twilio.com/2010-04-01';

function bytesToB64(b: Uint8Array): string {
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s);
}
function hex(b: Uint8Array): string {
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}
export function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
async function hmac(alg: 'SHA-1' | 'SHA-256', key: string, data: string): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', enc.encode(key) as BufferSource, { name: 'HMAC', hash: alg }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(data)));
}

/** Twilio's request signature: the URL, then each POST parameter (sorted by name) as name then value; HMAC-SHA1, base64. */
export async function twilioSignature(authToken: string, url: string, params: Record<string, string>): Promise<string> {
  const data = url + Object.keys(params).sort().map((k) => k + params[k]).join('');
  return bytesToB64(await hmac('SHA-1', authToken, data));
}

/** Checks X-Twilio-Signature. Fails closed without a token or a header. */
export async function verifyTwilioSignature(authToken: string | null | undefined, url: string, params: Record<string, string>, header: string | null | undefined): Promise<boolean> {
  if (!authToken || !header) return false;
  return sameText(await twilioSignature(authToken, url, params), header.trim());
}

/** Our own token for a call's webhooks: only the server that started the call can make it. */
export async function callToken(secret: string, callId: string): Promise<string> {
  return hex(await hmac('SHA-256', secret, `twilio-call:${callId}`)).slice(0, 40);
}
export async function verifyCallToken(secret: string | null | undefined, callId: string | null, token: string | null): Promise<boolean> {
  if (!secret || !callId || !token) return false;
  return sameText(await callToken(secret, callId), token);
}

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const E164 = /^\+[1-9][0-9]{7,14}$/;

/** The TwiML when the staff member answers: a short message, then the customer with the shared line's number as caller ID. */
export function bridgeTwiml(o: { to: string; callerId: string; actionUrl: string; say?: string; timeoutSeconds?: number; recordingUrl?: string | null }): string {
  if (!E164.test(o.to)) throw new Error('The customer number is not in E.164 form');
  if (!E164.test(o.callerId)) throw new Error('The caller ID is not in E.164 form');
  const t = Math.max(5, Math.min(60, Math.round(o.timeoutSeconds ?? 30)));
  const say = o.say ? `<Say voice="alice" language="en-CA">${xml(o.say)}</Say>` : '';
  // 1880: the customer leg recorded from the answer, each side on its own channel; Twilio posts the finished recording to
  // our recording webhook (same token and signature as the other legs)
  const rec = o.recordingUrl ? ` record="record-from-answer-dual" recordingStatusCallback="${xml(o.recordingUrl)}" recordingStatusCallbackMethod="POST" recordingStatusCallbackEvent="completed"` : '';
  return `<?xml version="1.0" encoding="UTF-8"?><Response>${say}<Dial callerId="${xml(o.callerId)}" timeout="${t}" answerOnBridge="true" action="${xml(o.actionUrl)}" method="POST"${rec}><Number>${xml(o.to)}</Number></Dial></Response>`;
}

/** The TwiML that ends the call (after the customer leg, or when the call is not ours). */
export function hangupTwiml(say?: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?><Response>${say ? `<Say voice="alice" language="en-CA">${xml(say)}</Say>` : ''}<Hangup/></Response>`;
}

export interface TwilioConfig { accountSid?: string | null; apiKey?: string | null; apiSecret?: string | null; callerId?: string | null; authToken?: string | null }

/** Ready to call, or the reason it is not (the button then says why). r44: the Auth Token is required (every webhook is
 *  checked against Twilio's signature, fail closed); the account SID, the API key SID and the caller ID are checked for
 *  their form, so a value pasted in the wrong secret is named instead of failing at Twilio. */
export function twilioReady(c: TwilioConfig): { ready: true } | { ready: false; why: string } {
  const missing = [!c.accountSid && 'TWILIO_ACCOUNT_SID', !c.apiKey && 'TWILIO_API_KEY', !c.apiSecret && 'TWILIO_API_SECRET', !c.authToken && 'TWILIO_AUTH_TOKEN'].filter(Boolean) as string[];
  if (missing.length) return { ready: false, why: `Calling from the site is not set up yet (${missing.join(', ')} not saved).` };
  if (!/^AC[0-9a-f]{32}$/i.test(c.accountSid!.trim())) return { ready: false, why: 'TWILIO_ACCOUNT_SID does not look like an account SID (AC...).' };
  if (!/^SK[0-9a-f]{32}$/i.test(c.apiKey!.trim())) return { ready: false, why: 'TWILIO_API_KEY does not look like an API key SID (SK...).' };
  if (c.callerId && !toE164(c.callerId)) return { ready: false, why: 'TWILIO_CALLER_ID is not a phone number (use the form +12895550123).' };
  return { ready: true };
}

/** A phone number in E.164 (+ and up to 15 digits), from "+1 (289) 555-0123", "289-555-0123" or "12895550123"; null if it
 *  is not one. Ten digits are a North American number. */
export function toE164(raw: string | null | undefined): string | null {
  const s = (raw ?? '').trim();
  if (!s) return null;
  if (/[^\d\s()+.\-]/.test(s)) return null;
  let d = s.replace(/\D/g, '');
  if (!s.startsWith('+')) { if (d.length === 10) d = `1${d}`; else if (!(d.length === 11 && d.startsWith('1'))) return null; }
  const e = `+${d}`;
  return E164.test(e) ? e : null;
}

// ================================================================ r44 (2790): calls in the browser (Voice SDK)

/** The Voice SDK identity of a staff member: letters, digits and _ only, never a name or a number. */
export function staffIdentity(userId: string): string {
  if (!/^[0-9a-f-]{36}$/i.test(userId)) throw new Error('Not a user id');
  return `staff_${userId.toLowerCase().replace(/-/g, '')}`;
}
/** The user id of a Voice SDK identity (From "client:staff_..."), or null. */
export function identityUser(from: string | null | undefined): string | null {
  const m = /^(?:client:)?staff_([0-9a-f]{32})$/i.exec((from ?? '').trim());
  if (!m) return null;
  const h = m[1]!.toLowerCase();
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const b64url = (b: Uint8Array | string) => bytesToB64(typeof b === 'string' ? enc.encode(b) : b).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

/** A Twilio access token with a Voice grant (Twilio's documented JWT: HS256 with the API key secret, cty twilio-fpa;v=1):
 *  outgoing calls through our TwiML App, incoming calls to this identity when ring is on. */
export async function voiceAccessToken(o: { accountSid: string; apiKey: string; apiSecret: string; appSid: string; identity: string; ring: boolean; ttlSeconds?: number; now?: number }): Promise<string> {
  const iat = Math.floor((o.now ?? Date.now()) / 1000);
  const ttl = Math.max(300, Math.min(3600, Math.round(o.ttlSeconds ?? 3600)));
  const header = { alg: 'HS256', typ: 'JWT', cty: 'twilio-fpa;v=1' };
  const voice: Record<string, unknown> = { outgoing: { application_sid: o.appSid } };
  if (o.ring) voice.incoming = { allow: true };
  const payload = { jti: `${o.apiKey}-${iat}`, iss: o.apiKey, sub: o.accountSid, iat, nbf: iat - 5, exp: iat + ttl, grants: { identity: o.identity, voice } };
  const data = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  return `${data}.${b64url(await hmac('SHA-256', o.apiSecret, data))}`;
}

/** The TwiML for a call to the business number: the browsers of the staff online ring together (at most 10, Twilio's limit
 *  of Client nouns in one Dial). The browser is shown the business number as From and, as a parameter, who is calling as
 *  that staff member may see it (a name, or the number masked for Sales, 0970): the caller's own number never reaches a
 *  browser that may not see it. action reports whether anybody answered. */
export function ringBrowsersTwiml(o: { ring: Array<{ identity: string; who: string }>; callerId: string | null; actionUrl: string; timeoutSeconds?: number }): string {
  const ring = o.ring.filter((x) => /^staff_[0-9a-f]{32}$/.test(x.identity)).slice(0, 10);
  if (!ring.length) throw new Error('Nobody to ring');
  const t = Math.max(5, Math.min(60, Math.round(o.timeoutSeconds ?? 25)));
  const cid = o.callerId && E164.test(o.callerId) ? ` callerId="${xml(o.callerId)}"` : '';
  const clients = ring.map((x) => `<Client><Identity>${x.identity}</Identity><Parameter name="who" value="${xml(x.who.slice(0, 80))}"/></Client>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Dial timeout="${t}" answerOnBridge="true"${cid} action="${xml(o.actionUrl)}" method="POST">${clients}</Dial></Response>`;
}

/** Nobody answered (or nobody is online): forward to the number an Admin set (never a staff member's own number), or a
 *  short message and the end of the call (the missed call is logged and handled as every missed call). */
export function noAnswerTwiml(o: { forwardTo?: string | null; callerId?: string | null; message?: string | null; timeoutSeconds?: number }): string {
  const to = o.forwardTo && E164.test(o.forwardTo) ? o.forwardTo : null;
  if (to && o.callerId && E164.test(o.callerId)) {
    const t = Math.max(5, Math.min(60, Math.round(o.timeoutSeconds ?? 25)));
    return `<?xml version="1.0" encoding="UTF-8"?><Response><Dial callerId="${xml(o.callerId)}" timeout="${t}"><Number>${xml(to)}</Number></Dial></Response>`;
  }
  return hangupTwiml(o.message?.trim() || 'Sorry, we could not take your call. We will call you back shortly.');
}

/** The addresses Twilio may have signed: the site's own address (the one we give Twilio) first, then the host the request
 *  came to (a number whose Voice URL was typed by hand), always https: the proxy in front (Caddy, Cloudflare) ends TLS, so req.url may say http. */
export function signedUrlCandidates(base: string, reqUrl: string, host: string | null | undefined): string[] {
  const u = new URL(reqUrl);
  const tail = `${u.pathname}${u.search}`;
  const out = [`${base.replace(/\/$/, '')}${tail}`];
  const h = (host ?? '').trim().toLowerCase();
  if (/^[a-z0-9.-]+(:\d+)?$/.test(h)) out.push(`https://${h}${tail}`);
  return [...new Set(out)];
}

/** Outcome words for the history, from the customer leg's DialCallStatus. */
export function dialOutcome(status: string | null | undefined): string {
  switch ((status ?? '').toLowerCase()) {
    case 'completed': case 'answered': return 'connected';
    case 'busy': return 'busy';
    case 'no-answer': return 'no answer';
    case 'canceled': return 'hung up before they answered';
    default: return 'did not connect';
  }
}

/** 1880: a recording callback worth copying: completed, with a recording SID of this account's form (RE + 32 hex). */
export function recordingReady(params: Record<string, string>): { sid: string; seconds: number } | null {
  const sid = params.RecordingSid ?? '';
  if (!/^RE[0-9a-f]{32}$/i.test(sid)) return null;
  if ((params.RecordingStatus ?? '').toLowerCase() !== 'completed') return null;
  const seconds = Math.max(0, Math.round(Number(params.RecordingDuration ?? '0')) || 0);
  return { sid, seconds };
}
/** The recording's audio (MP3) and the recording itself (DELETE), on Twilio's REST API. */
export function recordingUrls(accountSid: string, recordingSid: string): { audio: string; resource: string } {
  const base = `${TWILIO_API}/Accounts/${encodeURIComponent(accountSid)}/Recordings/${encodeURIComponent(recordingSid)}`;
  return { audio: `${base}.mp3`, resource: `${base}.json` };
}
/** Where our copy is kept (private documents bucket); the database checks this form. */
export function recordingKey(callId: string): string {
  if (!/^[0-9a-f-]{36}$/i.test(callId)) throw new Error('Not a call id');
  return `calls/twilio/${callId.toLowerCase()}.mp3`;
}
