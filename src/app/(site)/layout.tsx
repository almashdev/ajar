import { Header, Footer } from '@/features/site/parts';
import { Beacon } from '@/features/track/Beacon';
import { GameGate } from '@/features/games/GameGate';
import { boot } from '@/server/site';
import { currentAccount } from '@/server/account';

// The public site: header, footer, the first-party beacon and the prize game.
export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const [b, account] = await Promise.all([boot(), currentAccount()]);
  const cfg = (b.settings.game_cfg ?? { on: false }) as { on: boolean; pages: number; seconds: number; exit: boolean };
  return (
    <>
      <Header account={account} />
      <main id="main">{children}</main>
      <Footer boot={b} />
      <Beacon />
      {cfg.on ? <GameGate cfg={cfg} /> : null}
    </>
  );
}
