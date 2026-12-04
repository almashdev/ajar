import { startFor, stepsFor, type Cond, type Flow } from './engine.ts';

// Guide me: the check every business runs over its step files in a unit test (reference platform engine.test.ts):
// unique ids, one short instruction a step, only the people and portals the business has, and every element a step
// names carries its data-guide="..." in the business's code (never a CSS class). Returns the problems (none: []).
const targetsOf = (c: Cond | undefined): string[] => !c ? [] : 'all' in c ? c.all.flatMap(targetsOf) : 'any' in c ? c.any.flatMap(targetsOf) : 'not' in c ? targetsOf(c.not) : 'route' in c ? [] : [Object.values(c)[0] as string];

/** The data-guide names written in source code (literal attributes, and `guide: 'x'` props). */
export function guideNames(code: string): { names: Set<string>; prefixes: string[] } {
  const names = new Set([...code.matchAll(/data-guide=(?:"([a-z0-9-]+)"|\{'([a-z0-9-]+)'\}|\{"([a-z0-9-]+)"\})/g)].map((m) => m[1] ?? m[2] ?? m[3]!));
  for (const m of code.matchAll(/data-guide=\{([^}]*)\}/g)) for (const q of m[1]!.matchAll(/'([a-z0-9-]+)'/g)) names.add(q[1]!);
  for (const m of code.matchAll(/\bguide[=:]\s*['"]([a-z0-9-]+)['"]/g)) names.add(m[1]!);
  const prefixes = [...code.matchAll(/data-guide=\{`([a-z0-9-]*)\$\{/g)].map((m) => m[1]!).filter(Boolean);
  return { names, prefixes };
}

export function checkFlows(flows: Flow[], o: { who: readonly string[]; portals: readonly string[]; code: string; bases?: Record<string, string> }): string[] {
  const out: string[] = [];
  const { names, prefixes } = guideNames(o.code);
  const known = (t: string) => names.has(t) || prefixes.some((p) => t.startsWith(p));
  if (new Set(flows.map((f) => f.id)).size !== flows.length) out.push('two step files share an id');
  for (const f of flows) {
    if (!/^[a-z0-9-]{2,60}$/.test(f.id)) out.push(`${f.id}: the id is lower-case words with dashes`);
    if (!f.title || !f.summary || f.steps.length < 2 || f.steps.length > 60) out.push(`${f.id}: a title, a summary and 2 to 60 steps`);
    for (const w of f.who) if (!o.who.includes(w)) out.push(`${f.id}: who "${w}" is not a role or people of this business`);
    if (new Set(f.steps.map((s) => s.id)).size !== f.steps.length) out.push(`${f.id}: two steps share an id`);
    for (const s of f.steps) {
      if (!/^[a-z0-9-]{1,60}$/.test(s.id)) out.push(`${f.id}/${s.id}: the step id`);
      if (s.text.length < 8 || s.text.length > 220) out.push(`${f.id}/${s.id}: one short instruction (8 to 220 characters)`);
      if (/[\u2013\u2014]/.test(s.text)) out.push(`${f.id}/${s.id}: no long dashes`);
      for (const p of s.only ?? []) if (!o.portals.includes(p)) out.push(`${f.id}/${s.id}: only "${p}" is not a portal of this business`);
      for (const t of [s.target, s.page, ...targetsOf(s.done), ...targetsOf(s.when)].filter(Boolean) as string[]) {
        if (!/^[a-z0-9-]+$/.test(t)) out.push(`${f.id}/${s.id}: ${t} is not a data-guide name (never a CSS class)`);
        else if (!known(t)) out.push(`${f.id}/${s.id}: no element has data-guide="${t}" (it would never be found)`);
      }
    }
    for (const p of o.portals) {
      if (!stepsFor(f, p).length) continue;
      if (!startFor(f, p, o.bases?.[p] ?? '/staff').startsWith('/')) out.push(`${f.id}: no start page for ${p}`);
    }
  }
  return out;
}
