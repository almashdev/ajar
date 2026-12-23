// REQ-030 (platform REQ-105): reads the newest Overture Maps release and imports the Toronto area's rental businesses.
// Runs in its own container on the server, never in the web process: reading the files takes about 250 MB. The server's
// timer asks once a week (almash infra: almash-sourcing.timer) and gives the last release it imported, so a release is
// imported once; the server-job workflow (slug ajar, job sourcing-overture) runs it by hand. Safe to run again.
//   DATABASE_URL=... [LAST_RELEASE=2026-12-16.0] node --experimental-strip-types --no-warnings scripts/sourcing/overture.mjs
// Prints counts only: no business name, address, phone or email (the log is public).
import postgres from 'postgres';
import { fetchOvertureRentals, latestRelease, looksWhole } from './places.ts';
const sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {} });
async function run() {
  // the Admin setting is the off switch, for the timer too
  const [on] = await sql`select app.setting_bool('sourcing_on') as v`;
  if (!on?.v) return { off: true };
  const release = await latestRelease();
  if (release === process.env.LAST_RELEASE) return { release, unchanged: true };
  const { places, elements } = await fetchOvertureRentals(release);
  // a shop missing from a release is hidden, so a broken release must not empty the list
  const [was] = await sql`select count(*)::int as n from app.source_business where source = 'overture' and listed and claimed_at is null`;
  const listed = elements.filter((e) => e.listed).length;
  if (!looksWhole(listed, was.n)) throw new Error(`${release}: only ${listed} rental shops among ${places} places (${was.n} are live), nothing imported`);
  const [r] = await sql`select app.source_import(${sql.json({ place_id: 'toronto', source: 'overture', data: { elements } })}) as v`;
  const [t] = await sql`select count(*) filter (where listed)::int as listed, count(*) filter (where not listed)::int as hidden from app.source_business`;
  return { release, places, found: elements.length, ...r.v, live_now: t.listed, hidden_now: t.hidden };
}
try { console.log(JSON.stringify(await run())); } finally { await sql.end(); }
