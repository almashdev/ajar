#!/usr/bin/env node
// Loads Statistics Canada's Open Database of Addresses into app.ca_address (ported from the source platform's
// loader), one province at a time in the order given (Ontario first). For each province: the size check (a province
// that would take the database past the address_db_cap_mb setting is skipped and named), the newest existing row
// noted, the new rows COPY'd in chunks with a short pause between, then the province's older rows deleted in id
// ranges. A re-run replaces a province; nothing is kept twice. Runs with the database owner's connection (COPY).
//
//   DATABASE_URL=... node --experimental-strip-types scripts/addresses/load.mjs --in <dir with ODA_XX_v1.csv> --provinces ON[,QC,...] [--chunk 50000]
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import postgres from 'postgres';
import { COPY_COLUMNS, copyLine, csvLine, headerIndex, odaRow } from '../../src/features/addresses/oda.ts';

const arg = (k, d = null) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const IN = arg('--in', '.');
const provinces = String(arg('--provinces', 'ON')).split(',').map((x) => x.trim().toUpperCase()).filter((x) => /^[A-Z]{2}$/.test(x));
const CHUNK = Number(arg('--chunk', '50000'));
const bytesPerRow = Number(arg('--bytes-per-row', '150'));
const pauseMs = Number(arg('--pause-ms', '300'));
const url = process.env.DATABASE_URL;
if (!url) { console.error('DATABASE_URL is required'); process.exit(2); }

const sql = postgres(url, { max: 1, onnotice: () => {}, connection: { statement_timeout: 0, application_name: 'ajar addresses import' } });
const api = async (name, p = {}) => (await sql`select app.api(${name}, ${sql.json(p)}) as r`)[0].r;
const pause = () => new Promise((r) => setTimeout(r, pauseMs));

/** The CSV of a province: ODA_ON_v1.csv (any case), else the first CSV whose name holds the code. */
function fileOf(p) {
  const names = fs.readdirSync(IN);
  const n = names.find((x) => x.toLowerCase() === `oda_${p.toLowerCase()}_v1.csv`) ?? names.find((x) => x.toLowerCase().endsWith('.csv') && x.toUpperCase().includes(`_${p}_`));
  return n ? path.join(IN, n) : null;
}
async function lines(file) { const n = await new Promise((res) => { let c = 0; fs.createReadStream(file).on('data', (b) => { for (const x of b) if (x === 10) c++; }).on('end', () => res(c)); }); return Math.max(0, n - 1); }
async function copyChunk(buf) {
  if (!buf.length) return;
  await pause();
  const w = await sql.unsafe(`copy app.ca_address (${COPY_COLUMNS}) from stdin with (format csv)`).writable();
  await new Promise((res, rej) => { w.on('finish', res).on('error', rej); w.end(buf.join('')); });
}

let id = null;
const counts = {}; const skipped = {};
try {
  const b = await api('address_import_begin', { provinces, run_url: arg('--run-url') });
  id = b.id;
  let dbBytes = Number(b.db_bytes);
  for (const p of provinces) {
    const file = fileOf(p);
    if (!file) { skipped[p] = 'no file for this province'; console.log(`${p}: ${skipped[p]}`); continue; }
    const rows = await lines(file);
    if (dbBytes + rows * bytesPerRow > Number(b.cap_bytes)) {
      skipped[p] = `skipped: ${rows} addresses would take the database to about ${Math.round((dbBytes + rows * bytesPerRow) / 1048576)} MB, past the cap of ${Math.round(Number(b.cap_bytes) / 1048576)} MB`;
      console.log(`${p}: ${skipped[p]}`);
      continue;
    }
    const mark = Number((await api('address_import_mark', { province: p })).mark);
    let header = null; let buf = []; let kept = 0; let dropped = 0;
    for await (const line of readline.createInterface({ input: fs.createReadStream(file, 'utf8'), crlfDelay: Infinity })) {
      if (!line) continue;
      const f = csvLine(line);
      if (!header) { header = headerIndex(f); continue; }
      const r = odaRow(f, header, p);
      if (!r) { dropped++; continue; }
      buf.push(copyLine(r)); kept++;
      if (buf.length >= CHUNK) { await copyChunk(buf); buf = []; }
    }
    await copyChunk(buf);
    let pruned = 0;
    for (let from = 1; mark > 0 && from <= mark; from += CHUNK * 4) { await pause(); pruned += Number((await api('address_import_prune', { province: p, from, to: Math.min(mark, from + CHUNK * 4 - 1) })).n); }
    counts[p] = { kept, dropped, replaced: pruned };
    dbBytes += kept * bytesPerRow;
    console.log(`${p}: ${kept} addresses (${dropped} without a street left out, ${pruned} older rows replaced)`);
  }
  await api('address_import_finish', { id, status: 'done', counts, skipped });
  if (Object.keys(counts).length) await sql`update app.owner_step set done_at = coalesce(done_at, now()) where code = 'addresses'`;
  console.log(`loaded ${Object.keys(counts).length} provinces, skipped ${Object.keys(skipped).length}`);
} catch (e) {
  if (id !== null) await api('address_import_finish', { id, status: 'failed', counts, skipped: { ...skipped, error: String(e?.message ?? e).slice(0, 300) } }).catch(() => {});
  throw e;
} finally {
  await sql.end();
}
