import 'server-only';
import type { PagePart } from '@almash/kit/src/seo/page-files.ts';
import { sharedRead } from '@almash/kit/src/db/repo.ts';
import { gridParts, type Lists } from '@/features/seo/every-page';
import { api } from '@/lib/db/repo';
import { retiredSlug } from '@/lib/retired';

/** The parts of the grid (features/seo/every-page.ts) from one read of its lists, kept with the last good answer when the database is
 *  slow or down. A town listed twice is in once: its second address redirects. */
export const seoParts = (): Promise<PagePart[]> => sharedRead<PagePart[]>('seo_lists', async () => {
  const l = await api<Lists>('seo_lists');
  return gridParts({ ...l, places: l.places.filter((p) => !retiredSlug(p)) });
});
