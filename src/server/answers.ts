import 'server-only';
import { answerList, type AnswerFacts } from '@/features/answers/list';
import { rentDayCents } from '@/features/seo/estimate';
import { seoItem } from '@/server/seo';
import { readShops, readStock } from '@/server/shops';
import { boot, setting } from '@/server/site';

const TORONTO = { lat: 43.7, lng: -79.4 }, BRAMPTON = { lat: 43.73, lng: -79.76 }, SCARBOROUGH = { lat: 43.77, lng: -79.26 };
const NEAR = [['lens', 'cameras-electronics', 'lens', TORONTO], ['tent', 'party-events', 'tent', BRAMPTON], ['table', 'party-events', 'table', BRAMPTON], ['camp', 'outdoor-camping', undefined, TORONTO], ['projector', 'cameras-electronics', 'projector', TORONTO], ['carpet', 'home-garden', 'carpet cleaner', SCARBOROUGH]] as const;
const DAY = ['pressure-washer', 'party-tent', 'folding-table', 'tent', 'projector', 'carpet-cleaner', 'paddle-board'] as const;

/** The answer pages with the figures in force: what shops list near the place asked about, our day estimates and the fees. */
export async function answers() {
  const [b, shops, near, day] = await Promise.all([
    boot(), readShops(),
    Promise.all(NEAR.map(async ([key, category, q, at]) => [key, (await readStock({ near: at, category, q, per: 1 })).total] as const)),
    Promise.all(DAY.map(async (slug) => { const d = await seoItem(slug).catch(() => null), c = d?.model ? rentDayCents(d.item.buy_cents, d.model) : null; return [slug, c ? Math.round(c / 100) : 0] as const; }))
  ]);
  return answerList({
    near: Object.fromEntries(near), day: Object.fromEntries(day), kinds: b.categories.length, shops: shops.shops.length, towns: new Set(shops.shops.map((s) => s.place_id)).size,
    renterFee: setting(b, 'renter_fee_percent', 10), commission: setting(b, 'lister_commission_percent', 10), expiryHours: setting(b, 'request_expiry_hours', 48), refundHours: setting(b, 'cancel_full_refund_hours', 48)
  } satisfies AnswerFacts);
}
