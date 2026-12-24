import 'server-only';
import { readFeed } from '@almash/kit/supply';
import { sharedRead } from '@almash/kit/src/db/repo.ts';
import { api } from '@/lib/db/repo';
import { boot, setting } from '@/server/site';
import { NONE, type SupplyRead } from '@/features/supply/items';

/** Stays, boats, jet skis and chauffeurs of both sites. A failed read shows none; it never breaks a page. */
export function supplyItems(p: { kind?: string; town?: string; place_id?: string; max?: string; q?: string; page?: number; per?: number; home?: 'boook' } = {}): Promise<SupplyRead> {
  const read = () => api<SupplyRead>('supply_items', p as Record<string, unknown>);
  // only the few fixed lists are shared; a visitor's own words are read each time
  return (p.q || p.max || p.page ? read() : sharedRead<SupplyRead>(`supply:${JSON.stringify(p)}`, read)).catch(() => NONE);
}
/** Every 30 minutes: Boook.ca's whole feed. A failed or partial read changes nothing here. */
export async function readBoook(): Promise<unknown> {
  if (!setting(await boot(), 'boook_feed_on', true)) return { off: true };
  let items;
  try { items = await readFeed('boook'); }
  catch (e) { return { unread: await api('feed_save', { home: 'boook', error: e instanceof Error ? e.message : 'not reached' }) }; }
  return api('feed_save', { home: 'boook', items });
}
