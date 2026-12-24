import Link from 'next/link';
import { privateMeta } from '@/features/account/AuthShell';
import { requireAccount } from '@/server/account';
import { boot, setting } from '@/server/site';
import { ImportListings } from '@/features/listing/ImportListings';
import { LISTING_COLUMNS, toCsv } from '@/lib/csv';

// Add many items at once (shops): a spreadsheet, or a set of photos with one draft per photo. Everything lands as a draft.
export const metadata = privateMeta('Add many items');
export default async function Import() {
  await requireAccount('/account/listings/import');
  const b = await boot();
  const sample = toCsv([[...LISTING_COLUMNS], ['Folding table', 'Seats eight. Folds flat for the car.', b.categories[0]?.name ?? '', 'good', b.places.find((p) => p.gta)?.name ?? '', '12.50', '50', '', '1', '20', 'Wipe it before you return it.', '']]);
  return (
    <div className="wrap narrow" style={{ paddingTop: 24 }}>
      <p><Link href="/account">Back to my account</Link></p>
      <h1>Add many items</h1>
      <p className="muted">Each item is saved as a draft. Nothing goes live until you open it and press Publish.</p>
      <ImportListings max={setting(b, 'listing_import_max', 100)} sample={sample} categories={b.categories.map((c) => c.name)} />
    </div>
  );
}
