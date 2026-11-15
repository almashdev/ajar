import Link from 'next/link';
import type { Store } from '@/server/store';
import type { Account } from '@/server/account';

// A store's own frame: its name or logo, its colour, its links. Nothing of Ajar (no menu, footer, games or beacon).
export function StoreChrome({ store, account, children }: { store: Store | null; account: Account | null; children: React.ReactNode }) {
  if (!store) return <main id="main" className="wrap" style={{ padding: '48px 16px' }}>{children}</main>;
  return (
    <div className="store" style={{ ['--store' as string]: store.color }}>
      <header className="store-top"><div className="wrap row" style={{ justifyContent: 'space-between' }}>
        <Link href="/" className="store-brand">{store.logo ? <img src={`/media/${store.logo}`} alt="" width={40} height={40} /> : null}<span>{store.name}</span></Link>
        <nav aria-label="Store"><Link href="/">All items</Link>{account ? <Link href="/account">My rentals</Link> : <Link href="/sign-in">Sign in</Link>}</nav>
      </div></header>
      <main id="main">{children}</main>
      <footer className="store-foot"><div className="wrap">
        <p><strong>{store.name}</strong>{store.tagline ? ` · ${store.tagline}` : ''}</p>
        <p className="small"><Link href="/terms">Rental terms</Link> · <Link href="/privacy">Privacy</Link></p>
        <p className="small muted">{store.name} rents out its own items. Bookings and card payments are processed securely.</p>
      </div></footer>
    </div>
  );
}
