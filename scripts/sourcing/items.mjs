// REQ-031: what the rental shops rent, read from their own websites. Runs in its own container on the server, never in the
// web process. Many shops at once, one request at a time for each; robots.txt first; a page budget a site; the run is bounded
// and picks up where the last one stopped (a site read in the last sourcing_items_days days is skipped). Safe to run again.
//   DATABASE_URL=... [AREAS=ON] [MAX_MINUTES=50] [HOSTS=24] [PAGES=30] [DAYS=30] node --experimental-strip-types --no-warnings scripts/sourcing/items.mjs
// Prints counts only: no business name, address, website, phone or email (the log is public). No email is ever sent.
import postgres from 'postgres';
import { areasOf } from './places.ts';
import { ITEMS_READER, readStock } from './items.ts';
const num = (k, d, lo, hi) => Math.min(hi, Math.max(lo, Number(process.env[k]) || d));
const minutes = num('MAX_MINUTES', 50, 1, 230), hosts = num('HOSTS', 24, 1, 64), pages = num('PAGES', 30, 3, 80), days = Number(process.env.DAYS) || undefined;
const sql = postgres(process.env.DATABASE_URL, { max: 2, onnotice: () => {}, connection: { statement_timeout: 60_000 } });
const call = async (fn, p) => (await sql`select ${sql('app.' + fn)}(${sql.json(p)}::jsonb) as v`)[0].v;
const until = Date.now() + minutes * 60_000, region = process.env.AREAS ? areasOf(process.env.AREAS).join(',') : undefined;
const sum = { sites: 0, items: 0, priced: 0, shops: 0, proven: 0, emails: 0, emails_sure: 0, reread: 0, no_mail: 0, pages: 0, whole: 0, with_photos: 0, photo_items: 0, photos: 0, failed: 0 }, states = {}, tags = {}, photosWhy = {};
// a broken page must never end the run
process.on('unhandledRejection', () => { sum.failed++; });
// after the sites that are due: listed shops with no address of their own that is sure, which a better reader may now find, once for each reader
const again = () => sql`select b.site_key as site, min(b.website) filter (where b.website ~* '^https?://') as website, min(b.name) as name, jsonb_agg(b.id order by b.listed desc, b.imported_at, b.id) as ids,
    coalesce((select jsonb_agg(distinct i.tag) from app.source_item i where i.business_id = any (array_agg(b.id)) and i.ref is null), '[]'::jsonb) as kinds, not exists (select 1 from app.source_business o where o.site_key = b.site_key and o.photos_off) as photos
  from app.source_business b join app.place pl on pl.id = b.place_id
  where b.site_key is not null and b.claimed_at is null and b.opted_out_at is null
  group by b.site_key having min(b.website) filter (where b.website ~* '^https?://') is not null and bool_or(b.listed) and bool_or(b.site_state = 'ok') and bool_and(pl.region <> 'QC') and (${region ?? null}::text is null or bool_or(pl.region = any (string_to_array(${region ?? null}::text, ',')))) and not exists (select 1 from app.source_claim_mail m where m.business_id = any (array_agg(b.id)) and m.page_sure is not null) and bool_and(b.site_reader < ${ITEMS_READER}) order by bool_and(pl.region <> 'ON'), min(b.site_read_at), b.site_key limit 400`;
let left = 0, said = Date.now();
async function one(s) {
  let r; try { r = await readStock(s.website, { name: s.name, kinds: s.kinds }, { maxPages: pages, maxMs: Math.min(240_000, Math.max(20_000, until - Date.now())), ...(s.photos === false ? {} : { site: 'https://ajar.rent' }) }); } catch { r = { state: 'down', items: [], pages: 0, whole: false, seen: [] }; }
  try {
    const v = await call('source_site_save', { ids: s.ids, state: r.state, email: r.email ?? null, email_url: r.emailUrl ?? null, email_sure: r.emailSure === true, no_solicit: !!r.noSolicit, rents: !!r.rents, items: r.items, whole: r.whole, seen: r.seen, reader: ITEMS_READER });
    sum.items += v.items; sum.shops += v.shops; sum.proven += v.proven;
  } catch { sum.failed++; }
  sum.sites++; sum.pages += r.pages; if (r.whole) sum.whole++; states[r.state] = (states[r.state] ?? 0) + 1;
  for (const i of r.items) { tags[i.tag] = (tags[i.tag] ?? 0) + 1; if (i.day || i.weekend || i.week || i.flat) sum.priced++; }
  const shot = r.items.filter((i) => i.photos.length); if (shot.length) sum.with_photos++; sum.photo_items += shot.length; for (const i of shot) sum.photos += i.photos.length; if (r.photosWhy) photosWhy[r.photosWhy] = (photosWhy[r.photosWhy] ?? 0) + 1;
  if (r.email) sum.emails++; if (r.emailSure) sum.emails_sure++; if (r.noSolicit) sum.no_mail++;
  if (Date.now() - said > 60_000) { said = Date.now(); console.error(JSON.stringify({ progress: sum.sites, items: sum.items, mb: Math.round(process.memoryUsage().rss / 1e6) })); }
}
try {
  // the weekly run uses a copy of these files (platform infra/jobs/ajar): an old copy must never undo what a newer reader found
  const [{ newest }] = await sql`select coalesce(max(site_reader), 0)::int as newest from app.source_business`;
  if (newest > ITEMS_READER) throw new Error(`reader ${ITEMS_READER} is older than reader ${newest}, which read these websites last: copy scripts/sourcing to infra/jobs/ajar`);
  let on = true; const seen = new Set();
  while (on && Date.now() < until) {
    const due = await call('source_sites_due', { reader: ITEMS_READER, limit: 400, ...(days ? { days } : {}), ...(region ? { region } : {}) });
    on = due.on; left = due.left;
    let list = due.sites.filter((x) => !seen.has(x.site));
    if (on && !list.length) { list = (await again()).filter((x) => !seen.has(x.site)); sum.reread += list.length; }
    if (!on || !list.length) break;
    let next = 0;
    await Promise.all(Array.from({ length: hosts }, async () => { while (next < list.length && Date.now() < until) { const s = list[next++]; seen.add(s.site); await one(s); } }));
  }
  if (on) left = (await call('source_sites_due', { reader: ITEMS_READER, limit: 1, ...(days ? { days } : {}), ...(region ? { region } : {}) })).left;
  const [t] = await sql`select count(*)::int as items, count(distinct business_id)::int as shops from app.source_item where ref is not null and gone_at is null`;
  console.log(JSON.stringify(on ? { ...sum, states, photos_why: photosWhy, kinds: tags, still_to_read: left, items_live: t.items, shops_with_items: t.shops, mb: Math.round(process.memoryUsage().rss / 1e6) } : { off: true }));
} finally { await sql.end({ timeout: 5 }); }
process.exit(0);
