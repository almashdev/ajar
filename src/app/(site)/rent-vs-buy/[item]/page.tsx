import Link from 'next/link';
import { notFound } from 'next/navigation';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { faq as faqLd } from '@almash/kit/src/seo/jsonld.ts';
import { SITE } from '@/lib/site-seo';
import { money } from '@/lib/format';
import { seoItem, seoTerms, redirectIfHidden } from '@/server/seo';
import { foundPages } from '@/server/found';
import { JsonLd } from '@/features/site/parts';
import { rentDayCents, ladder, breakEvenDays } from '@/features/seo/estimate';
import { itemIndexable } from '@/features/seo/gate';
import { itemPath, earnPath, rentVsBuyPath, SLUG } from '@/features/seo/grammar';
import { fitTitle, fitDescription, basisText } from '@/features/seo/copy';
import { words } from '@/features/seo/words';
import { Trail } from '@/features/seo/Blocks';
import { VizBoard, VizFaq } from '@almash/kit/seo-viz';
import { itemSection, priceSection } from '@/features/seo/viz';

// Rent or buy: the estimated cost of renting for each length against a new purchase, and the break-even day count.
// Only indexed for an item with a purchase estimate and enough facts; without a purchase price there is nothing to compare.
type P = { params: Promise<{ item: string }> };
async function load(p: P) {
  const { item } = await p.params;
  if (!SLUG.test(item)) return null;
  const [d, terms] = await Promise.all([seoItem(item), seoTerms()]);
  if (!d || !d.model || !d.item.buy_cents) return null;
  const day = rentDayCents(d.item.buy_cents, d.model)!;
  return { d, terms, day, be: breakEvenDays(d.item.buy_cents, day), decision: itemIndexable({ factCount: d.item.fact_count, minFacts: d.min_facts, popular: d.item.popular, categoryLive: 0, minListings: d.min_listings }) };
}
export async function generateMetadata(p: P) {
  const r = await load(p);
  if (!r) return {};
  const { a } = words(r.d.item.name, r.d.item.kind);
  return pageMeta(SITE, { title: fitTitle(`Rent or buy ${a}?`), description: fitDescription(`Is it cheaper to rent or buy ${a}? Estimated costs side by side.`, [`Buying costs the same as about ${r.be} days of renting.`]), path: `/rent-vs-buy/${r.d.item.slug}`, noindex: !r.decision.index && !(await foundPages.has(`/rent-vs-buy/${r.d.item.slug}`)) });
}
export default async function RentVsBuy(p: P) {
  const r = await load(p);
  if (!r) { await redirectIfHidden((await p.params).item, (to) => `/rent-vs-buy/${to}`); notFound(); }
  const { d, terms, day, be } = r, { a, n, it, many } = words(d.item.name, d.item.kind), buy = d.item.buy_cents!;
  const rows = ladder(day, buy, terms);
  const trail = [['Home', '/'], ['Catalogue', '/catalogue'], [d.category.name, `/catalogue/${d.category.id}`], [d.item.name, itemPath(d.item.slug)], ['Rent or buy']] as const;
  const qa = [{ question: `When is buying ${a} cheaper than renting?`, answer: `Buying ${many ? 'them' : 'one'} new costs an estimated ${money(buy)}. At an estimated ${money(day)} a day, renting costs the same as buying after about ${be} days, so buy if you will use ${it} for more days than that, and rent if not.` }];
  return (
    <div className="wrap seo-body">
      <JsonLd trail={trail} path={`/rent-vs-buy/${d.item.slug}`} nodes={[r.decision.index ? faqLd(qa) : null]} />
      <Trail trail={trail} />
      <h1>Rent or buy {a}?</h1>
      <p className="lead" data-testid="answer">Rent if you need {it} for fewer than <b data-testid="break-even">{be} days</b>. Renting costs an estimated {money(day)} a day, and buying new an estimated {money(buy)}.</p>
      <VizBoard sections={[
        priceSection({ day, buy, be, rows, basis: basisText(d.model!.basis, d.item.buy_basis), heading: 'Cost of renting against buying', first: 'If you need it for' }),
        ...itemSection(d.item.facts, d.related, { heading: `Before you decide on ${a}`, links: rentVsBuyPath }),
        { id: 'leaves-out', heading: 'What buying leaves out', icon: 'wrench', paras: ['Storage, repairs, and what it loses in value when you sell it.'] }
      ]} />
      <VizFaq items={qa} />
      <p className="row"><Link className="btn btn--primary" href={itemPath(d.item.slug)}>See {n} rental prices</Link><Link className="btn btn--ghost ghost" href={earnPath(d.item.slug)}>Already own one? See what it could earn</Link></p>
    </div>
  );
}
