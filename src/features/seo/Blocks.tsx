import Link from 'next/link';
import { money } from '@/lib/format';
import { Crumbs } from '@/features/site/parts';
import { CategoryBar } from '@/features/site/CategoryBar';
import type { Live } from '@/server/seo';
import type { Words } from '@/features/seo/words';
import type { Source } from '@almash/kit/src/place-data/index.ts';

/** The words every estimate carries. */
export const EstimateNote = ({ basis }: { basis: string }) => <p className="muted small">Estimates, not quotes. {basis} Real prices are set by each lister and shown on their listing.</p>;

export function LiveFacts({ live, where, min }: { live: Live; where: string; min: number }) {
  if (!live.count) return <p className="note">No live listings {where} yet. Prices on this page are estimates. <Link href="/list-your-items">Be the first to list one</Link>.</p>;
  return (
    <>
      <ul className="facts" aria-label={`Live listings ${where}`}>
        <li><b>{live.count}</b>{live.count === 1 ? 'live listing' : 'live listings'}</li>
        <li><b>{money(live.min_cents)}</b>lowest price a day</li>
        <li><b>{money(live.median_cents)}</b>typical price a day</li>
        <li><b>{live.listers}</b>{live.listers === 1 ? 'lister' : 'listers'}</li>
      </ul>
      {live.count < min ? <p className="muted small">Only {live.count} so far, so treat these as a first look.</p> : null}
    </>
  );
}

export function HowRenting({ w }: { w: Words }) {
  return (
    <section aria-labelledby="how-h">
      <h2 id="how-h">{`How renting ${w.a} on Ajar works`}</h2>
      <ol className="steps">
        <li><b>Find one nearby</b>Browse live listings with photos, a day price and a pickup area.</li>
        <li><b>Send a rent request</b>Choose your days and add a short message. Sending a request costs nothing.</li>
        <li><b>The lister answers</b>They accept, decline or ask a question. If they are slow, our team follows up.</li>
        <li><b>Confirm and pick up</b>Sign the rental terms and pay on one page, then get the pickup details. Both sides are protected by verified accounts, condition photos and a claims process.</li>
      </ol>
      <p className="small"><Link href="/how-it-works">Full details, fees and what stays private</Link></p>
    </section>
  );
}

export function ListYours({ w, href }: { w: Words; href: string }) {
  return (
    <section className="card" aria-labelledby="list-h">
      <h2 id="list-h">{`Own ${w.a}? List ${w.it} for rent`}</h2>
      <p>Listing is free. You set the price and the rules, answer requests and keep the rental price less Ajar&rsquo;s commission.</p>
      <p className="row"><Link className="btn btn--primary amber" href="/list-your-items">List your items</Link><Link className="btn btn--ghost ghost" href={href}>See what you could earn</Link></p>
    </section>
  );
}

export const Trail = ({ trail }: { trail: ReadonlyArray<readonly [string, string?]> }) => <><Crumbs trail={trail} /><CategoryBar /></>;
/** Where the figures of a place's cards come from, with the years they cover. */
export function PlaceSources({ sources }: { sources: readonly Source[] }) {
  if (!sources.length) return null;
  return <p className="muted small" data-testid="place-sources">Place facts: {sources.map((x, i) => <span key={x.name}>{i ? ', ' : ''}<a href={x.url} rel="noopener">{x.name}</a>{x.vintage && !x.name.includes(x.vintage) && !/ to /.test(x.name) ? ` (${x.vintage})` : ''}</span>)}.</p>;
}
export function Related({ title, links }: { title: string; links: Array<{ href: string; label: string }> }) {
  if (!links.length) return null;
  return <section><h2>{title}</h2><ul className="chips">{links.map((l) => <li key={l.href}><Link href={l.href}>{l.label}</Link></li>)}</ul></section>;
}
