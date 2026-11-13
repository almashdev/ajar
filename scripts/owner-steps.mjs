#!/usr/bin/env node
// Every feature still waiting on a step only the owner can take, with the exact step (ported from the source
// platform's deploy annotation): one annotation on every deploy and the same list in the run summary, so a
// switch-on step is never hidden. The list is the database's (Admin, Setup shows the same one). Never fails a deploy.
//   DATABASE_URL=... node scripts/owner-steps.mjs
//   OWNER_STEPS_JSON='[...]' node scripts/owner-steps.mjs --offline      (the unit test: no database)
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** The annotation and summary for a list of open steps: [{key, feature, step}]. */
export function annotate(rows) {
  if (!rows.length) return { level: 'notice', line: '::notice title=owner steps::nothing is waiting on an owner step', summary: '' };
  const msg = rows.map((r) => `- ${r.feature}: ${r.step}`).join('\n');
  return { level: 'warning', line: `::warning title=owner steps (${rows.length} waiting)::${msg.replace(/\n/g, '%0A')}`, summary: `## Waiting on an owner step (${rows.length})\n\n${msg}\n` };
}
async function read() {
  if (process.argv.includes('--offline')) return JSON.parse(process.env.OWNER_STEPS_JSON ?? '[]');
  if (!process.env.DATABASE_URL) return null;
  const { default: postgres } = await import('postgres');
  const sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {}, connect_timeout: 8 });
  try { return (await sql`select app.api('owner_steps', '{}'::jsonb) as r`)[0].r; } finally { await sql.end(); }
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  let rows = null;
  try { rows = await read(); } catch { rows = null; }
  if (rows === null) console.log('::warning title=owner steps::the list could not be read; Admin, Setup shows the checklist');
  else { const a = annotate(rows); console.log(a.line); if (a.summary && process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, a.summary); }
  process.exit(0);
}
