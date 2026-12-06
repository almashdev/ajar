import Link from 'next/link';
import { notFound } from 'next/navigation';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { faq as faqLd } from '@almash/kit/src/seo/jsonld.ts';
import { SITE } from '@/lib/site-seo';
import { money } from '@/lib/format';
import { seoItem, seoTerms } from '@/server/seo';
import { JsonLd } from '@/features/site/parts';
import { rentDayCents, ladder, breakEvenDays } from '@/features/seo/estimate';
import { itemIndexable } from '@/features/seo/gate';
import { itemPath, earnPath, SLUG } from '@/features/seo/grammar';
import { fitTitle, fitDescription } from '@/features/seo/copy';
import { EstimateNote, Trail } from '@/features/seo/Blocks';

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
  const n = r.d.item.name.toLowerCase();
  return pageMeta(SITE, { title: fitTitle(`Rent or buy a ${n}?`), description: fitDescription(`Is it cheaper to rent or buy a ${n}? Estimated costs side by side.`, [`Buying costs the same as about ${r.be} days of renting.`]), path: `/rent-vs-buy/${r.d.item.slug}`, noindex: !r.decision.index });
}
export default async function RentVsBuy(p: P) {
  const r = await load(p);
  if (!r) notFound();
  const { d, terms, day, be } = r, n = d.item.name.toLowerCase(), buy = d.item.buy_cents!;
  const rows = ladder(day, buy, terms);
  const trail = [['Home', '/'], ['Catalogue', '/catalogue'], [d.category.name, `/catalogue/${d.category.id}`], [d.item.name, itemPath(d.item.slug)], ['Rent or buy']] as const;
  const qa = [{ question: `When is buying a ${n} cheaper than renting?`, answer: `A new one costs an estimated ${money(buy)}. At an estimated ${money(day)} a day, renting costs the same as buying after about ${be} days, so buy if you will use it for more days than that over its life, and rent if not. Buying also adds storage, upkeep and repairs.` }];
  return (
    <div className="wrap">
      <JsonLd trail={trail} path={`/rent-vs-buy/${d.item.slug}`} nodes={[r.decision.index ? faqLd(qa) : null]} />
      <Trail trail={trail} />
      <h1>Rent or buy a {n}?</h1>
      <p className="muted">Renting costs an estimated {money(day)} a day. Buying new costs an estimated {money(buy)}. Break-even is about <b data-testid="break-even">{be} days</b> of renting.</p>
      <div className="table-scroll" tabIndex={0} role="region" aria-label="Cost of renting against buying"><table className="data">
        <thead><tr><th scope="col">If you need it for</th><th scope="col">Renting costs about</th><th scope="col">Share of a new one</th></tr></thead>
        <tbody>{rows.map((x) => <tr key={x.label}><th scope="row">{x.label}</th><td>{money(x.rentCents)}</td><td>{x.shareOfBuy}%</td></tr>)}</tbody></table></div>
      <EstimateNote basis={`${d.model!.basis}; the new price is ${d.item.buy_basis.toLowerCase()}`} />
      <h2>What buying leaves out</h2>
      <p>The purchase price does not include somewhere to store it, repairs, or what it loses in value when you sell it. Renting from a neighbour has none of these; you pay for the days you use it.</p>
      {qa.map((x) => <div key={x.question}><h3>{x.question}</h3><p>{x.answer}</p></div>)}
      <p className="row"><Link className="btn btn--primary" href={itemPath(d.item.slug)}>See {n} rental prices</Link><Link className="btn btn--ghost ghost" href={earnPath(d.item.slug)}>Already own one? See what it could earn</Link></p>
    </div>
  );
}
