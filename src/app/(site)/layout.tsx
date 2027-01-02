import { stop } from '@almash/kit/time';
import '@almash/kit/seo-viz/viz.css';
import { Header, Footer } from '@/features/site/parts';
import { PublicChat } from '@/features/site/PublicChat';
import { Beacon } from '@/features/track/Beacon';
import { CookieNotice } from '@/features/site/CookieNotice';
import { Lens } from '@/features/site/Lens';
import { GameGate } from '@/features/games/GameGate';
import { boot } from '@/server/site';
import { currentAccount } from '@/server/account';
import { StopActing, TrayMount } from '@/features/uploads/leave';
import { when } from '@/lib/format';
import { notFound, unstable_rethrow } from 'next/navigation';
import { currentStore, storeHost } from '@/server/store';
import { Leads, PhotoBox } from '@/features/leads/Setup';
import { boxRules } from '@/server/leads';
import { StoreChrome } from '@/features/store/Chrome';

// a look at an account that ended sends the Admin back to the staff portal; any other trouble opens the page signed out
const nobody = (e: unknown) => { unstable_rethrow(e); return null; };

// The public site: header, footer, the first-party beacon and the prize game.
export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  if (await storeHost()) {
    const [store, acc] = await Promise.all([currentStore(), currentAccount().catch(nobody)]);
    if (!store) notFound();
    return <StoreChrome store={store} account={acc}>{children}{acc ? <TrayMount queue="member" user={acc.id} /> : null}</StoreChrome>;
  }
  const [b, account] = await Promise.all([boot(), currentAccount().catch(nobody)]); // a public page still opens; an account page asks again and says so
  const cfg = (b.settings.game_cfg ?? { on: false }) as { on: boolean; pages: number; seconds: number; exit: boolean };
  return (
    <>
      <Leads rules={boxRules(b)} />{account ? null : <PhotoBox rules={boxRules(b)} />}
      {account?.acting ? <div className="acting" role="status" data-testid="acting"><div className="wrap"><span><strong>{account.acting.staff_name}</strong> (Admin) {account.acting.view ? 'is looking at the account of' : 'is acting as'} <strong>{account.name}</strong> until {stop(when(account.acting.expires_at))} {account.acting.view ? 'You see what the member sees. Every change is refused.' : 'Every change is logged. Payments, payouts and passwords are read-only.'}</span>
        <StopActing view={account.acting.view} /></div></div> : null}
      <Header account={account} nav={b.nav} />
      <main id="main">{children}</main>
      <Footer boot={b} />
      <PublicChat />
      <Beacon />
      <CookieNotice />
      <Lens />
      {/* photos of an Admin who acts for a member stay apart from the member's own */}
      {account ? <TrayMount queue="member" user={account.acting ? `${account.acting.view ? 'view' : 'act'}.${account.id}` : account.id} /> : null}
      {cfg.on ? <GameGate cfg={cfg} /> : null}
    </>
  );
}
