'use client';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { rankItems, type Item, type RecordGroup } from './rank.ts';

// The one search box of a site and its portals (from CarmaCars features/search/SiteSearch.tsx, brand-neutral).
// "/" or Ctrl+K (Cmd+K on a Mac) opens it, except where a page has its own: an element with data-testid="admin-jump"
// keeps Ctrl+K, and one with data-shortcut="/" keeps "/". On a phone it fills the screen. Arrows choose, Enter opens, Esc closes.
//   public     `indexUrl` returns { items: Item[] }, one small list searched here
//   signed in  `mineUrl` (optional) returns { q, groups, signedIn, message }: the person's own records
// Import '@almash/kit/search/search.css' once. `navigate` is the router push (default: location.assign).
type Option = { key: string; label: string; sub?: string; href: string; group: string };

const loads = new Map<string, Promise<Item[]>>();
function loadIndex(url: string): Promise<Item[]> {
  let p = loads.get(url);
  if (!p) {
    p = fetch(url, { credentials: 'omit' }).then((r) => (r.ok ? r.json() : { items: [] }))
      .then((j: { items?: Item[] }) => (Array.isArray(j.items) ? j.items : []))
      .catch(() => { loads.delete(url); return [] as Item[]; });
    loads.set(url, p);
  }
  return p;
}

export function SiteSearch({ brand, groups, order, indexUrl = '/api/search/index', mineUrl, navigate, placeholder = 'A page, a product, a number', hint }: {
  brand: string;
  /** group key to its heading, e.g. { pages: 'Pages', help: 'Help' } */
  groups: Record<string, string>;
  /** the order the groups show in (default: the keys of `groups`) */
  order?: string[];
  indexUrl?: string;
  mineUrl?: string;
  navigate?: (href: string) => void;
  placeholder?: string;
  hint?: string;
}) {
  const dlg = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const idp = useId().replace(/[^\w-]/g, '');
  const [items, setItems] = useState<Item[]>([]);
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  const [records, setRecords] = useState<{ q: string; groups: RecordGroup[]; message?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const signedOut = useRef(false);
  const seq = order ?? Object.keys(groups);

  const open = () => {
    setQ(''); setAt(0); setRecords(null);
    if (!dlg.current?.open) dlg.current?.showModal();
    requestAnimationFrame(() => input.current?.focus());
    void loadIndex(indexUrl).then(setItems);
  };
  const close = () => dlg.current?.close();

  useEffect(() => {
    const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
    const on = (e: KeyboardEvent) => {
      if (dlg.current?.open) return;
      const k = (e.key ?? '').toLowerCase(); // autofill fires keydown with no key
      if ((e.metaKey || e.ctrlKey) && !e.altKey && k === 'k') {
        if (document.querySelector('[data-testid="admin-jump"]')) return;
        e.preventDefault(); open(); return;
      }
      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey && !typing(e.target)) {
        if (document.querySelector('[data-shortcut="/"]')) return;
        e.preventDefault(); open();
      }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  });

  useEffect(() => {
    const term = q.trim();
    if (!mineUrl || term.length < 2 || signedOut.current) return;
    let live = true;
    const t = window.setTimeout(() => {
      setBusy(true);
      fetch(`${mineUrl}?q=${encodeURIComponent(term)}`, { credentials: 'same-origin', cache: 'no-store' })
        .then((r) => r.json())
        .then((j: { groups?: RecordGroup[]; signedIn?: boolean; message?: string }) => {
          if (!live) return;
          if (j.signedIn === false) { signedOut.current = true; setRecords(null); return; }
          setRecords({ q: term, groups: Array.isArray(j.groups) ? j.groups : [], message: j.message });
        })
        .catch(() => undefined)
        .finally(() => { if (live) setBusy(false); });
    }, 220);
    return () => { live = false; window.clearTimeout(t); };
  }, [q, mineUrl]);

  const options = useMemo<Option[]>(() => {
    const term = q.trim();
    if (!term) return [];
    const out: Option[] = [];
    if (records && records.q === term) {
      for (const g of records.groups) for (const r of g.rows.slice(0, 6)) out.push({ key: `r-${g.key}-${r.href}`, label: r.title, sub: r.sub, href: r.href, group: g.label });
    }
    const found = rankItems(items, term, 24);
    for (const g of seq) for (const it of found.filter((x) => x.g === g).slice(0, 6)) out.push({ key: `i-${it.h}-${it.t}`, label: it.t, sub: it.s, href: it.h, group: groups[g] ?? g });
    return out;
  }, [q, items, records, groups, seq]);

  const go = (href: string) => { close(); if (navigate) navigate(href); else window.location.assign(href); };
  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setAt((a) => Math.min(options.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((a) => Math.max(0, a - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); const o = options[at]; if (o) go(o.href); }
  };
  useEffect(() => { document.getElementById(`${idp}-o${at}`)?.scrollIntoView({ block: 'nearest' }); }, [at, idp]);

  const list = `${idp}-list`;
  let lastGroup = '';
  const icon = (n: number) => (
    <svg viewBox="0 0 20 20" width={n} height={n} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"><path d="M8.5 3a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM12.5 12.5 17 17" /></svg>);
  return (
    <>
      <button type="button" className="aksr-btn" onClick={open} aria-label="Search" aria-haspopup="dialog" aria-keyshortcuts="/ Control+K Meta+K" data-testid="site-search">
        {icon(18)}<span className="aksr-btn__label">Search</span><kbd className="aksr-btn__kbd" aria-hidden="true">/</kbd>
      </button>
      <dialog ref={dlg} className="aksr" aria-labelledby={`${idp}-t`} data-testid="site-search-dialog" onClick={(e) => { if (e.target === dlg.current) close(); }}>
        <div className="aksr__panel">
          <h2 className="aksr__vh" id={`${idp}-t`}>Search {brand}</h2>
          <div className="aksr__field">
            {icon(20)}
            <label className="aksr__vh" htmlFor={`${idp}-q`}>Search {brand}</label>
            <input ref={input} id={`${idp}-q`} className="aksr__input" type="search" role="combobox" aria-expanded={options.length > 0} aria-controls={list} aria-autocomplete="list"
              aria-activedescendant={options[at] ? `${idp}-o${at}` : undefined} autoComplete="off" spellCheck={false} enterKeyHint="go"
              placeholder={placeholder} value={q} onChange={(e) => { setQ(e.target.value); setAt(0); }} onKeyDown={onKey} data-testid="site-search-input" />
            <button type="button" className="aksr__close" onClick={close} aria-label="Esc, close the search">Esc</button>
          </div>
          <ul className="aksr__list" id={list} role="listbox" aria-label="Results" data-testid="site-search-results">
            {options.map((o, i) => {
              const head = o.group !== lastGroup ? o.group : null;
              lastGroup = o.group;
              return (
                <li key={o.key} id={`${idp}-o${i}`} role="option" aria-selected={i === at} className={`aksr__opt${i === at ? ' is-on' : ''}${head ? ' aksr__opt--first' : ''}`}
                  data-group={head ?? undefined} onMouseEnter={() => setAt(i)} onClick={() => go(o.href)}>
                  <span className="aksr__label">{o.label}</span>
                  {o.sub && <span className="aksr__sub">{o.sub}</span>}
                </li>);
            })}
          </ul>
          <p className="aksr__foot" role="status" aria-live="polite">
            {!q.trim() ? (hint ?? 'Pages and help. Signed in, your own records too.')
              : busy && !options.length ? 'Searching'
              : records?.message ?? (!options.length ? `Nothing matches "${q.trim()}". Try fewer letters or another word.` : `${options.length} found`)}
          </p>
        </div>
      </dialog>
    </>
  );
}
