import Link from 'next/link';
import { KINDS, kindsOfCategory, PATH } from '@/features/supply/items';

/** Points to the one page with both sites' stays, boats, jet skis and chauffeurs. A category that has none shows nothing. */
export function RegionNotice({ category }: { category?: string | null }) {
  const kinds = category ? kindsOfCategory(category) : null;
  if (category && !kinds) return null;
  return (
    <p className="note" data-testid="region-notice">
      {kinds ? <><Link href={`${PATH}?kind=${kinds[0]}`}>See all {KINDS.filter((k) => kinds.includes(k[0])).map((k) => k[1].toLowerCase()).join(' and ')} on one page</Link>, with filters for the town and the price.</>
        : <>Looking for a place to stay, a boat, a jet ski or a driver? <Link href={PATH}>See them on one page</Link>.</>}
    </p>
  );
}
