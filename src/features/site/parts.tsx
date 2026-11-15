import Link from 'next/link';
import { headers } from 'next/headers';
import { graph, jsonLdScript, organization, website, breadcrumbs, type Node, type Trail } from '@almash/kit/seo/jsonld.ts';
import { SITE, TAGLINE } from '@/lib/site-seo';
import { money, CONDITIONS } from '@/lib/format';
import { media, type Card, type Boot, type NavLink } from '@/server/site';
import type { Account } from '@/server/account';

// The parts every public page shares: header, footer, breadcrumbs with their JSON-LD, and the listing card.
export function Header({ account, nav = [] }: { account: Account | null; nav?: NavLink[] }) {
  return (
    <header className="top">
      <div className="wrap">
        <Link href="/" className="brand" aria-label="Ajar home"><img src="/brand/ajar-mark.svg" alt="" width={34} height={34} />ajar</Link>
        <nav className="nav" aria-label="Main">
          <Link href="/rent">Browse rentals</Link>
          <Link href="/list-your-items">List your items</Link>
          <Link href="/how-it-works">How it works</Link>
          {nav.filter((n) => n.area === 'header').map((n) => <Link key={n.href + n.label} href={n.href}>{n.label}</Link>)}
          {account ? <Link href="/account">My account</Link> : <Link href="/sign-in">Sign in</Link>}
        </nav>
      </div>
    </header>
  );
}

export function Footer({ boot }: { boot: Boot }) {
  const line = String(boot.settings.shared_line_e164 ?? '');
  return (
    <footer className="foot">
      <div className="wrap">
        <div className="cols">
          <div><h2>Rent</h2><ul>{boot.categories.map((c) => <li key={c.id}><Link href={`/rent/${c.id}`}>{c.name} rentals</Link></li>)}</ul></div>
          <div><h2>Places</h2><ul>{boot.places.filter((p) => p.gta).slice(0, 8).map((p) => <li key={p.id}><Link href={`/in/${p.id}`}>Rentals in {p.name}</Link></li>)}</ul></div>
          <div><h2>Ajar</h2><ul>
            <li><Link href="/about">About Ajar</Link></li><li><Link href="/how-it-works">How Ajar works</Link></li><li><Link href="/list-your-items">Earn by listing your items</Link></li>
            <li><Link href="/trust-and-safety">Trust and safety</Link></li><li><Link href="/faq">Questions and answers</Link></li><li><Link href="/guide">Member guide</Link></li><li><Link href="/blog">The Ajar blog</Link></li><li><Link href="/search">Search on a map</Link></li><li><Link href="/buy">Buy from listers</Link></li><li><Link href="/careers">Careers at Ajar</Link></li><li><Link href="/contact">Contact the team</Link></li>
          </ul></div>
          <div><h2>Legal</h2><ul><li><Link href="/terms">Terms of use</Link></li><li><Link href="/privacy">Privacy policy</Link></li>
            {(boot.nav ?? []).filter((n) => n.area === 'footer').map((n) => <li key={n.href + n.label}><Link href={n.href}>{n.label}</Link></li>)}</ul>
            {line ? <p style={{ marginTop: 14 }}><a href={`tel:${line}`}>Call us</a> or <a href={`sms:${line}`}>text us</a></p> : null}</div>
        </div>
        <p className="fine">{TAGLINE}<br />Ajar is a brand of Almash Corp, Toronto, Ontario. Prices in Canadian dollars.</p>
      </div>
    </footer>
  );
}

/** Organization and WebSite on every page, the page's own nodes, and its breadcrumbs. */
export async function JsonLd({ nodes = [], trail, path }: { nodes?: Array<Node | null>; trail?: Trail; path?: string }) {
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  const g = graph([organization(SITE, { description: 'A peer-to-peer marketplace to rent anything from people nearby.' }), website(SITE, { searchPath: '/rent' }), ...nodes, trail && path ? breadcrumbs(SITE, trail, path) : null]);
  return <script type="application/ld+json" nonce={nonce} dangerouslySetInnerHTML={{ __html: jsonLdScript(g) }} />;
}
export function Crumbs({ trail }: { trail: Trail }) {
  return (
    <nav className="crumbs" aria-label="Breadcrumb"><ol>
      {trail.map(([name, href], i) => <li key={i}>{href && i < trail.length - 1 ? <Link href={href}>{name}</Link> : <span aria-current="page">{name}</span>}</li>)}
    </ol></nav>
  );
}

export function ListingCard({ c, eager = false }: { c: Card; eager?: boolean }) {
  return (
    <li className={`lcard${c.promoted || c.featured ? ' sponsored' : ''}`}>
      <Link href={c.promoted ? `/sp/${c.promoted}` : `/listing/${c.slug}`} {...(c.promoted ? { rel: 'sponsored nofollow', prefetch: false } : {})}>
        <div className="ph">{c.photo ? <img src={media(c.photo.key)} alt={c.photo.alt || c.title} width={400} height={300} loading={eager ? 'eager' : 'lazy'} decoding="async" /> : null}</div>
        <div className="body">
          {c.promoted || c.featured ? <span className="badge sponsored-mark">{c.featured && !c.promoted ? 'Featured · Sponsored' : 'Sponsored'}</span> : null}
          <h3>{c.title}</h3>
          {c.clearance ? <span className="badge warn">Clearance</span> : null}
          {c.sale_mode === 'sell' && c.sale_price_cents ? <span className="price">{money(c.sale_price_cents, c.currency ?? 'CAD')} <small>to buy</small>{c.sale_was_cents ? <s className="small muted"> {money(c.sale_was_cents, c.currency ?? 'CAD')}</s> : null}</span>
            : <span className="price">{money(c.price_day_cents, c.currency ?? 'CAD')} <small>a day</small>{c.sale_mode === 'both' && c.sale_price_cents ? <small className="muted"> or {money(c.sale_price_cents, c.currency ?? 'CAD')} to buy</small> : null}</span>}
          <span className="muted small">{c.place} · {CONDITIONS[c.condition] ?? ''}</span>
        </div>
      </Link>
    </li>
  );
}
export const Notice = ({ kind, children }: { kind?: 'ok' | 'bad'; children: React.ReactNode }) => <p className={`note ${kind ?? ''}`} role={kind === 'bad' ? 'alert' : 'status'}>{children}</p>;
/** The listings on a page as an ItemList (each item is a listing page with its own Product markup). */
export const itemList = (name: string, cards: Card[]): Node => ({ '@type': 'ItemList', name, numberOfItems: cards.length,
  itemListElement: cards.slice(0, 24).map((c, i) => ({ '@type': 'ListItem', position: i + 1, url: `${SITE.origin}/listing/${c.slug}`, name: c.title })) });
