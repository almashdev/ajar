import 'server-only';
import { HOME_ORIGIN, readFeed } from '@almash/kit/supply';
import { clearSharedReads, sharedRead } from '@almash/kit/src/db/repo.ts';
import { api } from '@/lib/db/repo';
import { env } from '@/lib/env';
import { boot, setting } from '@/server/site';
import { NONE, type SupplyRead } from '@/features/supply/items';

/** Stays, boats, jet skis and chauffeurs of both sites. A failed read shows none; it never breaks a page. */
export function supplyItems(p: { kind?: string; town?: string; place_id?: string; max?: string; q?: string; page?: number; per?: number; home?: 'boook' } = {}): Promise<SupplyRead> {
  const read = () => api<SupplyRead>('supply_items', p as Record<string, unknown>);
  // only the few fixed lists are shared; a visitor's own words are read each time
  return (p.q || p.max || p.page ? read() : sharedRead<SupplyRead>(`supply:${JSON.stringify(p)}`, read)).catch(() => NONE);
}
/** Every 5 minutes: Boook.ca's whole feed. A failed or partial read changes nothing here; only what is new or different is written. */
export async function readBoook(): Promise<unknown> {
  if (!setting(await boot(), 'boook_feed_on', true)) return { off: true };
  let items, count = 0;
  // the address in the items stays Boook.ca's own when a test answers in its place (BOOOK_BASE)
  const fetcher = (async (url: string, init?: RequestInit) => {
    const r = await fetch(url.replace(HOME_ORIGIN.boook, env('BOOOK_BASE') ?? HOME_ORIGIN.boook), { ...init, cache: 'no-store' });
    if (!r.ok) return r;
    const j = (await r.json()) as { items?: unknown[] };
    count += Array.isArray(j.items) ? j.items.length : 0;
    return Response.json(j);
  }) as unknown as typeof fetch;
  try { items = await readFeed('boook', { fetcher }); }
  catch (e) { return { unread: await api('feed_save', { home: 'boook', error: e instanceof Error ? e.message : 'not reached' }) }; }
  const r = await api<{ added?: number; changed?: number; hidden?: number }>('feed_save', { home: 'boook', items, count });
  if (r.added || r.changed || r.hidden) clearSharedReads();
  return r;
}
