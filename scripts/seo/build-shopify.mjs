#!/usr/bin/env node
// Builds data/seo/shopify-rentable.tsv.gz from the Shopify Product Taxonomy (MIT licence, github.com/Shopify/product-taxonomy,
// dist/en/taxonomy.json). Only leaves of the subtrees in data/seo/shopify-map.tsv, minus parts, consumables and accessories,
// become items. Each row carries the category's own attributes (power source, capacity, setting and so on) as facts, and the
// values listed as options (power source, setting and so on).  No variant pages: the values are the category's, not verified per item.
//   node scripts/seo/build-shopify.mjs --in taxonomy.json [--stats]
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { cleanName } from './clean-name.mjs';
const rest = process.argv.slice(2);
const arg = (k, d) => { const i = rest.indexOf(`--${k}`); return i >= 0 ? rest[i + 1] : d; };
const src = JSON.parse(readFileSync(arg('in') ?? (console.error('--in taxonomy.json'), process.exit(2)), 'utf8'));
const map = readFileSync(new URL('../../data/seo/shopify-map.tsv', import.meta.url), 'utf8').split('\n').filter((l) => l && !l.startsWith('#') && l.includes('\t')).map((l) => l.split('\t')).sort((a, b) => b[0].length - a[0].length);
const attrs = new Map(src.attributes.map((a) => [a.id, a]));
const cats = src.verticals.flatMap((v) => v.categories);

// What is not rented: parts, consumables, accessories, refills, software, anything a person wears out or fits to something else.
const DENY_PATH = /(Accessories|Replacement Parts|Parts|Consumables|Components|Cleaning|Supplies|Refills|Fasteners|Hardware Accessories|Tool Accessories|Safety|Protective Gear|Food|Beverage|Fertilizer|Seeds|Soil|Mulch|Nutrition)/i;
const DENY_NAME = /\b(replacement|parts?|filters?|refills?|cleaners?|cleaning|covers?|cases?|bags?|sleeves?|straps?|cables?|cords?|adapters?|chargers?|batteries|battery|bits?|blades?|strings?|picks?|mounts?|holders?|brackets?|stickers?|decals?|labels?|seeds?|bulbs?|soil|fertilizers?|mulch|food|treats?|lubricants?|fuels?|oils?|paint|tapes?|glues?|wipes?|soaps?|gloves?|goggles?|helmets? liners?|pads?|mats?|liners?|hoses?|nozzles?|fittings?|valves?|gaskets?|screws?|nails?|bolts?|nuts?|washers?|hinges?|knobs?|handles?|caps?|lids?|tips?|stands? accessories|kits? refills|ink|toner|cartridges?|paper|labels?|tags?|other)\b/i;
const IGNORE_ATTR = /^(color|pattern|material|age group|target gender|finish|shape|hardware material|product certifications & standards|manufacturer type|handle color|handle pattern|handle material|blade material|tool\/utensil material|bristle material|wood finish|lumber\/wood type|ph level|nutrient content|product sterility|upf rating|fabric|clothing features|theme|character|size|number of pieces|set includes|compatible .*|suitable for .*|connecting thread|stove jack compatibility)$/i;
// Attributes whose values tell two versions of the same thing apart for someone who wants to rent it.

const BAD_VALUE = /^(other|not applicable|n\/a|none|unspecified|mixed|assorted|custom|multi|multicolor)$/i;

const slugOf = (s) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 90);
// Taxonomy names are plural ("Drills"). Pages say "a drill", so the name is made singular.
export function singular(w) {
  const x = w.trim();
  if (/(ss|us|is|ics|news|series)$/i.test(x) || /\b(scissors|tongs|pliers|shears|binoculars|glasses|goggles|pants|jeans|trousers|shorts|leggings|skis|poles)$/i.test(x)) return x;
  if (/ies$/i.test(x) && x.length > 4) return x.replace(/ies$/i, 'y');
  if (/(ches|shes|xes|zes|sses|oes)$/i.test(x)) return x.replace(/es$/i, '');
  if (/(kni|wi|li)ves$/i.test(x)) return x.replace(/ves$/i, 've'.replace('ve','fe'));
  if (/ves$/i.test(x)) return x.replace(/ves$/i, 'f');
  return x.replace(/s$/i, '');
}
const lowerHead = (s) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

const items = new Map();
const parents = new Set(cats.map((c) => c.parent_id));
let skipped = 0;
for (const c of cats) {
  if (parents.has(c.id)) continue; // a group, not a thing
  const pre = map.find(([p]) => c.full_name === p || c.full_name.startsWith(`${p} > `));
  if (!pre) continue;
  const parts = c.full_name.split(' > ');
  if (parts.slice(1).some((p) => DENY_PATH.test(p)) && !/Party Supplies|Musical Instrument Accessories/.test('')) { skipped++; continue; }
  if (DENY_NAME.test(c.name)) { skipped++; continue; }
  const cut = singular(c.name), name = cleanName(cut);
  let slug = slugOf(cut); // from the uncorrected word: an address never changes when a name is repaired
  if (slug.length < 3) continue;
  if (items.has(slug)) slug = slugOf(`${cut} ${parts[parts.length - 2]}`);
  if (items.has(slug)) continue;
  const options = [];
  for (const a of c.attributes ?? []) {
    const def = attrs.get(a.id);
    if (!def || IGNORE_ATTR.test(def.name)) continue;
    const vals = def.values.map((v) => v.name).filter((v) => v && v.length <= 60 && !BAD_VALUE.test(v));
    if (vals.length < 2 || vals.length > 40) continue;
    options.push(`${def.name}: ${vals.slice(0, 12).join(', ')}`);
    
  }
  items.set(slug, { slug, category: pre[1], name, path: parts.slice(0, -1).join(' > '), id: c.id.split('/').pop(), options });
}
const rows = [...items.values()].map((it) => ({ slug: it.slug, category: it.category, name: it.name, path: it.path, gid: it.id, options: it.options }));
if (rest.includes('--stats')) {
  const by = {}; for (const r of rows) by[r.category] = (by[r.category] ?? 0) + 1;
  console.log(rows.length, 'rows,', items.size, 'base items,', skipped, 'skipped'); console.log(by);
  console.log(rows.filter((r) => !r.base).slice(0, 25).map((r) => `${r.category}\t${r.name}`).join('\n'));
    process.exit(0);
}
const tsv = ['slug\tcategory\tname\tpath\tgid\toptions', ...rows.map((r) => [r.slug, r.category, r.name, r.path, r.gid, r.options.join('|')].join('\t'))].join('\n') + '\n';
writeFileSync(new URL('../../data/seo/shopify-rentable.tsv.gz', import.meta.url), gzipSync(tsv, { level: 9 }));
console.log(`${rows.length} items`);
