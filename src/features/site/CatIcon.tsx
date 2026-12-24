// One drawn icon per category, in one style: a 48 px grid, a round 2.4 px ink line, and one amber part. Inline SVG, so
// there is no request and no layout shift. A category added later in Admin gets the jar until it has its own drawing.
const A = 'var(--ci-fill, var(--amber))'; // the amber part
const DRAW: Record<string, React.ReactNode> = {
  tools: <><path d="M7 13h21a4 4 0 0 1 4 4v3a4 4 0 0 1-4 4H7z" fill={A} /><path d="M32 18.5h9M12 24l3 15h10l-2.5-15M24 30h4" /></>,
  'cameras-electronics': <><path d="M16 14l3-5h10l3 5h6a4 4 0 0 1 4 4v17a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4V18a4 4 0 0 1 4-4z" /><circle cx="24" cy="26" r="7.5" fill={A} /><path d="M36 20h1" /></>,
  'party-events': <><path d="M5 10c8 7 30 7 38 0" /><path d="M11 13.5l2 9 5-7zM21 15.2l3 9 3-9zM30 15l6 7 1-8.5z" fill={A} /><path d="M8 32h32M13 32l-3 9M35 32l3 9" /></>,
  'outdoor-camping': <><path d="M24 9L5 39h38z" /><path d="M24 22l-9 17h18z" fill={A} /><path d="M24 9l3-4M24 9l-3-4" /></>,
  sports: <><circle cx="12" cy="31" r="7.5" /><circle cx="36" cy="31" r="7.5" /><path d="M12 31l7-15h11l6 15M19 16l6 15h-13M25 31l6-13" /><path d="M15 13h8M29 16l-1-4h5" /><circle cx="25" cy="31" r="2.6" fill={A} /></>,
  'music-gear': <><path d="M20 23c-3-2-7-1-8 2-1 2-5 3-5 8a8 8 0 0 0 8 8c5 0 6-4 8-5 3-1 4-5 2-8z" fill={A} /><path d="M17 31L36 12M34 6l8 8M33 10l5 5" /></>,
  'home-garden': <><path d="M8 29h22l4 7H8z" fill={A} /><path d="M30 29L42 8M37 8h6" /><circle cx="13" cy="38" r="3.4" /><circle cx="29" cy="38" r="3.4" /><path d="M14 29v-6h9v6" /></>,
  'baby-kids': <><path d="M8 20a14 14 0 0 1 14-13v13z" fill={A} /><path d="M8 20h28c0 8-6 12-13 12S8 28 8 20zM36 20l4-8h3M17 32l-3 5M29 31l4 6" /><circle cx="13" cy="39" r="3" /><circle cx="34" cy="39" r="3" /></>,
  'equipment-hire': <><rect x="7" y="16" width="34" height="20" rx="3" /><path d="M13 16v-5h22v5M12 36v5M36 36v5" /><path d="M25 19l-6 8h5l-1 6 7-9h-5z" fill={A} /></>,
  'books-media': <><path d="M24 13c-4-4-11-4-17-3v26c6-1 13-1 17 3 4-4 11-4 17-3V10c-6-1-13-1-17 3z" /><path d="M24 13v26" /><path d="M31 9.6v12l3-2.4 3 2.4V9.8" fill={A} /></>,
  'vehicles-trailers': <><path d="M4 12h26v20H4z" fill={A} /><path d="M30 18h7l7 8v6H30M36 18v8h8" /><circle cx="13" cy="34" r="4.4" fill="var(--card)" /><circle cx="35" cy="34" r="4.4" fill="var(--card)" /></>,
  'games-toys': <><rect x="7" y="7" width="22" height="22" rx="4" /><path d="M13 13h.1M23 13h.1M18 18h.1M13 23h.1M23 23h.1" strokeWidth="3.6" /><path d="M29 41h14v-3l-4-4c2-1 3-3 3-5a6 6 0 0 0-12 0c0 2 1 4 3 5l-4 4z" fill={A} /></>,
  'stays': <><path d="M8 22 24 8l16 14v18H8z" fill={A} /><path d="M4 25 24 7l20 18M20 40V28h8v12" /></>,
  'chauffeur': <><path d="M5 26h38v9H5z" fill={A} /><path d="M9 26l5-11h20l5 11M24 15v11" /><circle cx="14" cy="35" r="4.4" fill="var(--card)" /><circle cx="34" cy="35" r="4.4" fill="var(--card)" /></>,
  'boats-watercraft': <><path d="M5 28h38c-2 6-6 9-10 9H15c-4 0-8-3-10-9z" fill={A} /><path d="M22 28V7M22 9c8 2 13 8 14 14H22M5 42c4-3 7 0 10 0s6-3 9 0 6 0 9 0 6-3 10 0" /></>,
  'kitchen-appliances': <><path d="M10 7h26a4 4 0 0 1 0 12h-3l-2 5h-6l-2-5H16v18" /><path d="M17 27h22c0 6-4 10-8 10h-6c-4 0-8-4-8-10z" fill={A} /><path d="M9 41h30M10 7v34" /></>,
  'furniture-decor': <><path d="M11 23v-9a5 5 0 0 1 5-5h16a5 5 0 0 1 5 5v9" /><path d="M5 25a4 4 0 0 1 8 0v4h22v-4a4 4 0 0 1 8 0v11H5z" fill={A} /><path d="M10 36v4M38 36v4M24 9v14" /></>,
  'adventure-sports': <><path d="M4 39l14-25 8 14 5-8 13 19z" /><path d="M18 14l-6 11 4 3 3-3 3 3 2-3z" fill={A} /><circle cx="36" cy="11" r="3.4" /></>,
  'fashion-costumes': <><path d="M24 15v-2a4 4 0 1 1 4-4" /><path d="M24 15L6 28h36z" /><path d="M14 28h20v12H14z" fill={A} /></>,
  'fitness-wellness': <><path d="M17 24h14" strokeWidth="3.6" /><rect x="10" y="13" width="7" height="22" rx="2.5" fill={A} /><rect x="31" y="13" width="7" height="22" rx="2.5" fill={A} /><path d="M5 19v10M43 19v10" /></>
};
const JAR = <><path d="M15 9h18M17 11v4c-4 2-6 6-6 11v8c0 4 3 7 7 7h12c4 0 7-3 7-7v-8c0-5-2-9-6-11v-4" /><path d="M11 27h26v7c0 4-3 7-7 7H18c-4 0-7-3-7-7z" fill={A} /></>;
export const CAT_ICONS = Object.keys(DRAW);
export function CatIcon({ id, size = 48 }: { id?: string | null; size?: number }) {
  return <svg className="ci" viewBox="0 0 48 48" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{(id && DRAW[id]) || JAR}</svg>;
}
/** The icon standing in an open doorway: the frame, the warm light, and a leaf that swings a little further on hover. */
export function Doorway({ id, size = 40 }: { id?: string | null; size?: number }) {
  return <span className="dw" aria-hidden="true"><CatIcon id={id} size={size} /><span className="dw-leaf" /></span>;
}
