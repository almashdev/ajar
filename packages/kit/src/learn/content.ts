// Pure content functions of kit learn (no file system): the guide source format, academy and deck validation, the
// upkeep check that every bold label of a guide is on a screen, and investor updates from release notes. The build
// script (bin/learn.mjs, build.ts) reads the files and calls these; the unit tests call them directly.
import { render, slugify } from '../guides/markdown.ts';
import { ICON_NAMES } from './icons.ts';
import { MIN_QUESTIONS, SEE_IT, type AcademyContent, type Visual, type Deck, type DeckUpdate, type GuideDoc, type GuideKind, type GuideSection } from './types.ts';

const EM = '\u2014', EN_SPACED = ' \u2013 ';
const hasLongDash = (s: string) => s.includes(EM) || s.includes(EN_SPACED);

// ------------------------------------------------------------------ guide source
/**
 * One portal's guide in Markdown (docs/guides/src/<portal>.md):
 *
 *   ---
 *   title: Staff guide
 *   blurb: One line under the title.
 *   audience: staff            (staff roles, comma separated; staff = every staff member; public = anyone)
 *   sort: 1
 *   ---
 *   ## Getting started {#getting-started}
 *   > kind: start              (optional: start, chapter or reference; chapter by default)
 *   > blurb: One line under the section title.
 *   Body in the kit's guide Markdown (steps, **Button label**, screenshots ![caption](/guides/x.png "phone"), tips).
 *
 * Every `## ` heading starts a section; `{#slug}` fixes its address (otherwise made from the title).
 */
export function parseGuideSource(portal: string, md: string): { doc: GuideDoc; problems: string[] } {
  const problems: string[] = [];
  const text = md.replace(/\r/g, '');
  const meta: Record<string, string> = {};
  let body = text;
  const fm = /^---\n([\s\S]*?)\n---\n?/.exec(text);
  if (fm) {
    for (const line of fm[1]!.split('\n')) { const m = /^([a-z_]+):\s*(.*)$/.exec(line.trim()); if (m) meta[m[1]!] = m[2]!.trim(); }
    body = text.slice(fm[0].length);
  } else problems.push(`${portal}: the file starts with a --- block (title, blurb, audience)`);
  if (!/^[a-z][a-z0-9_-]{1,39}$/.test(portal)) problems.push(`${portal}: a portal name is lower case letters, digits, - or _`);
  const sections: GuideSection[] = [];
  const parts = body.split(/^## /m);
  if (parts[0]!.trim()) problems.push(`${portal}: text before the first "## " section is not shown`);
  const seen = new Set<string>();
  for (const part of parts.slice(1)) {
    const [head = '', ...rest] = part.split('\n');
    const hm = /^(.*?)\s*(?:\{#([a-z0-9-]+)\})?\s*$/.exec(head)!;
    const title = hm[1]!.trim();
    const slug = hm[2] ?? slugify(title);
    let kind: GuideKind = 'chapter'; let blurb = '';
    const lines = [...rest];
    while (lines.length && /^>\s*(kind|blurb):/i.test(lines[0]!)) {
      const m = /^>\s*(kind|blurb):\s*(.*)$/i.exec(lines.shift()!)!;
      if (m[1]!.toLowerCase() === 'kind') {
        if (['start', 'chapter', 'reference'].includes(m[2]!.trim())) kind = m[2]!.trim() as GuideKind; else problems.push(`${portal}/${slug}: kind is start, chapter or reference`);
      } else blurb = m[2]!.trim();
    }
    const body_md = lines.join('\n').trim();
    if (!title) problems.push(`${portal}: a section has no title`);
    if (seen.has(slug)) problems.push(`${portal}/${slug}: two sections have this address`);
    seen.add(slug);
    const r = render(body_md, { idPrefix: slug });
    for (const w of r.warnings) problems.push(`${portal}/${slug}: ${w}`);
    sections.push({ slug, kind, title, blurb, body_md, html: r.html });
  }
  const audience = (meta.audience ?? 'staff').split(',').map((s) => s.trim()).filter(Boolean);
  const doc: GuideDoc = { portal, title: meta.title ?? '', blurb: meta.blurb ?? '', audience, sort: Number(meta.sort ?? 0) || 0, sections };
  if (!doc.title) problems.push(`${portal}: the --- block needs a title`);
  if (hasLongDash(text)) problems.push(`${portal}: a long dash; write a comma, a colon or two sentences`);
  return { doc, problems };
}

// ------------------------------------------------------------------ academy
/** Problems with academy content: paths name known roles and existing sections, every section has lessons and a quiz
 *  of at least MIN_QUESTIONS questions whose answer is one of its options. A section marked placeholder (scaffolding
 *  waiting for its writer) is reported as a notice and left out of the content migration. */
export function checkAcademy(c: AcademyContent, roles: readonly string[]): { problems: string[]; notices: string[] } {
  const problems: string[] = []; const notices: string[] = [];
  const slugs = new Set<string>();
  const jokes = new Map<string, string>();
  for (const s of c.sections) {
    const at = `academy/${s.slug}`;
    if (!/^[a-z0-9][a-z0-9-]{1,60}$/.test(s.slug)) problems.push(`${at}: the slug is lower case letters, digits and -`);
    if (slugs.has(s.slug)) problems.push(`${at}: two sections have this slug`);
    slugs.add(s.slug);
    if (s.placeholder) { notices.push(`${at}: placeholder, waiting for its content (left out of the database)`); continue; }
    if (!s.title?.trim()) problems.push(`${at}: no title`);
    if (!s.lessons?.length) problems.push(`${at}: no lesson`);
    s.lessons?.forEach((l, i) => {
      if (!l.title?.trim()) problems.push(`${at} lesson ${i + 1}: no title`);
      if (!l.scenes?.length || l.scenes.some((x) => !x.caption?.trim())) problems.push(`${at} lesson ${i + 1}: every lesson has scenes and every scene a caption`);
    });
    if ((s.questions?.length ?? 0) < MIN_QUESTIONS) problems.push(`${at}: the quiz has ${s.questions?.length ?? 0} questions; it needs at least ${MIN_QUESTIONS}`);
    s.questions?.forEach((q, i) => {
      if (!q.prompt?.trim()) problems.push(`${at} question ${i + 1}: no question`);
      if (!Array.isArray(q.options) || q.options.length < 2 || q.options.length > 6) problems.push(`${at} question ${i + 1}: 2 to 6 options`);
      else if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer >= q.options.length) problems.push(`${at} question ${i + 1}: answer is the index (from 0) of the right option`);
      else if (new Set(q.options.map((o) => o.trim().toLowerCase())).size !== q.options.length) problems.push(`${at} question ${i + 1}: two options are the same`);
      else if (q.joke !== undefined && (!Number.isInteger(q.joke) || q.joke < 0 || q.joke >= q.options.length || q.joke === q.answer)) problems.push(`${at} question ${i + 1}: joke is the index of the funny wrong option (never the answer)`);
      else if (q.joke !== undefined) {
        const j = q.options[q.joke]!.trim().toLowerCase();
        if (jokes.has(j)) problems.push(`${at} question ${i + 1}: the joke "${q.options[q.joke]}" is also on ${jokes.get(j)}; write one for this question`);
        else jokes.set(j, `${at} question ${i + 1}`);
        if (q.options[q.joke]!.length > 90) problems.push(`${at} question ${i + 1}: keep the joke under 90 characters`);
      }
    });
    const see = s.lessons?.find((l) => l.title === SEE_IT);
    if (!see) problems.push(`${at}: no "${SEE_IT}" lesson of pictures (a flow, Do and Do not pairs, an icon list or an annotated screen)`);
    else {
      if (see.scenes.filter((x) => x.visual).length < 2) problems.push(`${at} ${SEE_IT}: at least two pictures`);
      see.scenes.forEach((x, k) => { if (x.visual) for (const m of checkVisual(x.visual)) problems.push(`${at} ${SEE_IT} picture ${k + 1}: ${m}`); });
    }
  }
  const codes = new Set<string>();
  for (const p of c.paths) {
    const at = `academy path ${p.code}`;
    if (!/^[a-z][a-z0-9_]{1,39}$/.test(p.code)) problems.push(`${at}: the code is lower case letters, digits and _`);
    if (codes.has(p.code)) problems.push(`${at}: two paths have this code`);
    codes.add(p.code);
    if (!p.title?.trim()) problems.push(`${at}: no title`);
    if (!p.roles?.length) problems.push(`${at}: names no role`);
    for (const r of p.roles ?? []) if (!roles.includes(r)) problems.push(`${at}: role "${r}" is not one of ${roles.join(', ')}`);
    for (const s of p.sections ?? []) if (!slugs.has(s)) problems.push(`${at}: section "${s}" does not exist`);
  }
  if (hasLongDash(JSON.stringify(c))) problems.push('academy: a long dash; write a comma, a colon or two sentences');
  return { problems, notices };
}

/** Problems with one picture: alt text, a heading, known icons, short labels, a webp under /academy/ with its size. */
export function checkVisual(v: Visual): string[] {
  const p: string[] = [];
  if (!v.heading?.trim()) p.push('a heading');
  if (!v.alt?.trim() || v.alt.length < 15) p.push('alt text that says what the picture shows (15 characters or more)');
  const icon = (n: string) => { if (!ICON_NAMES.includes(n)) p.push(`the icon "${n}" is not one of ${ICON_NAMES.join(', ')}`); };
  switch (v.kind) {
    case 'flow':
      if (v.steps.length < 2 || v.steps.length > 7) p.push('a flow has 2 to 7 steps');
      for (const st of v.steps) { icon(st.icon); if (!st.label.trim() || st.label.length > 60) p.push('every step label is 1 to 60 characters'); }
      break;
    case 'dodont':
      if (!v.pairs.length || v.pairs.length > 4) p.push('1 to 4 Do and Do not pairs');
      for (const x of v.pairs) if (!x.do.trim() || !x.dont.trim()) p.push('every pair has a Do and a Do not');
      break;
    case 'icons':
      if (v.items.length < 2 || v.items.length > 8) p.push('an icon list has 2 to 8 items');
      for (const x of v.items) { icon(x.icon); if (!x.text.trim()) p.push('every icon has its text'); }
      break;
    case 'pic':
      if (!/^\/academy\/[a-z0-9-]+\.webp$/.test(v.src)) p.push('a screen is a webp under /academy/');
      if (!(v.w > 0 && v.h > 0)) p.push('its width and height (no layout jump)');
      for (const pin of v.pins ?? []) if (pin.x < 0 || pin.x > 100 || pin.y < 0 || pin.y > 100 || !pin.label.trim()) p.push('pins are at 0 to 100% with a label');
      break;
    default: p.push('an unknown kind of picture');
  }
  return p;
}

/** The academy as the database receives it: placeholder sections and their place on the paths left out. */
export function academyForSeed(c: AcademyContent): AcademyContent {
  const real = c.sections.filter((s) => !s.placeholder);
  const keep = new Set(real.map((s) => s.slug));
  return {
    paths: c.paths.map((p, i) => ({ ...p, sort: p.sort ?? i, sections: p.sections.filter((s) => keep.has(s)) })),
    sections: real.map(({ placeholder: _p, ...s }) => s)
  };
}

// ------------------------------------------------------------------ upkeep: the bold labels of a guide are on a screen
/** A label as compared: lower case, plain spaces and quotes, without trailing dots, colons or a count in brackets. */
export function normLabel(s: string): string {
  return s.normalize('NFKC').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ')
    .replace(/[.:\s]+$/, '').replace(/\s*\(\d+\)$/, '').trim().toLowerCase();
}
/** The labels a guide names as things to press or open: its bold words (**Label**). */
export function guideLabels(md: string): string[] {
  const out = new Set<string>();
  for (const m of md.matchAll(/\*\*([^*\n]{1,80})\*\*/g)) out.add(m[1]!.trim());
  return [...out];
}
/** Every text a screen can show, read from source code: string literals, JSX attribute values and JSX text. A template
 *  literal with values in it (`Mark ${status}`) becomes a pattern, written "~Mark *", that matches any label it can make.
 *  Literals of any length are paired (a one-letter '1' or "d" must not shift the pairing of the quotes after it), and
 *  attribute values (label="Snooze a day") are read on their own as well, so an apostrophe in JSX text cannot hide them. */
export function uiLabels(source: string): string[] {
  const out = new Set<string>();
  const add = (v: string) => { v = v.trim(); if (v.length >= 2 && /[A-Za-z]/.test(v)) out.add(v); };
  for (const m of source.matchAll(/'((?:[^'\\\n]|\\.){0,120})'|"((?:[^"\\\n]|\\.){0,120})"|`([^`\n]{0,160})`/g)) {
    let v = (m[1] ?? m[2] ?? m[3] ?? '').replace(/\\(.)/g, '$1');
    if (m[3] !== undefined && v.includes('${')) v = `~${v.replace(/\$\{[^}]*\}/g, '*')}`;
    add(v);
  }
  for (const m of source.matchAll(/[\s{(,][A-Za-z_][\w-]*=(?:"([^"\n]{2,120})"|\{\s*(?:'([^'\n]{2,120})'|"([^"\n]{2,120})")\s*\})/g)) add(m[1] ?? m[2] ?? m[3] ?? '');
  for (const m of source.matchAll(/>([^<>{}\n]{2,120})</g)) add(m[1]!);
  return [...out];
}
/** Bold words that are emphasis, not labels. */
const NOT_LABELS = [/^(not|only|before|after|never|always|once|today|tomorrow|now|first|last|and|or|both|one|each|every|no|yes)\b/, /^\$/, /^\d/, /^[^a-z]+$/];
/** The labels of a guide that no screen shows. A known label matches exactly, or as the start of a longer one. */
export function missingLabels(md: string, known: Iterable<string>, ignore: readonly string[] = []): string[] {
  const set = new Set<string>();
  const patterns: RegExp[] = [];
  for (const k of known) {
    if (k.startsWith('~')) {
      const p = normLabel(k.slice(1));
      // a pattern needs at least three letters of fixed text, so a bare `${x}` matches nothing
      if (p.replace(/[^a-z]/g, '').length >= 3) patterns.push(new RegExp(`^${p.split('*').map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.+')}$`));
      continue;
    }
    const n = normLabel(k); if (n) set.add(n);
  }
  const skip = new Set(ignore.map(normLabel));
  const list = [...set];
  return guideLabels(md).filter((label) => {
    const n = normLabel(label);
    if (!n || skip.has(n) || NOT_LABELS.some((r) => r.test(n))) return false;
    return !set.has(n) && !patterns.some((r) => r.test(n)) && !list.some((k) => k.startsWith(`${n} `) || k.startsWith(n + '\u2026'));
  });
}

// ------------------------------------------------------------------ investor deck
/** Problems with the deck data file: a title, at least one slide, every figure with its source, no long dash. */
export function checkDeck(d: Deck): string[] {
  const p: string[] = [];
  if (!d || typeof d !== 'object') return ['deck: the data file exports no deck'];
  if (!d.business?.trim() || !d.title?.trim()) p.push('deck: business and title are required');
  if (!Array.isArray(d.slides) || d.slides.length === 0) p.push('deck: no slide');
  (d.slides ?? []).forEach((s, i) => {
    const at = `deck slide ${i + 1}`;
    if (!s.title?.trim()) p.push(`${at}: no title`);
    if (s.kind === 'figures') for (const f of s.figures ?? []) if (!f.source?.trim()) p.push(`${at}: the figure "${f.label}" names no source (never a number without one)`);
    if (s.kind === 'points' && !(s.points ?? []).length) p.push(`${at}: no point`);
  });
  if (hasLongDash(JSON.stringify(d))) p.push('deck: a long dash; write a comma, a colon or two sentences');
  return p;
}

const plain = (s: string) => s.replace(/`([^`]+)`/g, '$1').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\*([^*]+)\*/g, '$1').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\s+/g, ' ').trim();
const clip = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 3).replace(/\s+\S*$/, '')}...`);

/** One investor update from a release note: its # title, the first date written in it, its first paragraph (or the
 *  line "Investor update: ..." when the note has one) and up to six points from its first table or list. */
export function releaseUpdate(id: string, md: string): DeckUpdate {
  const text = md.replace(/\r/g, '');
  const title = plain(/^#\s+(.+)$/m.exec(text)?.[1] ?? id);
  const date = /\b(20\d\d-\d\d-\d\d)\b/.exec(text)?.[1] ?? null;
  const override = /^Investor update:\s*(.+)$/im.exec(text)?.[1];
  const paras = text.split(/\n\s*\n/).map((p) => p.trim()).filter((p) => p && !/^(#|\||[-*] |\d+\. |>|```)/.test(p));
  const summary = clip(plain(override ?? paras[0] ?? ''), 400);
  const points: string[] = [];
  for (const line of text.split('\n')) {
    if (points.length >= 6) break;
    const row = /^\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|/.exec(line);
    if (row && !/^-+$/.test(row[1]!.replace(/[:\s]/g, '')) && !/^(area|what|item)$/i.test(row[1]!)) { points.push(clip(plain(`${row[1]}: ${row[2]}`), 200)); continue; }
    const li = /^[-*]\s+(.+)$/.exec(line);
    if (li) points.push(clip(plain(li[1]!), 200));
  }
  return { id, title, date, summary, points };
}
/** Release notes newest first, by their file name (r10 after r9, r2a after r2). */
export function releaseOrder(a: string, b: string): number { return b.localeCompare(a, 'en', { numeric: true }); }
