'use client';
import { useEffect, useRef, useState } from 'react';
import { Photo } from '@/features/feed/Picture';
import { Arrow } from './AvailabilityCalendar';

// The photos of an item: swipe or press the arrows, small pictures below, and the whole screen on a press. Every photo is in the
// page itself, so a search engine sees them all. Before another photo opens the window gets "ajar:photo"; a listener that calls
// preventDefault() keeps the photo closed (the phone number box uses it) and calls `retry` when it may open after all.
export interface GalleryPhoto { src: string; alt: string }
export const PHOTO_EVENT = 'ajar:photo';
const mayOpen = (index: number, total: number, retry: () => void) => window.dispatchEvent(new CustomEvent(PHOTO_EVENT, { cancelable: true, detail: { index, total, retry } }));
export function Gallery({ photos, title, whole, onFail, children }: { photos: GalleryPhoto[]; title: string; /** photos of another website: never cut, so a name in them stays */ whole?: boolean; /** hears of a photo that does not load */ onFail?: (src: string) => void; children?: React.ReactNode }) {
  const [chosen, setAt] = useState(0), [open, setOpen] = useState(false), at = Math.max(0, Math.min(chosen, photos.length - 1)), fail = (src: string) => onFail && (() => onFail(src));
  const row = useRef<HTMLDivElement>(null), full = useRef<HTMLDialogElement>(null), seen = useRef(0), n = photos.length;
  const go = (i: number) => {
    const to = Math.max(0, Math.min(n - 1, i));
    const show = () => { seen.current = to; setAt(to); row.current?.scrollTo({ left: to * row.current.clientWidth, behavior: 'smooth' }); };
    if (to !== at && mayOpen(to, n, show)) show();
  };
  // a swipe moves the row by itself: the counter follows, and the gate may send it back
  useEffect(() => {
    const el = row.current; if (!el) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const on = () => { clearTimeout(t); t = setTimeout(() => {
      const i = Math.round(el.scrollLeft / Math.max(1, el.clientWidth)); if (i === seen.current) return;
      const show = () => { seen.current = i; setAt(i); };
      if (mayOpen(i, n, () => { show(); el.scrollTo({ left: i * el.clientWidth, behavior: 'smooth' }); })) show(); else el.scrollTo({ left: seen.current * el.clientWidth });
    }, 90); };
    el.addEventListener('scroll', on, { passive: true }); return () => { clearTimeout(t); el.removeEventListener('scroll', on); };
  }, [n]);
  useEffect(() => { const d = full.current; if (!d) return; if (open && !d.open) d.showModal(); if (!open && d.open) d.close(); }, [open]);
  const keys = (e: React.KeyboardEvent) => { if (e.key === 'ArrowLeft') { e.preventDefault(); go(at - 1); } if (e.key === 'ArrowRight') { e.preventDefault(); go(at + 1); } };
  const big = photos[at];
  return (
    <figure className={whole ? 'gal gal--whole' : 'gal'} data-testid="gallery" data-count={n}>
      <div className="gal-main">
        <div className="gal-row" ref={row}>{photos.map((p, i) => (
          <button type="button" className="gal-slide" key={p.src} aria-label={`Photo ${i + 1} of ${n}, whole screen`} tabIndex={i === at ? 0 : -1} onClick={() => { if (mayOpen(i, n, () => setOpen(true))) setOpen(true); }}>
            <Photo src={p.src} alt={p.alt || `${title}, photo ${i + 1}`} width={1200} height={900} loading={i ? 'lazy' : 'eager'} fetchPriority={i ? undefined : 'high'} onFail={fail(p.src)} /></button>))}</div>
        {n > 1 ? <><button type="button" className="gal-arrow gal-arrow--l" aria-label="Photo before" disabled={at === 0} onClick={() => go(at - 1)}><Arrow left /></button>
          <button type="button" className="gal-arrow gal-arrow--r" aria-label="Next photo" disabled={at === n - 1} onClick={() => go(at + 1)}><Arrow /></button>
          <span className="gal-count" aria-live="polite">{at + 1} of {n}</span></> : null}
      </div>
      {n > 1 ? <ul className="gal-thumbs" aria-label="All photos">{photos.map((p, i) => <li key={p.src}><button type="button" aria-label={`Show photo ${i + 1}`} aria-current={i === at ? 'true' : undefined} onClick={() => go(i)}><Photo src={p.src} alt={p.alt || `${title}, photo ${i + 1}`} width={120} height={90} loading="lazy" onFail={fail(p.src)} /></button></li>)}</ul> : null}
      {children}
      <dialog ref={full} className="gal-full" aria-label={`Photos of ${title}`} onClose={() => setOpen(false)} onKeyDown={keys} onClick={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
        {open && big ? <><Photo src={big.src} alt={big.alt || `${title}, photo ${at + 1}`} />
          <p><span>{at + 1} of {n}</span><button type="button" autoFocus onClick={() => setOpen(false)}>Close</button></p>
          {n > 1 ? <><button type="button" className="gal-arrow gal-arrow--l" aria-label="Photo before" disabled={at === 0} onClick={() => go(at - 1)}><Arrow left /></button><button type="button" className="gal-arrow gal-arrow--r" aria-label="Next photo" disabled={at === n - 1} onClick={() => go(at + 1)}><Arrow /></button></> : null}</> : null}
      </dialog>
    </figure>
  );
}
