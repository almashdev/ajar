import { api } from '@/lib/db/repo';

// REQ-105: in the Greater Toronto Area some rentals are booked on another Almash site (app.region_route); everywhere
// else Ajar works as a normal listing platform. With a category, the line names that category; without, all of them.
interface Route { category_id: string; category: string; region: string; site: string; url: string }
export async function RegionNotice({ category, inGta }: { category?: string | null; inGta?: boolean }) {
  const routes = await api<Route[]>('region_routes').catch(() => [] as Route[]);
  const r = category ? routes.find((x) => x.category_id === category) : null;
  if (category && !r) return null;
  if (r) return (
    <p className="note" data-testid="region-notice">
      {inGta ? 'This is in the Greater Toronto Area, where ' : 'In the Greater Toronto Area, '}{r.category.toLowerCase()} rentals are booked through <a href={r.url} rel="noopener">{r.site}</a>. Everywhere else, rent them here.
    </p>
  );
  const boook = routes.find((x) => x.site === 'Boook.ca');
  return (
    <p className="note" data-testid="region-notice">
      In the Greater Toronto Area, property{boook ? ' and boat' : ''} rentals are booked through <a href="https://boook.ca" rel="noopener">Boook.ca</a> and car rentals through CarmaCars.ca. Everywhere else, Ajar lists them all.
    </p>
  );
}
