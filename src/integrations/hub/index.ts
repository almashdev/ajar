import 'server-only';
import { signRequest } from '@almash/kit/internal/sign.ts';
import { HubKeys } from '@almash/kit/sso/verify.ts';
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

/** Open roles for the careers page, from the hub's public role feed. Empty when the hub cannot be reached. */
export interface OpenRole { id: string; title: string; team?: string; location?: string; type?: string; summary?: string }
export async function openRoles(): Promise<{ roles: OpenRole[]; reachable: boolean }> {
  const base = env('HUB_PUBLIC_URL') ?? env('HUB_INTERNAL_URL');
  if (!base) return { roles: [], reachable: false };
  try {
    const r = await fetch(`${base.replace(/\/$/, '')}/api/public/roles?biz=ajar`, { signal: AbortSignal.timeout(3000), next: { revalidate: 600 } });
    if (!r.ok) return { roles: [], reachable: false };
    const j = (await r.json()) as { roles?: unknown; data?: unknown };
    const list = Array.isArray(j.roles) ? j.roles : Array.isArray(j.data) ? j.data : [];
    const roles = (list as Array<Record<string, unknown>>).filter((x) => typeof x.id === 'string' && typeof x.title === 'string' && (x.business === undefined || x.business === 'ajar' || x.biz === 'ajar'))
      .map((x) => ({ id: String(x.id), title: String(x.title).slice(0, 120), team: typeof x.team === 'string' ? x.team : undefined, location: typeof x.location === 'string' ? x.location : undefined, type: typeof x.type === 'string' ? x.type : undefined, summary: typeof x.summary === 'string' ? x.summary.slice(0, 400) : undefined }));
    return { roles, reachable: true };
  } catch { return { roles: [], reachable: false }; }
}
