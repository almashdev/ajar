import { signRequest } from '../internal/sign.ts';
import type { HubCallConfig } from './hub-call.ts';

// A business's customer record shows that customer's calls and texts on the shared line (hub 0018). The business's server
// asks the hub with its own key; the hub answers only for numbers filed under this business. Never throws.
export const HUB_HISTORY_PATH = '/internal/v1/comms/history';
export interface HubHistoryEvent {
  id: string; number: string; channel: 'call' | 'text'; direction: 'in' | 'out'; status: string; at: string; duration: number | null; body: string | null;
  media: Array<{ url: string; type: string | null }>; summary: string[]; next_steps: string[]; voicemail_text: string | null; voicemail_url: string | null;
  recordings: Array<{ id: string | null; url: string; duration: number | null; type: string | null }>; transcript: Array<{ who: 'us' | 'them'; text: string }>;
}
export interface HubHistory { events: HubHistoryEvent[]; notes: Array<{ id: number; at: string; text: string; author: string }> }
export type HubHistoryResult = { ok: true; data: HubHistory } | { ok: false; message: string };

export async function hubCommsHistory(c: HubCallConfig | null, q: { customerId?: string | null; phone?: string | null }, fetcher: typeof fetch = fetch): Promise<HubHistoryResult> {
  if (!c?.base || !c.keyId || !c.secret) return { ok: false, message: 'The hub connection is not set up yet.' };
  const p = new URLSearchParams();
  if (q.customerId) p.set('customer_id', q.customerId);
  if (q.phone) p.set('phone', q.phone);
  if (![...p.keys()].length) return { ok: false, message: 'Give a customer id or a phone number.' };
  const path = `${HUB_HISTORY_PATH}?${p}`;
  try {
    const r = await fetcher(c.base.replace(/\/$/, '') + path, { method: 'GET', cache: 'no-store', signal: AbortSignal.timeout(5000),
      headers: { accept: 'application/json', ...signRequest({ keyId: c.keyId, secret: c.secret, method: 'GET', pathAndQuery: path, body: '' }) } });
    const j = (await r.json().catch(() => null)) as { data?: HubHistory; error?: { message?: string } } | null;
    if (r.ok && j?.data && Array.isArray(j.data.events)) return { ok: true, data: j.data };
    return { ok: false, message: j?.error?.message ?? `The hub answered ${r.status}.` };
  } catch { return { ok: false, message: 'The hub did not answer. Try again in a moment.' }; }
}
