// What AI answer engines read about the business: /llms.txt (the short map) and /llms-full.txt (the facts in full).
// Pure: the facts come from the business's database (settings, real records), never from copy typed here, so the
// answers change when the settings do.
export interface FactLink { name: string; path: string; note?: string }
export interface EntityFacts {
  name: string; url: string; summary: string; tagline?: string | null;
  phone?: string | null; email?: string | null; address?: string | null; hours?: string | null; serviceArea?: string | null;
  updated?: string | null;
  sections: Array<{ title: string; links: FactLink[] }>;
  facts?: Array<[label: string, value: string]>;
  faq?: Array<{ question: string; answer: string }>;
}
const abs = (f: EntityFacts, p: string) => (/^https?:/.test(p) ? p : f.url.replace(/\/$/, '') + (p === '/' ? '/' : p));
const plain = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

export function llmsTxt(f: EntityFacts): string {
  const out = [`# ${f.name}`, '', `> ${plain(f.summary)}`, ''];
  for (const s of f.sections) {
    if (!s.links.length) continue;
    out.push(`## ${s.title}`, ...s.links.map((l) => `- [${l.name}](${abs(f, l.path)})${l.note ? `: ${plain(l.note)}` : ''}`), '');
  }
  out.push('## Full facts', `- [Facts in full](${abs(f, '/llms-full.txt')})`, '');
  return out.join('\n');
}

export function llmsFull(f: EntityFacts): string {
  const rows: Array<[string, string | null | undefined]> = [['Name', f.name], ['Website', f.url], ['Address', f.address], ['Service area', f.serviceArea], ['Hours', f.hours], ['Phone', f.phone], ['Email', f.email], ['Last updated', f.updated], ...(f.facts ?? [])];
  const out = [`# ${f.name}: facts`, '', plain(f.summary), '', '## Key facts', ...rows.filter(([, v]) => v).map(([k, v]) => `- ${k}: ${plain(String(v))}`), ''];
  for (const s of f.sections) if (s.links.length) out.push(`## ${s.title}`, ...s.links.map((l) => `- [${l.name}](${abs(f, l.path)})${l.note ? `: ${plain(l.note)}` : ''}`), '');
  if (f.faq?.length) out.push('## Frequently asked questions', ...f.faq.flatMap((q) => ['', `### ${plain(q.question)}`, plain(q.answer)]), '');
  return out.join('\n');
}
