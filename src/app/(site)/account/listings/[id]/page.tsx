import Link from 'next/link';
import { notFound } from 'next/navigation';
import { privateMeta } from '@/features/account/AuthShell';
import { api } from '@/lib/db/repo';
import { requireAccount } from '@/server/account';
import { boot, setting } from '@/server/site';
import { ListingEditor } from '@/features/listing/ListingEditor';
import type { Mine } from '@/server/actions/listing';

// The single-page listing form (YP-03): basics, photos, price, availability, rules, pickup area.
export const metadata = privateMeta('My listing');
export default async function EditListing({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const a = await requireAccount(`/account/listings/${id}`);
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [l, b] = await Promise.all([api<Mine | null>('listing_mine', { account_id: a.id, id }), boot()]);
  if (!l) notFound();
  return (
    <div className="wrap narrow" style={{ paddingTop: 24 }}>
      <p><Link href="/account">Back to my account</Link></p>
      <h1>{l.status === 'draft' ? 'List an item' : 'My listing'}</h1>
      <ListingEditor initial={l} categories={b.categories.map((c) => [c.id, c.name])} places={b.places.map((p) => [p.id, p.name])} maxPhotos={setting(b, 'listing_max_photos', 12)} verified={a.verified} />
    </div>
  );
}
