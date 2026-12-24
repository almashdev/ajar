'use client';
import { useEffect, useState } from 'react';

// On a phone the rent panel is below the photos, so its price and button stay at the bottom of the screen until the panel
// itself is in view. Nothing shows on a wide screen, where the panel is beside the photos.
export function RentBar({ price, per, label, target }: { price: string; per: string; label: string; target: string }) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = document.getElementById(target); if (!el) return;
    const io = new IntersectionObserver(([e]) => setOn(!e!.isIntersecting), { rootMargin: '0px 0px -72px 0px' });
    io.observe(el); return () => io.disconnect();
  }, [target]);
  return on ? <div className="rentbar" data-testid="rent-bar"><span className="price">{price} <small>{per}</small></span><a className="btn btn--primary amber" href={`#${target}`}>{label}</a></div> : null;
}
