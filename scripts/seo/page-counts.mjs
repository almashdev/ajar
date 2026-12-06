#!/usr/bin/env node
// Prints how many pages the Ajar grammar can answer, by family, in the kit's shared report shape (kit 0.8.2 pageCounts).
//   DATABASE_URL=... node --experimental-strip-types --no-warnings scripts/seo/page-counts.mjs
import { pageCounts, describeCounts, shortCount } from '@almash/kit/src/seo/counts.ts';
const { default: postgres } = await import('postgres');
const sql = postgres(process.env.DATABASE_URL ?? (console.error('DATABASE_URL is not set'), process.exit(2)), { max: 1, onnotice: () => {} });
const [{ a, c }] = await sql`select app.seo_addressable() a, app.api_seo_sitemap('{"kind": "count"}'::jsonb) c`;
const urls = ['items', 'places', 'pairs', 'grid', 'vsplace'].reduce((n, k) => n + Number(c[k] ?? 0), 0);
console.log(describeCounts(pageCounts('ajar', { addressable: a.total, sitemapUrls: urls })));
console.log(`places ${a.places}, items ${a.items}, comparison pairs ${a.vs_pairs}`);
for (const [k, v] of Object.entries(a.families)) console.log(`  ${k.padEnd(14)} ${shortCount(Number(v))}`);
await sql.end();
