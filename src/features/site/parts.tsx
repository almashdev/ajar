import { legalLine } from '@/emails/brand';
import { biggestPlaces } from '@/lib/big-places';
import Link from 'next/link';
import { rentalsOf } from '@/lib/format';
import { SiteMenu } from '@almash/kit/site-menu';
import { MENU } from '@/features/site/menu';
import { FootGroup } from '@/features/site/FootGroup';
import { InstallApp } from '@/features/site/InstallApp';
import { headers } from 'next/headers';
import { graph, jsonLdScript, organization, website, breadcrumbs, type Node, type Trail } from '@almash/kit/src/seo/jsonld.ts';
import { SITE, TAGLINE } from '@/lib/site-seo';
import type { Card, Boot, NavLink } from '@/server/site';
import type { Account } from '@/server/account';

// The parts every public page shares: header, footer, breadcrumbs with their JSON-LD, and the listing card.
export function Header({ account, nav = [] }: { account: Account | null; nav?: NavLink[] }) {
  return (
    <header className="top">
      <div className="wrap">
        <Link href="/" className="brand" aria-label="Ajar home"><img src="/brand/ajar-mark.svg" alt="" width={34} height={34} /><img src="/brand/ajar-type.svg" alt="" width={52} height={26} className="brand-type" /></Link>
        <nav className="nav" aria-label="Site">
          <div className="nav-bar"><SiteMenu items={MENU} /></div>
          <details className="nav-phone"><summary>Menu</summary><div className="nav-phone__panel"><SiteMenu items={MENU} variant="stack" /></div></details>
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
          <FootGroup title="Rent"><ul>{boot.categories.map((c) => <li key={c.id}><Link href={`/rent/${c.id}`}>{rentalsOf(c)}</Link></li>)}</ul></FootGroup>
          <FootGroup title="Places"><ul>{biggestPlaces(boot.places, 8).map((p) => <li key={p.id}><Link href={`/in/${p.id}`}>Rentals in {p.name}</Link></li>)}</ul></FootGroup>
          <FootGroup title="Ajar"><ul>
            <li><Link href="/about">About Ajar</Link></li><li><Link href="/how-it-works">How Ajar works</Link></li><li><Link href="/cancellation-policy">Cancellations</Link></li><li><Link href="/list-your-items">Earn by listing your items</Link></li>
            <li><Link href="/trust-and-safety">Trust and safety</Link></li><li><Link href="/faq">Questions and answers</Link></li><li><Link href="/answers">Answers about renting near you</Link></li><li><Link href="/guide">Member guide</Link></li><li><Link href="/blog">The Ajar blog</Link></li><li><Link href="/notes">Notes on how Ajar works</Link></li><li><Link href="/catalogue">Catalogue</Link></li><li><Link href="/shops">Rental shops</Link></li><li><Link href="/shops/towns">Shops by town</Link></li><li><Link href="/where">Where Ajar is open</Link></li><li><Link href="/search">Search on a map</Link></li><li><Link href="/buy">Buy from listers</Link></li><li><Link href="/careers">Careers at Ajar</Link></li><li><Link href="/contact">Contact the team</Link></li>
          </ul></FootGroup>
          <div><FootGroup title="Legal"><ul><li><Link href="/terms">Terms of use</Link></li><li><Link href="/privacy">Privacy policy</Link></li>
            {(boot.nav ?? []).filter((n) => n.area === 'footer').map((n) => <li key={n.href + n.label}><Link href={n.href}>{n.label}</Link></li>)}</ul></FootGroup>
            <InstallApp />
            {line ? <p style={{ marginTop: 14 }}><a href={`tel:${line}`}>Call us</a> or <a href={`sms:${line}`}>text us</a></p> : null}</div>
        </div>
        <p className="fine">{TAGLINE}<br />{legalLine(String(boot.settings.invite_mail_address ?? ''))} Prices in Canadian dollars.</p>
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

export { ListingCard } from './CardView';
export const Notice = ({ kind, children }: { kind?: 'ok' | 'bad'; children: React.ReactNode }) => <p className={`note ${kind ?? ''}`} role={kind === 'bad' ? 'alert' : 'status'}>{children}</p>;
/** The listings on a page as an ItemList (each item is a listing page with its own Product markup). */
export const itemList = (name: string, cards: Card[]): Node => ({ '@type': 'ItemList', name, numberOfItems: cards.length,
  itemListElement: cards.slice(0, 24).map((c, i) => ({ '@type': 'ListItem', position: i + 1, url: `${SITE.origin}/listing/${c.slug}`, name: c.title })) });
