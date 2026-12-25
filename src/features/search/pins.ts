// Where the pins of the search map stand. Pure: MapSearch.tsx draws them and pins.test.ts checks them.
export const TILE = 256;
export const MAX_ZOOM = 16;
/** The room one pin takes with its longest words, in pixels. Two pins never stand closer than this. */
export const PIN = { w: 116, h: 36 };
export const lon2x = (lng: number, z: number) => ((lng + 180) / 360) * TILE * 2 ** z;
export const lat2y = (lat: number, z: number) => { const r = (lat * Math.PI) / 180; return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * TILE * 2 ** z; };
export interface Spot { lat: number; lng: number }
export interface Pin<T> { x: number; y: number; at: T[] }

/** Pins that would lie on each other at this zoom share one, so each can be read and tapped. A pin stands where its first thing is. */
export function groupPins<T extends Spot>(list: T[], z: number): Pin<T>[] {
  const out: Pin<T>[] = [];
  for (const s of list) {
    const x = lon2x(s.lng, z), y = lat2y(s.lat, z), g = out.find((o) => Math.abs(o.x - x) < PIN.w && Math.abs(o.y - y) < PIN.h);
    if (g) g.at.push(s); else out.push({ x, y, at: [s] });
  }
  return out;
}
/** Would zooming in part them? Listings of one town stand at the same point, so for those a list is shown. */
export const apart = (at: Spot[], z: number): boolean => z < MAX_ZOOM && groupPins(at, MAX_ZOOM).length > 1;
/** The middle of a group, where zooming in goes. */
export const middle = (at: Spot[]): Spot => { const of = (n: number[]) => (Math.min(...n) + Math.max(...n)) / 2; return { lat: of(at.map((s) => s.lat)), lng: of(at.map((s) => s.lng)) }; };
