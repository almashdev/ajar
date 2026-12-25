'use client';
import { useEffect, useRef, useState } from 'react';
import { mapLoad } from '@/server/actions/search';

// A small, still map of the area an item is in, drawn only once somebody scrolls to it. For a member it is the middle of their town
// with a wide circle and never an address; for a rental shop it is the shop's own public place.
const T = 256, W = 1024, H = 260;
export function AreaMap({ lat, lng, z = 11, tiles, label, exact = false }: { lat: number; lng: number; z?: number; tiles: string; label: string; exact?: boolean }) {
  const box = useRef<HTMLDivElement>(null), [on, setOn] = useState(false), [down, setDown] = useState(false);
  useEffect(() => {
    const el = box.current; if (!el) return;
    const io = new IntersectionObserver(([e]) => { if (e!.isIntersecting) { io.disconnect(); void mapLoad().then((ok) => (ok ? setOn(true) : setDown(true))); } }, { rootMargin: '200px' });
    io.observe(el); return () => io.disconnect();
  }, []);
  if (down) return null;
  const n = 2 ** z, r = (lat * Math.PI) / 180, px = ((lng + 180) / 360) * T * n, py = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * T * n, left = px - W / 2, top = py - H / 2;
  const cells: Array<[number, number]> = [];
  if (on) for (let x = Math.floor(left / T); x <= Math.floor((left + W) / T); x++) for (let y = Math.floor(top / T); y <= Math.floor((top + H) / T); y++) cells.push([x, y]);
  return (
    <div className="area" ref={box} role="img" aria-label={label} data-testid="area-map">
      <div className="area-in">{cells.map(([x, y]) => <img key={`${x}/${y}`} alt="" width={T} height={T} loading="lazy" onError={() => setDown(true)} src={tiles.replace('{z}', String(z)).replace('{x}', String(((x % n) + n) % n)).replace('{y}', String(y))} style={{ left: x * T - left, top: y * T - top }} />)}
        <span className={exact ? 'area-pin' : 'area-ring'} /></div>
      <span className="attr">&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a></span>
    </div>
  );
}
