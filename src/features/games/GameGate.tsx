'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { countShown, mayShow, nextGame, savedPrize, shownToday, wheelTurn, type GameCfg, type GameKind, type GameMemory } from './rules';
import { send } from '@/features/track/Beacon';

// The lead-capture prize game. The browser only decides when to show it and draws the animation; the server draws the
// prize (POST /api/game) and gives the code when the visitor leaves an email (the claim makes a lead).
const KEY = 'ajar.game', VISIT = 'ajar.visit';
const read = <T,>(s: Storage, k: string, d: T): T => { try { return JSON.parse(s.getItem(k) ?? '') as T; } catch { return d; } };
const write = (s: Storage, k: string, v: unknown) => { try { s.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };
interface Draw { state: 'won' | 'saved' | 'claimed' | 'later' | 'off'; prize?: string; label?: string; replay?: boolean; slices?: Array<{ id: string; label: string }> }
const COLORS = ['#12322B', '#E8A33D', '#1E4A40', '#F0B45C', '#2C6557', '#FBEBCB'];

export function GameGate({ cfg }: { cfg: GameCfg }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<GameKind>('wheel');
  const [draw, setDraw] = useState<Draw | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [done, setDone] = useState<{ code: string; label: string } | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const exit = useRef(false);
  const box = useRef<HTMLDivElement>(null);

  const start = useCallback(async () => {
    const m = read<GameMemory>(localStorage, KEY, {});
    setKind(nextGame(shownToday(m, Date.now())));
    setRevealed(false); setDone(null); setErr('');
    const r = (await fetch('/api/game', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ do: 'draw' }) }).then((x) => x.json()).catch(() => ({ state: 'off' }))) as Draw;
    if (r.state === 'claimed') { write(localStorage, KEY, { ...m, claimedAt: Date.now() }); return; }
    if (r.state !== 'won' && r.state !== 'saved') return;
    setDraw(r); if (r.state === 'saved') setRevealed(true);
    write(localStorage, KEY, countShown(m, Date.now()));
    setOpen(true); send('game_shown');
  }, []);

  useEffect(() => {
    const now = Date.now();
    const v = read<{ pages: number; startedAt: number }>(sessionStorage, VISIT, { pages: 0, startedAt: now });
    v.pages += 1; write(sessionStorage, VISIT, v);
    const m = read<GameMemory>(localStorage, KEY, {});
    const t0 = setTimeout(() => setSaved(savedPrize(m, now)?.label ?? null), 0);
    if (/^\/(account|sign-in|create-account)/.test(path)) return () => clearTimeout(t0);
    const check = () => { if (!open && mayShow(cfg, read<GameMemory>(localStorage, KEY, {}), { ...v, exit: exit.current }, Date.now())) void start(); };
    const t = setTimeout(check, 1200);
    const timer = setTimeout(check, Math.max(0, cfg.seconds * 1000 - (now - v.startedAt)) + 300);
    const leave = (e: MouseEvent) => { if (e.clientY <= 0) { exit.current = true; check(); } };
    document.addEventListener('mouseout', leave);
    return () => { clearTimeout(t0); clearTimeout(t); clearTimeout(timer); document.removeEventListener('mouseout', leave); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  useEffect(() => { if (open) box.current?.focus(); }, [open]);
  const close = () => { setOpen(false); const m = read<GameMemory>(localStorage, KEY, {}); write(localStorage, KEY, { ...m, closedAt: Date.now() }); };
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
  const slices = draw?.slices ?? [];
  const turn = revealed && draw?.prize ? wheelTurn(slices.map((s) => s.id), draw.prize) : 0;
  const wheelBg = slices.length ? `conic-gradient(${slices.map((_, i) => `${COLORS[i % COLORS.length]} ${(i * 360) / slices.length}deg ${((i + 1) * 360) / slices.length}deg`).join(', ')})` : '#12322B';

  return (
    <>
      {saved && !open ? <div className="game-badge"><button type="button" className="btn amber sm" onClick={() => void start()}>Your prize is saved: claim it</button></div> : null}
      {open && draw ? (
        <div className="game" role="dialog" aria-modal="true" aria-labelledby="game-h" onKeyDown={(e) => { if (e.key === 'Escape') close(); }}>
          <div className="box" ref={box} tabIndex={-1}>
            <button type="button" className="x" aria-label="Close the game" onClick={close}>×</button>
            {done ? (
              <div className="stack center">
                <h2 id="game-h" style={{ marginTop: 0 }}>Your code: {done.code}</h2>
                <p>You won {done.label}. We emailed the code to you. It applies when you pay for your first rental.</p>
                <Link className="btn" href="/rent" onClick={close}>Find something to rent</Link>
              </div>
            ) : !revealed ? (
              <div className="center">
                <h2 id="game-h" style={{ marginTop: 0 }}>{kind === 'wheel' ? 'Spin for a prize' : 'Pick a door'}</h2>
                <p className="muted">Every play wins something off your first rental.</p>
                {kind === 'wheel' ? (
                  <><div className="wheel-wrap"><div className="wheel" style={{ background: wheelBg, transform: `rotate(${turn}deg)` }} aria-hidden="true" /></div>
                    <button type="button" className="btn amber" onClick={reveal}>Spin the wheel</button></>
                ) : (
                  <div className="doors">{[1, 2, 3].map((n) => <button type="button" key={n} onClick={reveal} aria-label={`Open door ${n}`}>{n}</button>)}</div>
                )}
              </div>
            ) : draw.replay ? (
              <div className="stack center">
                <h2 id="game-h" style={{ marginTop: 0 }}>You won another go</h2>
                <button type="button" className="btn amber" onClick={() => void start()}>Play again</button>
              </div>
            ) : (
              <div>
                {kind === 'wheel' && slices.length ? <div className="wheel-wrap"><div className="wheel" style={{ background: wheelBg, transform: `rotate(${turn}deg)`, width: 120, height: 120 }} aria-hidden="true" /></div> : null}
                <h2 id="game-h" style={{ marginTop: 0 }}>{draw.state === 'saved' ? 'Your prize is saved' : 'You won'}</h2>
                <p><strong>{draw.label}</strong>. Tell us where to send your code.</p>
                <form className="form" onSubmit={claim}>
                  <label className="field"><span>First name</span><input type="text" name="name" autoComplete="given-name" required maxLength={60} /></label>
                  <label className="field"><span>Email</span><input type="email" name="email" autoComplete="email" required /></label>
                  {err ? <p className="note bad" role="alert">{err}</p> : null}
                  <button className="btn" disabled={busy}>{busy ? 'Sending' : 'Send my code'}</button>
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
