// REQ-030, REQ-031 (platform REQ-105): rental businesses of Canada from the newest Overture Maps release, a province or
// territory at a time. Runs in its own container on the server, never in the web process (about 700 MB while it reads).
//   DATABASE_URL=... [AREAS=ON,QC | AREAS=all] [FORCE=1] node --experimental-strip-types --no-warnings scripts/sourcing/overture.mjs
// Without AREAS it takes the areas of the Admin setting sourcing_areas. An area whose newest release is in already is
// skipped (FORCE=1 reads it again). Safe to run again: the same place updates its own entry, a claimed shop never changes.
// Prints counts only: no business name, address, phone or email (the log is public).
import postgres from 'postgres';
import { latestRelease } from '@almash/kit/src/supply/overture.ts';
import { readMark } from '@almash/kit/src/supply/kinds.ts';
import { areasOf, fetchRentals, looksWhole, townsOf } from './places.ts';
const sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {}, connection: { statement_timeout: 300_000 } });
const call = async (fn, p) => (await sql`select ${sql('app.' + fn)}(${sql.json(p)}::jsonb) as v`)[0].v;
async function run() {
  // the Admin setting is the off switch, for the timer too
  const plan = await call('source_areas', {});
  if (!plan.on) return { off: true };
  // what is remembered is the release and the rules it was read with: better rules read it once more
  const release = await latestRelease(), mark = readMark(release);
  const wanted = areasOf(process.env.AREAS || plan.areas);
  const due = wanted.filter((a) => process.env.FORCE === '1' || plan.done[a]?.release !== mark);
  if (!due.length) return { release, unchanged: true };
  const { places, byArea } = await fetchRentals(release, due);
  // like with like: a shop listed because its own website proves it is a doubtful one in the map, so it is not in the map's count
  const live = Object.fromEntries((await sql`select pl.region, count(*)::int as n from app.source_business b join app.place pl on pl.id = b.place_id
    where b.listed and b.claimed_at is null and b.source = 'overture' and b.proven_at is null group by pl.region`).map((r) => [r.region, r.n]));
  const out = {}; let failed = 0;
  for (const a of due) {
    const els = byArea[a], listed = els.filter((e) => e.listed).length, was = live[a] ?? 0;
    // a shop missing from a release is hidden, so a broken release must not empty the list
    if (!els.length && !was) { out[a] = { found: 0 }; continue; }
    if (!looksWhole(listed, was)) { out[a] = { refused: listed, live: was }; failed++; continue; }
    await call('source_towns', { region: a, towns: townsOf(els) });
    const sum = {};
    for (let i = 0; i < els.length; i += 200) {
      const r = await call('source_import', { place_id: 'toronto', region: a, source: 'overture', data: { elements: els.slice(i, i + 200) } });
      for (const [k, v] of Object.entries(r)) sum[k] = (sum[k] ?? 0) + v;
    }
    const end = await call('source_area_done', { region: a, release: mark, refs: els.map((e) => `overture/${e.id}`) });
    out[a] = { found: els.length, listed, new: sum.new, twins: sum.twins, gone: end.gone, live: end.live };
  }
  const [t] = await sql`select count(*) filter (where listed)::int as listed, count(*) filter (where not listed)::int as hidden from app.source_business`;
  return { release, places, areas: out, refused: failed, live_now: t.listed, hidden_now: t.hidden };
}
try { const r = await run(); console.log(JSON.stringify(r)); if (r.refused) process.exitCode = 1; } finally { await sql.end(); }
