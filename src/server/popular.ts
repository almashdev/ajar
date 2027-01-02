import 'server-only';
import { heldRead } from '@/lib/held-read';
import { boot } from '@/server/site';
import { seoCatalogue } from '@/server/seo';

// The best-known things of each category, for the links from a place to its items. Read once an hour behind the pages, one category after
// the other, never for a visitor. Until the first read is done the pages leave the links out.
export interface Popular { slug: string; name: string; category: string }
const PER = 6;
const read = heldRead<Popular[]>(3600_000, async () => {
  const out: Popular[] = [];
  for (const c of (await boot()).categories) for (const x of (await seoCatalogue({ category: c.id, limit: PER })).items) if (x.popular) out.push({ slug: x.slug, name: x.name, category: c.id });
  return out;
});
export const popularItems = (): Popular[] => read() ?? [];
export const onePerCategory = (all: Popular[]): Popular[] => all.filter((x, i) => all.findIndex((y) => y.category === x.category) === i);
