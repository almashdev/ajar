import 'server-only';
import { cache } from 'react';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { api } from '@/lib/db/repo';

// The white-label store of this request (the proxy passes the host in x-store-host; a value a visitor sends is
// dropped). On a store, nothing names Ajar: pages use the store's name, its colour and its own address.
export interface Store { handle: string; name: string; tagline: string; bio: string; color: string; logo: string | null; banner: string | null; origin: string; lister_id: string; updated_at: string }
export const storeHost = cache(async (): Promise<string | null> => {
  const h = (await headers()).get('x-store-host');
  return h && /^[a-z0-9.-]{3,253}$/.test(h) ? h : null;
});
export const currentStore = cache(async (): Promise<Store | null> => {
  const host = await storeHost();
  return host ? api<Store | null>('store_site', { host }).catch(() => null) : null;
});
export async function requireStore(): Promise<Store> {
  const s = await currentStore();
  if (!s) notFound();
  return s;
}
/** The name a page shows for the marketplace: the store's on a store, Ajar everywhere else. */
export async function brandName(): Promise<string> { return (await currentStore())?.name ?? 'Ajar'; }
/** Metadata of a private page that also opens on a store: its title carries the store's name there. */
export const brandedMeta = (title: string) => async () => ({ title: `${title} | ${await brandName()}`, robots: { index: false, follow: false } });
/** The brand an email sent from this request should carry: the store's on a store, none (Ajar) elsewhere. */
export async function storeMailBrand(): Promise<{ _brand?: { name: string; color: string; origin: string } }> {
  const s = await currentStore();
  return s ? { _brand: { name: s.name, color: s.color, origin: s.origin } } : {};
}
