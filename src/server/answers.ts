import 'server-only';
import { answerList, type AnswerFacts } from '@/features/answers/list';
import { heldRead } from '@/lib/held-read';
import { rentDayCents } from '@/features/seo/estimate';
import { seoItem } from '@/server/seo';
import { readShops, readStock } from '@/server/shops';
import { boot, setting } from '@/server/site';

const TORONTO = { lat: 43.7, lng: -79.4 }, BRAMPTON = { lat: 43.73, lng: -79.76 }, SCARBOROUGH = { lat: 43.77, lng: -79.26 };
const NEAR = [['lens', 'cameras-electronics', 'lens', TORONTO], ['tent', 'party-events', 'tent', BRAMPTON], ['table', 'party-events', 'table', BRAMPTON], ['camp', 'outdoor-camping', undefined, TORONTO], ['projector', 'cameras-electronics', 'projector', TORONTO], ['carpet', 'home-garden', 'carpet cleaner', SCARBOROUGH]] as const;
const DAY = ['pressure-washer', 'party-tent', 'folding-table', 'tent', 'projector', 'carpet-cleaner', 'paddle-board'] as const;

type Figures = Pick<AnswerFacts, 'near' | 'day'>;
// Reading what shops list near six places is heavy: done for each visitor of /answers, llms.txt and the sitemap, it took every
// database connection and the whole site stopped answering (Jan 1 2027). It is read once an hour, one place after the other,
// behind the page: nobody waits for it. Until the first read is done, and after a failed one, the pages leave those sentences out.
const figures = heldRead<Figures>(3600_000, async () => {
  const near: Figures['near'] = {}, day: Figures['day'] = {};
  for (const [key, category, q, at] of NEAR) near[key] = (await readStock({ near: at, category, q, per: 1 })).total;
  for (const slug of DAY) { const d = await seoItem(slug).catch(() => null), c = d?.model ? rentDayCents(d.item.buy_cents, d.model) : null; day[slug] = c ? Math.round(c / 100) : 0; }
  return { near, day };
});

/** The answer pages with the figures in force: what shops list near the place asked about, our day estimates and the fees. */
export async function answers() {
  const [b, shops] = await Promise.all([boot(), readShops()]), { near, day } = figures() ?? { near: {}, day: {} };
  return answerList({
    near, day, kinds: b.categories.length, shops: shops.shops.length, towns: new Set(shops.shops.map((s) => s.place_id)).size,
    renterFee: setting(b, 'renter_fee_percent', 10), commission: setting(b, 'lister_commission_percent', 10), expiryHours: setting(b, 'request_expiry_hours', 48), refundHours: setting(b, 'cancel_full_refund_hours', 48)
  } satisfies AnswerFacts);
}
