import 'server-only';
import { earnedPages } from '@almash/kit/src/seo/earned.ts';
import { earnPath, isLendAngle, itemPath, lendPath, parseItemRest, parseLendRest, rentVsBuyPath, SLUG, vsPath } from '@/features/seo/grammar';
import { inVsPool } from '@/features/seo/gate';
import { allTowns } from '@/features/shops/match';
import { api } from '@/lib/db/repo';
import { seoGeo, seoItem, seoTerms } from '@/server/seo';
import { readShops } from '@/server/shops';
import { boot } from '@/server/site';

/** Pages people found in search (REQ-112, app.seo_earned): the gate that keeps weak pages out of search never hides them. A place that is coming soon stays out. */
export const foundPages = earnedPages({ load: () => api<string[]>('seo_earned_paths') });

const FAMILY = /^\/(rent-a|rent-vs-buy|earn|lend|where|in|rent|shops)\/./;
/** The page still answers at this address by itself: none that is gone, hidden, coming soon or written another way. */
async function stands(path: string): Promise<boolean> {
  const [root, a = '', ...rest] = path.slice(1).split('/');
  if (!SLUG.test(a)) return false;
  if (root === 'where') { const d = rest.length ? null : await seoGeo({ slug: a }); return !!d && 'open' in d && d.open && (d.kind !== 'region' || d.total > 0); }
  if (root === 'shops') return !rest.length && (await readShops()).shops.some((x) => x.slug === a);
  if (root === 'in' || root === 'rent') {
    const [b, sr] = await Promise.all([boot(), readShops()]), town = (id: string) => allTowns(sr, b.places).some((p) => p.id === id);
    return root === 'in' ? !rest.length && town(a) : rest.length === 1 && b.categories.some((c) => c.id === a) && town(rest[0]!);   // /rent/<category> has no gate
  }
  if (root === 'rent-vs-buy' || root === 'earn') {
    if (rest.length > (root === 'earn' ? 1 : 0)) return false;
    const d = await seoItem(a, rest[0]);
    return !!d?.model && (root === 'earn' ? !rest.length || !!d.place?.open : !!d.item.buy_cents) && path === (root === 'earn' ? earnPath(a, rest[0]) : rentVsBuyPath(a));
  }
  if (root === 'lend') {
    const [angle = '', ...tail] = rest, r = parseLendRest(tail); if (!r || !isLendAngle(angle)) return false;
    const d = await seoItem(a, r.place);
    return !!d?.model && d.item.kind !== 'book' && inVsPool(d.item.vs_rank, d.lend_pool) && (!r.place || !!d.place?.open) && path === lendPath(a, angle, r.place);
  }
  const r = parseItemRest(rest); if (!r) return false;
  const place = 'place' in r ? r.place : undefined, d = await seoItem(a, place);
  if (!d || (place && !d.place?.open)) return false;
  if ('term' in r && !(await seoTerms()).some((t) => t.slug === r.term && t.kind !== 'duration')) return false;
  if (!('other' in r)) return path === itemPath(a, r);
  const o = await seoItem(r.other);
  return !!o && o.item.category_id === d.item.category_id && o.item.kind !== 'book' && d.item.kind !== 'book' && inVsPool(d.item.vs_rank, d.vs_pool) && inVsPool(o.item.vs_rank, d.vs_pool) && path === vsPath(a, r.other, place);
}
/** The found pages for the sitemap, the most found first. */
export async function foundUrls(): Promise<string[]> {
  const list = (await foundPages.list()).filter((p) => FAMILY.test(p)).slice(0, 1000), out: string[] = [];
  for (let i = 0; i < list.length; i += 20) {   // twenty at a time: the database serves people too
    const part = list.slice(i, i + 20), ok = await Promise.all(part.map((p) => stands(p).catch(() => false)));
    out.push(...part.filter((_, n) => ok[n]));
  }
  return out;
}
