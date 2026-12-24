import 'server-only';
import { sharedRead } from '@almash/kit/src/db/repo.ts';
import { seoItem } from '@/server/seo';
import { rentDayCents } from '@/features/seo/estimate';
import type { EarnItem } from '@/features/home/EarnCalc';

// The things the earnings calculator offers: common household items, priced by the catalogue's own estimates. An item
// the catalogue does not price is left out, and an error shows the page without the calculator.
const SLUGS = ['pressure-washer', 'projector', 'four-person-tent', 'stand-mixer', 'acoustic-guitar', 'mountain-bike'];
export const earnItems = (): Promise<EarnItem[]> => sharedRead('earn_items', async () => (await Promise.all(SLUGS.map((s) => seoItem(s)))).flatMap((d) => {
  const dayCents = d ? rentDayCents(d.item.buy_cents, d.model ?? { rent_day_pct: 0, min_day_cents: 0 }) : null;
  return d?.model && dayCents ? [{ slug: d.item.slug, name: d.item.name, category: d.category.id, dayCents, commissionPercent: d.commission_percent }] : [];
})).catch(() => []);
