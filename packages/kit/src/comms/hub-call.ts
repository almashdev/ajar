import { signRequest } from '../internal/sign.ts';
import { e164 } from './sms.ts';

// A business's Call button on the shared line (kit 0.1.4). Calls are placed in the hub portal's browser phone (kit voice):
// a business never holds the Twilio keys and never sets a caller ID. Its server asks the hub for a call intent, signed with
// its own key, naming the number, the staff member (their hub staff id, from the SSO session) and what the call is about;
// the hub keeps the number and answers with a short-lived page address that holds only the intent's id (no number in a
// URL). The staff member's browser opens that page and presses Call.
export interface HubCallConfig { base: string; keyId: string; secret: string }
export interface HubCallInput { to: string; staffId: string; about?: { kind: string; id: string } | null; name?: string | null }
export type HubCallResult = { ok: true; id: string; url: string } | { ok: false; message: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const HUB_CALL_PATH = '/internal/v1/comms/call';

/** The request body, or the reason it cannot be one (checked before anything is sent). */
export function hubCallBody(i: HubCallInput): { ok: true; body: Record<string, unknown> } | { ok: false; message: string } {
  const to = e164(i.to ?? '');
  if (!to) return { ok: false, message: 'That phone number does not look right.' };
  if (!UUID.test(i.staffId ?? '')) return { ok: false, message: 'Sign in through the Almash hub to call.' };
  const about = i.about && /^[a-z_]{2,30}$/.test(i.about.kind) && /^[\w.:-]{1,80}$/.test(i.about.id) ? { kind: i.about.kind, id: i.about.id } : null;
  const name = typeof i.name === 'string' && i.name.trim() ? i.name.trim().slice(0, 80) : null;
  return { ok: true, body: { to, staff_id: i.staffId.toLowerCase(), about, name } };
}

/** Ask the hub for a call intent. Never throws: a hub that is down or refuses gives a sentence for the button. */
export async function requestHubCall(c: HubCallConfig | null, i: HubCallInput, fetcher: typeof fetch = fetch): Promise<HubCallResult> {
  if (!c?.base || !c.keyId || !c.secret) return { ok: false, message: 'Calling is not set up yet (the hub connection is missing).' };
  const b = hubCallBody(i);
  if (!b.ok) return b;
  const raw = JSON.stringify(b.body);
  try {
    const r = await fetcher(c.base.replace(/\/$/, '') + HUB_CALL_PATH, { method: 'POST', body: raw, cache: 'no-store', signal: AbortSignal.timeout(5000),
      headers: { 'content-type': 'application/json', ...signRequest({ keyId: c.keyId, secret: c.secret, method: 'POST', pathAndQuery: HUB_CALL_PATH, body: raw }) } });
    const j = (await r.json().catch(() => null)) as { data?: { id?: string; url?: string }; error?: { message?: string } } | null;
    const d = j?.data;
    if (r.ok && d?.id && typeof d.url === 'string' && /^https:\/\//.test(d.url)) return { ok: true, id: d.id, url: d.url };
    return { ok: false, message: j?.error?.message ?? `The hub did not start the call (${r.status}).` };
  } catch { return { ok: false, message: 'The hub did not answer. Try again in a moment.' }; }
}
