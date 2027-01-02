// Photos on the list rows of the phone app (platform REQ-159). A row that opens a listing or a rental gets the first photo
// of that listing, small and public. One read for the whole screen (app.api_listing_pics), which answers for published
// listings only: the app loads pictures without a sign-in, so no private or signed link may ever go here.
import type { Block, Item, ViewDoc } from '@almash/kit/native-app/view';

export type Ask = { listings: string[]; slugs: string[]; rentals: string[] };
export type Pics = (ask: Ask) => Promise<Record<string, string>>;

const ID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const ROWS: Array<[keyof Ask, RegExp]> = [
  ['slugs', /^\/listing\/([a-z0-9-]{1,120})(?:\?|$)/],
  ['slugs', /^\/staff\/book\?(?:[^#]*&)?slug=([a-z0-9-]{1,120})(?:&|$)/],
  ['listings', new RegExp(`^/account/listings/(${ID})(?:\\?|$)`)],
  ['listings', new RegExp(`^/staff/listings\\?(?:[^#]*&)?id=(${ID})(?:&|$)`)],
  ['rentals', new RegExp(`^/(?:account|staff)/requests/(${ID})(?:[/?]|$)`)]
];
const refOf = (to = ''): [keyof Ask, string] | null => {
  for (const [kind, re] of ROWS) { const m = re.exec(to); if (m) return [kind, m[1]!]; }
  return null;
};
/** The small public copy of a listing photo (src/app/media). */
export const rowPhoto = (site: string, key: string) => `${site}/media/${key}?w=256`;

const itemsOf = (blocks: Block[]): Item[] => blocks.flatMap((b) => (b.t === 'list' ? b.items : 'blocks' in b ? itemsOf(b.blocks) : []));

/** The same screen with `image` on every list row about a listing that has a public photo. A failed read keeps the screen. */
export async function pictureRows(doc: ViewDoc, site: string, pics: Pics): Promise<ViewDoc> {
  const ask: Ask = { listings: [], slugs: [], rentals: [] };
  const rows = itemsOf(doc.blocks).flatMap((item) => { const ref = item.image ? null : refOf(item.to); if (ref) ask[ref[0]].push(ref[1]); return ref ? [{ item, ref: ref[1] }] : []; });
  if (!rows.length) return doc;
  const keys = await pics(ask).catch((): Record<string, string> => ({}));
  const found = new Map(rows.filter((r) => keys[r.ref]).map((r) => [r.item, rowPhoto(site, keys[r.ref]!)]));
  const draw = (blocks: Block[]): Block[] => blocks.map((b) => (b.t === 'list' ? { ...b, items: b.items.map((i) => (found.has(i) ? { ...i, image: found.get(i) } : i)) } : 'blocks' in b ? { ...b, blocks: draw(b.blocks) } : b));
  return found.size ? { ...doc, blocks: draw(doc.blocks) } : doc;
}
