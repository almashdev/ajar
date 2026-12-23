// REQ-030 (platform REQ-105): reads the newest Overture Maps release and imports the Toronto area's rental businesses.
// Runs in its own container on the server (almash server-job workflow, slug ajar, job sourcing-overture), never in the web
// process: reading the files takes about 250 MB. Safe to run again; run it after a new monthly release.
//   DATABASE_URL=... node --experimental-strip-types --no-warnings scripts/sourcing/overture.mjs
// Prints counts only: no business name, address, phone or email (the log is public).
import postgres from 'postgres';
import { fetchOvertureRentals, latestRelease } from './places.ts';
const release = await latestRelease();
const { places, elements } = await fetchOvertureRentals(release);
if (elements.length < 100) throw new Error(`${release}: only ${elements.length} rental businesses among ${places} places, nothing imported`);
const sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {} });
try {
  const [on] = await sql`select app.setting_bool('sourcing_on') as v`;
  if (!on?.v) throw new Error('the import is off (Admin setting sourcing_on)');
  const [r] = await sql`select app.source_import(${sql.json({ place_id: 'toronto', source: 'overture', data: { elements } })}) as v`;
  const [t] = await sql`select count(*) filter (where listed)::int as listed, count(*) filter (where not listed)::int as hidden from app.source_business`;
  console.log(JSON.stringify({ release, places, found: elements.length, ...r.v, live_now: t.listed, hidden_now: t.hidden }));
} finally { await sql.end(); }
