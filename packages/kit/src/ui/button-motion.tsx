'use client';
import { useEffect } from 'react';
import { magnet } from './button-motion-math.ts';

// REQ-075 (CarmaCars REQ-788): the pointer half of button-motion.css. One listener for the whole page: it tells the CSS
// where the pointer is on a button (--mx, --my) and how far the primary button leans toward it (--mag-x, --mag-y).
// Mouse and full motion only: it installs nothing on a phone, under reduced motion or when the pause control is on.

const BUTTON = '.btn, [data-bm]';
const PRIMARY = '.btn--primary, [data-bm="primary"]';
const OFF = '[disabled], [aria-disabled="true"]';

/** Installs the listener; returns the cleanup. Does nothing where motion is off. */
export function installButtonMotion(): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const ok = () => !window.matchMedia('(prefers-reduced-motion: reduce)').matches && document.documentElement.dataset.motion !== 'reduced';
  if (!ok() || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return () => undefined;
  let held: HTMLElement | null = null;
  const release = () => { if (held) { held.style.removeProperty('--mag-x'); held.style.removeProperty('--mag-y'); held = null; } };
  const move = (e: PointerEvent) => {
    if (!ok()) { release(); return; }
    const b = (e.target as Element | null)?.closest?.(BUTTON) as HTMLElement | null;
    if (held && held !== b) release();
    if (!b || b.matches(OFF)) return;
    const r = b.getBoundingClientRect();
    const dx = e.clientX - r.left, dy = e.clientY - r.top;
    b.style.setProperty('--mx', `${dx}px`);
    b.style.setProperty('--my', `${dy}px`);
    if (b.matches(PRIMARY)) { const m = magnet(dx, dy, r.width, r.height); b.style.setProperty('--mag-x', `${m.x}px`); b.style.setProperty('--mag-y', `${m.y}px`); held = b; }
  };
  document.addEventListener('pointermove', move, { passive: true });
  return () => { document.removeEventListener('pointermove', move); release(); };
}

/** Mount once in the root layout of a business. Renders nothing. */
export function ButtonMotion(): null {
  useEffect(() => installButtonMotion(), []);
  return null;
}
