#!/usr/bin/env node
// Prints how many pages Ajar offers, by family, in the kit's shared report shape (kit 0.8.2 pageCounts).
//   DATABASE_URL=... node --experimental-strip-types --no-warnings scripts/seo/page-counts.mjs
import { pageCounts, describeCounts, shortCount } from '@almash/kit/src/seo/counts.ts';
const { default: postgres } = await import('postgres');
const sql = postgres(process.env.DATABASE_URL ?? (console.error('DATABASE_URL is not set'), process.exit(2)), { max: 1, onnotice: () => {} });
const { gridParts } = await import('../../src/features/seo/every-page.ts');
const [{ l }] = await sql`select app.api_seo_lists('{}') l`;
const parts = gridParts(l), total = parts.reduce((n, p) => n + p.count, 0);
console.log(describeCounts(pageCounts('ajar', { addressable: total, sitemapUrls: total })));
console.log(`places ${l.places.length}, items ${l.items.length}`);
for (const p of parts) console.log(`  ${p.name.padEnd(14)} ${shortCount(p.count)}`);
await sql.end();
