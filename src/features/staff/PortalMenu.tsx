'use client';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

// The portal menu on a phone (ported from the reference platform's release 44): it opens over the page with its button
// kept at the top, so a long menu scrolls and still closes; Esc and a new page close it. On a wide screen it is the
// sidebar as before.
export function PortalMenu({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  // open on the page it was opened on: a new page closes it without an effect
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === path;
  const setOpen = (v: boolean) => setOpenOn(v ? path : null);
  useEffect(() => {
    if (!open) return;
    const on = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpenOn(null); };
    addEventListener('keydown', on);
    return () => removeEventListener('keydown', on);
  }, [open]);
  return (
    <aside className={`side${open ? ' is-open' : ''}`}>
      <button type="button" className="side-toggle btn sm" aria-expanded={open} aria-controls="portal-menu" onClick={() => setOpen(!open)} data-testid="portal-menu">{open ? 'Close menu' : 'Menu'}</button>
      <nav id="portal-menu" aria-label="Portal">{children}</nav>
    </aside>
  );
}
