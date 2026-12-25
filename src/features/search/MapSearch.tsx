'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Doorway } from '@/features/site/CatIcon';
import { dayWord, money, plural } from '@/lib/format';
import { apart, groupPins, lat2y, lon2x, MAX_ZOOM, middle, TILE } from '@/features/search/pins';
import { mapLoad, mapSearch, type MapLister, type MapResult, type MapRow, type MapShop } from '@/server/actions/search';

// The map beside the list, with the rental shops that have a fitting item (REQ-031). Map tiles drawn as images (no script from a map provider), one pin per listing at its
// area's centre, the list following the map. Drag to move, the buttons or the wheel to zoom. When the day's map cap
// is reached the page shows the list only.
const MOST = 100; // as many as app.api_map_search answers with
const x2lon = (x: number, z: number) => (x / (TILE * 2 ** z)) * 360 - 180;
const y2lat = (y: number, z: number) => { const n = Math.PI - (2 * Math.PI * y) / (TILE * 2 ** z); return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))); };
/** One thing on the map: a shop, a listing or a lister, with the words of its pin and of its line in the list. */
interface Mark { key: string; kind: 'shop' | 'listing' | 'lister'; lat: number; lng: number; href: string; label: string; name: string; note: string }
const KINDS: Array<[Mark['kind'], string]> = [['shop', 'shop'], ['listing', 'listing'], ['lister', 'lister']];
/** "2 shops and 3 listings" */
const counted = (at: Mark[]) => KINDS.map(([k, w]) => [at.filter((m) => m.kind === k).length, w] as const).filter(([n]) => n).map(([n, w]) => plural(n, w)).join(' and ');
/** The list takes the focus once, when it opens. */
const focusOnce = (el: HTMLElement | null) => el?.focus({ preventScroll: true });

export function MapSearch({ initial, query, tiles, problem = null, shops = 0 }: { /** rental shops shown under the map */ shops?: number; initial: MapResult; problem?: string | null; query: { category?: string; q?: string; near?: string; sort?: string }; tiles: string }) {
  const [rows, setRows] = useState<MapRow[]>(initial.rows);
  const [listers, setListers] = useState<MapLister[]>(initial.listers ?? []);
  const [stores, setStores] = useState<MapShop[]>(initial.shops ?? []);
  const [pins, setPins] = useState<'items' | 'listers'>('items');
  const [mapOn, setMapOn] = useState<boolean | null>(null);
  const [msg, setMsg] = useState<string | null>(problem);
  const [sort, setSort] = useState(query.sort === 'distance' ? 'distance' : 'newest');
  const [me, setMe] = useState<{ lat: number; lng: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 600, h: 420 });
  const start = initial.near ?? (initial.rows[0] ? { lat: initial.rows[0].area.lat, lng: initial.rows[0].area.lng } : initial.shops?.[0] ? { lat: initial.shops[0].lat, lng: initial.shops[0].lng } : { lat: 43.6532, lng: -79.3832 });
  const [view, setView] = useState({ lat: start.lat, lng: start.lng, z: 10 });
  const drag = useRef<{ x: number; y: number; cx: number; cy: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [moved, setMoved] = useState(false);
  const [tilesDown, setTilesDown] = useState(false);
  const [opened, setOpened] = useState<string | null>(null);

  useEffect(() => { void mapLoad().then(setMapOn); }, []);
  useEffect(() => {
    const el = box.current; if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el); return () => ro.disconnect();
  }, [mapOn]);
  const cx = lon2x(view.lng, view.z), cy = lat2y(view.lat, view.z);
  const left = cx - size.w / 2, top = cy - size.h / 2;
  const bounds = useMemo(() => ({ n: y2lat(top, view.z), s: y2lat(top + size.h, view.z), w: x2lon(left, view.z), e: x2lon(left + size.w, view.z) }), [left, top, size.w, size.h, view.z]);

  const load = useCallback(async (p: Parameters<typeof mapSearch>[0]) => {
    const r = await mapSearch({ category: query.category, q: query.q, ...p });
    if ('error' in r) setMsg(r.error); else { setMsg(null); setRows(r.rows); setListers(r.listers ?? []); setStores(r.shops ?? []); }
  }, [query.category, query.q]);
  // the list follows the map once the person has moved it
  useEffect(() => {
    if (!moved || !mapOn) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { void load({ bounds, sort, ...(me ?? {}), near: me ? undefined : query.near }); }, 350);
  }, [bounds, mapOn, moved, load, sort, me, query.near]);

  const marks = useMemo<Mark[]>(() => (pins === 'listers'
    ? listers.map((x) => ({ key: `l:${x.handle}`, kind: 'lister' as const, lat: x.area.lat, lng: x.area.lng, href: `/shop/${x.handle}`, label: x.name.slice(0, 14), name: x.name, note: plural(x.count, 'item') }))
    : [...stores.map((x) => ({ key: `s:${x.slug}`, kind: 'shop' as const, lat: x.lat, lng: x.lng, href: `/shops/${x.slug}`, label: x.items ? plural(x.items, 'item') : 'Shop', name: x.name, note: `${x.place}: ${x.items ? plural(x.items, 'item') : x.item.title}` })),
      ...rows.map((c) => ({ key: `i:${c.id}`, kind: 'listing' as const, lat: c.area.lat, lng: c.area.lng, href: `/listing/${c.slug}`, label: money(c.price_day_cents), name: c.title, note: `${money(c.price_day_cents)} a ${dayWord(c.category_id)}, ${c.area.name}` }))]), [pins, listers, stores, rows]);
  const groups = useMemo(() => groupPins(marks, view.z), [marks, view.z]);
  const list = opened ? groups.find((g) => g.at.length > 1 && g.at[0]!.key === opened) : undefined;

  const shut = () => { setOpened(null); box.current?.focus({ preventScroll: true }); };
  const pan = (dx: number, dy: number) => { setMoved(true); setView((v) => ({ ...v, lng: x2lon(lon2x(v.lng, v.z) + dx, v.z), lat: y2lat(lat2y(v.lat, v.z) + dy, v.z) })); };
  const zoom = (d: number) => { setMoved(true); setView((v) => ({ ...v, z: Math.min(MAX_ZOOM, Math.max(5, v.z + d)) })); };
  function useMyLocation() {
    if (!navigator.geolocation) { setMsg('This browser does not share a location. Choose a place instead.'); return; }
    navigator.geolocation.getCurrentPosition((p) => {
      const at = { lat: Math.round(p.coords.latitude * 100) / 100, lng: Math.round(p.coords.longitude * 100) / 100 };
      setMe(at); setSort('distance'); setView((v) => ({ ...v, ...at })); void load({ ...at, sort: 'distance' });
    }, () => setMsg('Your location was not shared. Choose a place instead.'), { maximumAge: 600_000, timeout: 8000 });
  }

  const tilesShown: React.ReactNode[] = [];
  if (mapOn) {
    const n = 2 ** view.z;
    for (let tx = Math.floor(left / TILE); tx <= Math.floor((left + size.w) / TILE); tx++)
      for (let ty = Math.max(0, Math.floor(top / TILE)); ty <= Math.min(n - 1, Math.floor((top + size.h) / TILE)); ty++) {
        const wx = ((tx % n) + n) % n;
        tilesShown.push(<img key={`${view.z}/${tx}/${ty}`} alt="" src={tiles.replace('{z}', String(view.z)).replace('{x}', String(wx)).replace('{y}', String(ty))} style={{ left: tx * TILE - left, top: ty * TILE - top }} draggable={false} onError={(e) => { e.currentTarget.style.visibility = 'hidden'; setTilesDown(true); }} onLoad={() => setTilesDown(false)} />);
      }
  }
  return (
    <div className="mapsearch">
      <section aria-labelledby="list-h">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2 id="list-h" style={{ margin: 0 }}>{rows.length >= MOST ? `The ${sort === 'distance' ? 'nearest' : 'newest'} ${MOST} listings` : `${rows.length} ${rows.length === 1 ? 'listing' : 'listings'}`}{mapOn && moved ? ' in this part of the map' : ''}</h2>
          <div className="row">
            <label className="field" style={{ margin: 0 }}><select aria-label="Sort" value={sort} data-testid="map-sort" onChange={(e) => { setSort(e.target.value); void load({ sort: e.target.value, near: query.near, ...(me ?? {}), bounds: moved ? bounds : null }); }}>
              <option value="newest">Newest first</option><option value="distance">Nearest first</option></select></label>
            <button type="button" className="btn btn--ghost btn--sm ghost sm" onClick={useMyLocation}>Use my location</button>
            <div className="views" role="group" aria-label="Pins"><button type="button" aria-pressed={pins === 'items'} onClick={() => setPins('items')}>Items</button><button type="button" aria-pressed={pins === 'listers'} onClick={() => setPins('listers')} data-testid="pins-listers">Listers</button></div>
          </div>
        </div>
        {msg ? <p className="note bad" role="alert">{msg}</p> : null}
        {sort === 'distance' && !me && !query.near ? <p className="small muted">Choose a place above or use your location to sort by distance.</p> : null}
        <ul className="cards list" data-testid="map-results" aria-live="polite">{rows.map((c) => (
          <li className="lcard" key={c.id}><Link href={`/listing/${c.slug}`}>
            <div className="ph">{c.photo ? <img src={`/media/${c.photo.key}`} alt={c.photo.alt || c.title} width={132} height={132} loading="lazy" /> : <Doorway id={null} size={44} />}</div>
            <div className="body"><h3>{c.title}</h3><span className="price">{money(c.price_day_cents)} <small>a {dayWord(c.category_id)}</small></span><span className="muted small">{c.area.name}{c.km !== null ? ` · about ${c.km} km away` : ''}</span></div>
          </Link></li>))}</ul>
        {!rows.length && !msg ? <p className="muted" style={{ marginTop: 12 }}>{shops ? `No member has listed this here yet. ${shops === 1 ? 'A rental shop' : `${shops} rental shops`} below may have it.` : 'Nothing here yet. Move the map, zoom out, or tell us what you need below.'}</p> : null}
        {stores.length ? <><h2 className="small map-shops-h">Rental shops on this map</h2><ul className="map-shops" data-testid="map-shops">{stores.slice(0, 8).map((x) => <li key={x.slug}><Link href={`/shops/${x.slug}`}>{x.name}</Link>
          <span className="muted small">{x.items ? <>{x.item.title}{x.item.day ? `, ${money(x.item.day)} a day on their site` : ''}{x.items > 1 ? ` and ${plural(x.items - 1, 'more item')}` : ''}</> : `${x.item.title}. Ask what they have.`}</span></li>)}</ul></> : null}
        {listers.length ? <><h2 className="small">Listers on this map</h2><ul className="row" data-testid="map-listers">{listers.map((x) => <li key={x.handle}><Link href={`/shop/${x.handle}`}>{x.name}</Link> <span className="muted small">({x.count} {x.count === 1 ? 'item' : 'items'}, {x.area.name})</span></li>)}</ul></> : null}
      </section>
      {mapOn === false ? <div className="map"><p className="map-down">The map is resting for today. The list shows every match.</p></div> : mapOn ? (
        <div className="map" ref={box} role="application" aria-label="Map of listings. Drag to move, use the buttons to zoom." data-testid="map"
          onPointerDown={(e) => { (e.target as HTMLElement).setPointerCapture?.(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, cx, cy }; }}
          onPointerMove={(e) => { const d = drag.current; if (!d) return; setMoved(true); setView((v) => ({ ...v, lng: x2lon(d.cx - (e.clientX - d.x), v.z), lat: y2lat(d.cy - (e.clientY - d.y), v.z) })); }}
          onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}
          onWheel={(e) => zoom(e.deltaY < 0 ? 1 : -1)}
          onKeyDown={(e) => { const k: Record<string, [number, number]> = { ArrowLeft: [-80, 0], ArrowRight: [80, 0], ArrowUp: [0, -80], ArrowDown: [0, 80] }; if (k[e.key]) { e.preventDefault(); pan(...k[e.key]!); } if (e.key === '+') zoom(1); if (e.key === '-') zoom(-1); }} tabIndex={0}>
          <div className="tiles">{tilesShown}</div>
          {groups.map(({ x, y, at }) => {
            const one = at[0]!, shop = at.every((m) => m.kind === 'shop') ? ' pin--shop' : '', style = { left: x - left, top: y - top };
            if (at.length === 1) return <Link key={one.key} className={`pin${shop}`} href={one.href} style={style} title={`${one.name}, ${one.note}`}>{one.label}</Link>;
            const words = counted(at), far = apart(at, view.z);
            return <button key={one.key} type="button" className={`pin${shop}`} style={style} aria-label={`${words} here, ${far ? 'zoom in' : 'show the list'}`} onClick={() => { if (far) { setMoved(true); setOpened(null); setView((v) => ({ ...middle(at), z: Math.min(MAX_ZOOM, v.z + 2) })); } else setOpened(one.key); }}>{words.includes(' and ') ? `${at.length} here` : words}</button>;
          })}
          {list ? <div className="pin-list" role="dialog" aria-label={`${counted(list.at)} here`} data-testid="pin-list" onPointerDown={(e) => e.stopPropagation()} onWheel={(e) => e.stopPropagation()} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') shut(); }}>
            <div className="row"><b>{counted(list.at)} here</b><button type="button" className="btn btn--ghost btn--sm ghost sm" ref={focusOnce} onClick={shut}>Close</button></div>
            <ul>{list.at.map((m) => <li key={m.key}><Link href={m.href}><b>{m.name}</b> <span className="muted small">{m.note}</span></Link></li>)}</ul></div> : null}
          <div className="zoom"><button type="button" aria-label="Zoom in" onClick={() => zoom(1)}>+</button><button type="button" aria-label="Zoom out" onClick={() => zoom(-1)}>-</button></div>
          {tilesDown ? <p className="map-down" role="status">The map pictures are not loading. The pins and the list still work.</p> : null}
          <span className="attr">&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>. Green pins are rental shops. A dark pin shows the area of a listing, never an address.</span>
        </div>
      ) : <div className="map" aria-hidden="true" />}
    </div>
  );
}
