import { redirect } from 'next/navigation';
import { api } from '@/lib/db/repo';
import { requireAccount } from '@/server/account';

// Quick add: start (or pick up) an empty draft and open the one-page form. "List yours" on a wanted request brings the
// name and the category along.
export const metadata = { title: 'List an item | Ajar', robots: { index: false, follow: false } };
export default async function NewListing({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams, one = (k: string) => { const v = sp[k]; return typeof v === 'string' ? v.slice(0, 90) : ''; };
  const title = one('title'), category = one('category');
  const back = new URLSearchParams({ ...(title ? { title } : {}), ...(category ? { category } : {}) }).toString();
  const a = await requireAccount(`/account/listings/new${back ? `?${back}` : ''}`);
  const { id } = await api<{ id: string }>('listing_start', { account_id: a.id, title, category_id: category });
  redirect(`/account/listings/${id}`);
}
