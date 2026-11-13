import { redirect } from 'next/navigation';
import { api } from '@/lib/db/repo';
import { requireAccount } from '@/server/account';

// Quick add: start (or pick up) an empty draft and open the one-page form.
export const metadata = { title: 'List an item | Ajar', robots: { index: false, follow: false } };
export default async function NewListing() {
  const a = await requireAccount('/account/listings/new');
  const { id } = await api<{ id: string }>('listing_start', { account_id: a.id });
  redirect(`/account/listings/${id}`);
}
