// REQ-094: parity.json is built from parity/<part>.json (public, account, investor, staff, admin) so slices never edit the same file.
// Run: node scripts/merge-parity.mjs   (CI runs it with --check and fails when parity.json is stale or a route is mapped twice)
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
const merged = {}; const dup = [];
for (const f of readdirSync('parity').filter((n) => n.endsWith('.json')).sort()) {
  for (const [k, v] of Object.entries(JSON.parse(readFileSync(`parity/${f}`, 'utf8')))) { if (k in merged) dup.push(`${k} in ${f}`); merged[k] = v; }
}
const out = JSON.stringify(Object.fromEntries(Object.entries(merged).sort(([a], [b]) => a.localeCompare(b))), null, 2) + '\n';
if (dup.length) { console.error('mapped twice: ' + dup.join(', ')); process.exit(1); }
if (process.argv.includes('--check')) { if (readFileSync('parity.json', 'utf8') !== out) { console.error('parity.json is stale: run node scripts/merge-parity.mjs'); process.exit(1); } console.log('parity.json is current'); }
else writeFileSync('parity.json', out);
