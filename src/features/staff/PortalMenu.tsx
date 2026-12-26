'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { deskOf } from './menu';

// The portal menu: desks in groups by job, the group of the open page and "Now" unfolded, and a box that jumps to a page by
// name (press / or Ctrl K, type, Enter). On a phone it opens over the page with its button kept at the top (ported from the
// reference platform's release 44); Esc and a new page close it. On a wide screen it is the sidebar.
export interface MenuGroup { title: string; desks: Array<{ href: string; label: string; words: string; n: number }> }
const N = ({ n }: { n: number }) => (n > 0 ? <span className="count">{n > 99 ? '99+' : n}</span> : null);
export function PortalMenu({ groups, children }: { groups: MenuGroup[]; children?: React.ReactNode }) {
  const path = usePathname(), router = useRouter(), jump = useRef<HTMLInputElement>(null);
  // open on the page it was opened on: a new page closes it without an effect
  const [openOn, setOpenOn] = useState<string | null>(null);
  const [q, setQ] = useState(''), [folds, setFolds] = useState<Record<string, boolean>>({});
  // words typed while the page was still loading (a slow phone) search too
  useEffect(() => { if (jump.current?.value) setQ(jump.current.value); }, []);
  const open = openOn === path, here = deskOf(path)?.href;
  const setOpen = (v: boolean) => setOpenOn(v ? path : null);
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setOpenOn(null); return; }
      const t = e.target as HTMLElement, typing = t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName);
      if ((e.key === '/' && !typing) || (e.key.toLowerCase() === 'k' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); setOpenOn(path); requestAnimationFrame(() => jump.current?.focus()); }
    };
    addEventListener('keydown', on);
    return () => removeEventListener('keydown', on);
  }, [path]);
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const all = groups.flatMap((g) => g.desks.map((d) => ({ ...d, group: g.title })));
  const hits = words.length ? all.filter((d) => words.every((w) => `${d.label} ${d.words} ${d.group}`.toLowerCase().includes(w))).sort((a, b) => Number(b.label.toLowerCase().startsWith(words[0]!)) - Number(a.label.toLowerCase().startsWith(words[0]!))) : null;
  // Enter opens a page when its name, or another name for it, has a word that starts like this; "Art" is then a person and not Start
  const sure = hits?.find((d) => ` ${d.label} ${d.words}`.toLowerCase().includes(` ${words[0]}`));
  const record = `/staff/search?q=${encodeURIComponent(q.trim())}`; // no page of that name: a rental, a person or a number
  const leave = () => { setQ(''); setOpenOn(null); };
  const line = (d: { href: string; label: string; n: number }) => <Link key={d.href} href={d.href} aria-current={d.href === here ? 'page' : undefined} onClick={leave}>{d.label}<N n={d.n} /></Link>;
  return (
    <aside className={`side${open ? ' is-open' : ''}`}>
      <button type="button" className="side-toggle btn sm" aria-expanded={open} aria-controls="portal-menu" onClick={() => setOpen(!open)} data-testid="portal-menu">{open ? 'Close menu' : 'Menu'}</button>
      <nav id="portal-menu" aria-label="Portal">
        <form role="search" onSubmit={(e) => { e.preventDefault(); if (sure) router.push(sure.href); else if (words.length) router.push(record); else return; leave(); }}>
          <input ref={jump} type="search" className="side-jump" placeholder="Find anything" aria-label="Find a page, a person or a number" title="Press / to jump here" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" data-testid="portal-jump" /></form>
        {hits ? <>{hits.map(line)}<Link href={record} onClick={leave} data-testid="portal-search">Search for &ldquo;{q.trim()}&rdquo;</Link></> : groups.map((g) => {
          const shown = folds[g.title] ?? (g.title === 'Now' || g.desks.some((d) => d.href === here)), n = g.desks.reduce((t, d) => t + d.n, 0);
          return (
            <div key={g.title}>
              <button type="button" className="side-group" aria-expanded={shown} onClick={() => setFolds({ ...folds, [g.title]: !shown })}><span>{g.title}</span>{shown ? null : <N n={n} />}
                <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M9 5l7 7-7 7" /></svg></button>
              {shown ? g.desks.map(line) : null}
            </div>);
        })}
        <div className="side-foot">{children}</div>
      </nav>
    </aside>
  );
}
