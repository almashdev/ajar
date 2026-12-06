import 'server-only';
import { signRequest } from '@almash/kit/src/internal/sign.ts';
import { HubKeys } from '@almash/kit/src/sso/verify.ts';
import { env } from '@/lib/env';

// The Almash hub, reached only on its fixed internal address. Calls are signed with this business's key. Every call
// has a short deadline: the site keeps working when the hub is down.
let keys: HubKeys | null = null;
export function hubKeys(): HubKeys { return (keys ??= new HubKeys(env('HUB_INTERNAL_URL') ?? 'http://hub.invalid')); }
export const hubConfigured = () => !!env('HUB_INTERNAL_URL');

export async function hubPost<T = unknown>(path: string, body: unknown, timeoutMs = 3000): Promise<T> {
  const base = env('HUB_INTERNAL_URL');
  if (!base) throw new Error('hub not configured');
  const raw = JSON.stringify(body);
  const signed = env('BIZ_TO_HUB_KEY_ID') && env('BIZ_TO_HUB_KEY_SECRET') ? signRequest({ keyId: env('BIZ_TO_HUB_KEY_ID')!, secret: env('BIZ_TO_HUB_KEY_SECRET')!, method: 'POST', pathAndQuery: path, body: raw }) : {};
  const r = await fetch(base.replace(/\/$/, '') + path, { method: 'POST', headers: { 'content-type': 'application/json', ...signed }, body: raw, signal: AbortSignal.timeout(timeoutMs), cache: 'no-store' });
  if (!r.ok) throw new Error(`hub ${r.status}`);
  const j = (await r.json()) as { data?: T } & T;
  return (j && typeof j === 'object' && 'data' in j && j.data !== undefined ? j.data : j) as T;
}

/** Open roles for the careers page, from the central careers feed (contract fixed 2026-11-13):
 *  GET https://almash.ca/api/careers/roles?business=ajar gives { roles: [{ id, title, business, type, location, summary, apply_url }], updated_at }.
 *  Cached 10 minutes. On any failure the page links to the central careers site. No applicant data is stored here. */
export const CAREERS_HOME = 'https://almash.ca/careers';
export interface OpenRole { id: string; title: string; type?: string; location?: string; summary?: string; apply_url: string }
const onAlmash = (u: unknown): u is string => { try { const h = new URL(String(u)); return h.protocol === 'https:' && (h.hostname === 'almash.ca' || h.hostname.endsWith('.almash.ca')); } catch { return false; } };
export async function openRoles(): Promise<{ roles: OpenRole[]; reachable: boolean }> {
  const base = (env('CAREERS_FEED_URL') ?? 'https://almash.ca').replace(/\/$/, '');
  try {
    const r = await fetch(`${base}/api/careers/roles?business=${SLUG_FOR_FEED}`, { signal: AbortSignal.timeout(3000), next: { revalidate: 600 } });
    if (!r.ok) return { roles: [], reachable: false };
    const j = (await r.json()) as { roles?: unknown };
    const list = Array.isArray(j.roles) ? (j.roles as Array<Record<string, unknown>>) : [];
    const roles = list.filter((x) => typeof x.id === 'string' && typeof x.title === 'string' && (x.business === undefined || x.business === SLUG_FOR_FEED))
      .map((x) => ({ id: String(x.id), title: String(x.title).slice(0, 120), type: typeof x.type === 'string' ? x.type : undefined, location: typeof x.location === 'string' ? x.location : undefined,
        summary: typeof x.summary === 'string' ? x.summary.slice(0, 400) : undefined, apply_url: onAlmash(x.apply_url) ? String(x.apply_url) : CAREERS_HOME }));
    return { roles, reachable: true };
  } catch { return { roles: [], reachable: false }; }
}
const SLUG_FOR_FEED = 'ajar';
