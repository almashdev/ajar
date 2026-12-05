'use client';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { describeOverlays, topOverlay, type Overlay } from './bug-overlay.ts';

// "Report a bug" stays clickable above every pop-up, modal, drawer or sheet (reference platform release 50, 3900). Put it
// once in a portal's frame beside the business's own Report a bug button or link. While a native modal dialog is open
// (everything outside it is inert) a copy of the button is rendered inside it, the only place not inert; for any other
// pop-up (aria-modal, or a dialog covering the header's button) it is rendered at the end of the page above everything.
// The app lock (data-app-lock) is left alone. Pressing it goes to the business's report (`href`, with the page and the
// open pop-ups as `page` and `popup`), or calls `onOpen` with them.
// `trigger`: the CSS selector of the business's own button or link, so the copy shows only when that one is covered.
export function BugOverPopup({ href, onOpen, trigger, label = 'Report a bug' }: { href?: string; onOpen?: (facts: { page: string; popup: string }) => void; trigger?: string; label?: string }) {
  const [over, setOver] = useState<Overlay | null>(null);
  const raf = useRef(0);
  useEffect(() => {
    const check = () => { raf.current = 0; const t = trigger ? document.querySelector<HTMLElement>(trigger) : null; const o = topOverlay(t, null); setOver((was) => (was?.el === o?.el && was?.mode === o?.mode ? was : o)); };
    const later = () => { if (!raf.current) raf.current = requestAnimationFrame(check); };
    const mo = new MutationObserver(later);
    mo.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open', 'aria-modal', 'hidden', 'class', 'inert'] });
    window.addEventListener('resize', later);
    later();
    return () => { mo.disconnect(); window.removeEventListener('resize', later); if (raf.current) cancelAnimationFrame(raf.current); };
  }, [trigger]);
  if (!over) return null;
  const go = () => {
    const facts = { page: `${location.pathname}${location.search}`.slice(0, 300), popup: describeOverlays(null).slice(0, 400) };
    if (onOpen) { onOpen(facts); return; }
    if (href) { const u = new URL(href, location.origin); u.searchParams.set('page', facts.page); if (facts.popup) u.searchParams.set('popup', facts.popup); location.assign(u.toString()); }
  };
  return createPortal(
    <button type="button" onClick={go} data-testid="bug-report-float" data-bug-report-ui
      style={{ position: 'fixed', left: 'max(12px, env(safe-area-inset-left, 0px))', bottom: 'max(12px, env(safe-area-inset-bottom, 0px))', zIndex: 2147483000, display: 'inline-flex', alignItems: 'center',
        gap: '.4rem', minHeight: 40, padding: '.4rem .8rem', margin: 0, whiteSpace: 'nowrap', background: 'var(--surface, #fff)', color: 'var(--ink, #111)', border: '1px solid var(--line, #ccc)',
        borderRadius: 999, boxShadow: '0 4px 16px rgb(0 0 0 / .18)', font: 'inherit', fontSize: '.875rem', cursor: 'pointer' }}>
      <svg viewBox="0 0 24 24" aria-hidden="true" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M8 9a4 4 0 0 1 8 0v5a4 4 0 0 1-8 0z" /><path d="M12 9v9M4 13h4M16 13h4M5 7l3 2M19 7l-3 2M5 19l3-2M19 19l-3-2M10 5l-1-2M14 5l1-2" /></svg>
      <span>{label}</span>
    </button>, over.mode === 'inside' ? over.el : document.body);
}
