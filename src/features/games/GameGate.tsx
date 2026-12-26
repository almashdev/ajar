'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AppleRelayNote } from '@almash/kit/forms/relay-note';
import { usePathname } from 'next/navigation';
import dynamic from 'next/dynamic';
import { addSeen, countShown, mayShow, nextGame, savedPrize, type GameCfg, type GameKind, type GameMemory, type PrizeWord } from './rules';
import { send } from '@/features/track/Beacon';

// The lead-capture prize games. The browser only decides when to offer one (a small tab, never over the page by itself) and plays the animation; the server draws
// the prize (POST /api/game) and gives the code when the visitor leaves an email (the claim makes a lead). Twelve
// games take turns (rules.ts); which are on, and how often each comes, is the game_kinds setting.
const GameStage = dynamic(() => import('./GameStage'), { ssr: false });
export const TITLES: Record<GameKind, { title: string; pitch: string }> = {
  wheel: { title: 'Spin for a prize', pitch: 'Every spin wins something off your first rental.' },
  doors: { title: 'Pick a door', pitch: 'Every door opens on a prize.' },
  scratch: { title: 'Scratch to win', pitch: 'Scratch the card. Every card wins.' },
  blackjack: { title: 'Beat the dealer', pitch: 'One quick hand. Win or lose, you get a prize.' },
  cups: { title: 'Find the ball', pitch: 'Watch the cups, then pick one. Every cup hides a prize.' },
  plinko: { title: 'Drop to win', pitch: 'Drop the disc. Every slot is a prize.' },
  pack: { title: 'Rip the pack', pitch: 'Tear open the Ajar pack. The last card is your prize.' },
  coin: { title: 'Flip to win', pitch: 'Call heads or tails. Every flip wins.' },
  dice: { title: 'Roll to win', pitch: 'Roll the dice. Every roll wins.' },
  slots: { title: 'Pull the lever', pitch: 'Three reels. Every pull wins.' },
  drop: { title: 'Turn the handle', pitch: 'Every capsule holds a prize.' },
  mystery: { title: 'Pick a box', pitch: 'Three boxes. Every box holds a prize.' },
  jar: { title: 'Guess the cookies', pitch: 'Guess how many cookies are in the jar. Every guess wins.' }
};
const KEY = 'ajar.game', VISIT = 'ajar.visit';
const read = <T,>(s: Storage, k: string, d: T): T => { try { return JSON.parse(s.getItem(k) ?? '') as T; } catch { return d; } };
const write = (s: Storage, k: string, v: unknown) => { try { s.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };
interface Draw { state: 'won' | 'saved' | 'claimed' | 'later' | 'off'; prize?: string; label?: string; short?: string; rare?: boolean; replay?: boolean; prizes?: PrizeWord[]; kinds?: Partial<Record<GameKind, number>> }

/** Never over an account, a payment or a page someone opened from an email to do one thing. */
const QUIET = /^\/(account|sign-in|create-account|pay|become-a-lister|reset-password|update-password|verify-email|review|claim|sign|link-expired|unsubscribe)(\/|$)/;
export function GameGate({ cfg }: { cfg: GameCfg }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [offer, setOffer] = useState(false);
  const [kind, setKind] = useState<GameKind>('wheel');
  const [draw, setDraw] = useState<Draw | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [done, setDone] = useState<{ code: string; label: string } | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const exit = useRef(false);
  const [reduced, setReduced] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  // one draw at a time: two presses of the tab can come before the first draw answers, and a second draw would replace the game with "Your prize is saved" before it is played
  const drawing = useRef(false), shown = useRef(false);

  const start = useCallback(async () => {
    if (drawing.current) return;
    drawing.current = true;
    const m = read<GameMemory>(localStorage, KEY, {});
    setRevealed(false); setDone(null); setErr('');
    const r = (await fetch('/api/game', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ do: 'draw' }) }).then((x) => x.json()).catch(() => ({ state: 'off' }))) as Draw;
    drawing.current = false; setOffer(false);
    if (r.state === 'claimed') { write(localStorage, KEY, { ...m, claimedAt: Date.now() }); return; }
    if (r.state !== 'won' && r.state !== 'saved') return;
    // a game named in this browser's storage comes next (the browser tests walk all thirteen; the prize is the server's either way)
    const want = read<GameKind | null>(localStorage, 'ajar.game.next', null);
    const k = want && TITLES[want] ? want : nextGame({ seen: m.seen, last: m.last, weights: r.kinds, r: Math.random });
    if (!k) return;
    setKind(k); setDraw(r); if (r.state === 'saved') setRevealed(true);
    write(localStorage, KEY, { ...countShown(m, Date.now()), seen: addSeen(m.seen, k), last: k });
    shown.current = true; setOpen(true); send('game_shown');
  }, []);

  useEffect(() => {
    const now = Date.now();
    const v = read<{ pages: number; startedAt: number }>(sessionStorage, VISIT, { pages: 0, startedAt: now });
    v.pages += 1; write(sessionStorage, VISIT, v);
    const m = read<GameMemory>(localStorage, KEY, {});
    const t0 = setTimeout(() => setSaved(savedPrize(m, now)?.label ?? null), 0);
    if (QUIET.test(path)) return () => clearTimeout(t0);
    // the tab waits for the cookie notice, and does not start beside the rent form of a listing on a phone (one thing at the bottom at a time)
    let wait: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      clearTimeout(wait);
      if (document.querySelector('.ckbar')) { wait = setTimeout(check, 1000); return; }
      if (window.innerWidth < 900 && document.getElementById('rent')) return;
      if (!shown.current && mayShow(cfg, read<GameMemory>(localStorage, KEY, {}), { ...v, exit: exit.current }, Date.now())) setOffer(true);
    };
    const t = setTimeout(check, 1200);
    const timer = setTimeout(check, Math.max(0, cfg.seconds * 1000 - (now - v.startedAt)) + 300);
    const leave = (e: MouseEvent) => { if (e.clientY <= 0) { exit.current = true; check(); } };
    document.addEventListener('mouseout', leave);
    return () => { clearTimeout(t0); clearTimeout(t); clearTimeout(timer); clearTimeout(wait); document.removeEventListener('mouseout', leave); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  useEffect(() => { if (open) box.current?.focus(); }, [open]);
  useEffect(() => { const q = window.matchMedia('(prefers-reduced-motion: reduce)'); const t = setTimeout(() => setReduced(q.matches), 0); return () => clearTimeout(t); }, []);
  const close = () => { setOpen(false); shown.current = false; const m = read<GameMemory>(localStorage, KEY, {}); write(localStorage, KEY, { ...m, closedAt: Date.now() }); };
  const reveal = () => {
    setRevealed(true);
    if (draw?.label && !draw.replay) { const m = read<GameMemory>(localStorage, KEY, {}); write(localStorage, KEY, { ...m, won: { label: draw.label, at: Date.now() } }); setSaved(draw.label); }
  };
  async function claim(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy(true); setErr('');
    const f = new FormData(e.currentTarget);
    const r = await fetch('/api/game', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ do: 'claim', name: f.get('name'), email: f.get('email'), path: location.pathname }) }).then((x) => x.json()).catch(() => ({ error: 'That did not work. Try again.' }));
    setBusy(false);
    if (r.error) { setErr(String(r.error)); return; }
    setDone({ code: r.code, label: r.label }); setSaved(null);
    write(localStorage, KEY, { ...read<GameMemory>(localStorage, KEY, {}), claimedAt: Date.now() }); send('game_claimed');
  }
  const prize: PrizeWord | null = draw?.prize ? { key: draw.prize, short: draw.short ?? '', label: draw.label ?? '', replay: draw.replay, rare: draw.rare } : null;

  return (
    <>
      {(saved || offer) && !open && !QUIET.test(path) ? <div className="game-badge" data-ak-float="bl" data-ak-kind="game" data-ak-slot="0"><button type="button" className="btn btn--primary btn--sm amber sm" data-testid="game-tab" onClick={() => void start()}>{saved ? 'Your prize is saved: claim it' : 'Play for a prize'}</button></div> : null}
      {open && draw && !QUIET.test(path) ? (
        <div className="game" data-ak-card="" data-ak-kind="game" role="dialog" aria-modal="false" aria-labelledby="game-h" onKeyDown={(e) => { if (e.key === 'Escape') close(); }}>
          <div className="box" ref={box} tabIndex={-1}>
            <button type="button" className="x" aria-label="Close the game" onClick={close}>×</button>
            {done ? (
              <div className="stack center">
                <h2 id="game-h" style={{ marginTop: 0 }}>Your code: {done.code}</h2>
                <p>You won {done.label}. We emailed the code to you. It applies when you pay for your first rental.</p>
                <Link className="btn btn--primary" href="/rent" onClick={close}>Find something to rent</Link>
              </div>
            ) : !revealed && prize ? (
              <div className="center" data-game={kind}>
                <h2 id="game-h" style={{ marginTop: 0 }}>{TITLES[kind].title}</h2>
                <p className="muted">{TITLES[kind].pitch}</p>
                <GameStage kind={kind} prize={prize} prizes={draw.prizes ?? [prize]} reduced={reduced} onReveal={reveal} />
              </div>
            ) : draw.replay ? (
              <div className="stack center">
                <h2 id="game-h" style={{ marginTop: 0 }}>You won another go</h2>
                <button type="button" className="btn btn--primary amber" onClick={() => void start()}>Play again</button>
              </div>
            ) : (
              <div>
                <h2 id="game-h" style={{ marginTop: 0 }}>{draw.state === 'saved' ? 'Your prize is saved' : 'You won'}</h2>
                <p><strong>{draw.label}</strong>. Tell us where to send your code.</p>
                <form className="form" onSubmit={claim}>
                  <label className="field"><span>First name</span><input type="text" name="name" autoComplete="given-name" required maxLength={60} /></label>
                  <label className="field"><span>Email</span><input id="game-email" type="email" name="email" autoComplete="email" required /></label><AppleRelayNote inputId="game-email" />
                  {err ? <p className="note bad" role="alert">{err}</p> : null}
                  <button className="btn btn--primary" disabled={busy}>{busy ? 'Sending' : 'Send my code'}</button>
                  <p className="small muted">We email your code and Ajar news now and then. Unsubscribe with one click. See the <a href="/privacy">privacy policy</a>.</p>
                </form>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </>
  );
}
