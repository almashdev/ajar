// The build side of kit learn (Node only): reads learn.config.json and the content files of a business repository,
// writes the generated files, writes content migrations and runs the checks. Used by bin/learn.mjs.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { academyForSeed, checkAcademy, checkDeck, missingLabels, parseGuideSource, releaseOrder, releaseUpdate, uiLabels } from './content.ts';
import { MAX_PICTURE_BYTES, type AcademyContent, type AcademyPath, type AcademySection, type Deck, type DeckUpdate, type GuideDoc, type LearnBundle } from './types.ts';

export interface LearnConfig {
  /** The business name, for messages. */
  business: string;
  /** The staff roles a path may name (the values of the staff table's role column). */
  roles: string[];
  /** Folder of numbered migrations (db/migrations). */
  migrations: string;
  guides: { src: string; out: string };
  /** Folder with paths.json and sections/<slug>.json. */
  academy: string;
  /** Folder of release notes (docs/releases), and the generated updates file the deck page reads. */
  releases: string;
  deckUpdates: string;
  /** The deck data file (exports `deck`). */
  deck: string;
  /** Folders whose source the upkeep check reads for screen labels (the kit's own learn screens are always added). */
  ui: string[];
  /** Bold words in guides that are not screen labels (for example a key on the keyboard). */
  ignoreLabels?: string[];
  /** Each migration of the repository ends by moving app.schema_marker to its number (true by default), and the app's
   *  constant in this file follows it (default src/lib/schema-marker.ts, when it exists). */
  schemaMarker?: boolean;
  markerFile?: string;
  /** The placeholders of sql/learn.sql.tmpl, and two options for stricter databases.
   *  tableSelect false: the server role gets no select on the learn tables (for a database where the server reaches
   *  tables only through functions); every learn function is security definer, so nothing else changes.
   *  entry: for a database whose server role calls only a few pinned entry functions (a door), the name of one entry
   *  function (public.learn) that dispatches to the app.learn_* functions; those then lose their direct grant. The
   *  business's rpc then calls `select <entry>($1, $2::text::jsonb)` with the function name and its arguments. */
  sql: { staffTable: string; staffActive: string; staffAdmin: string; tableSelect?: boolean; entry?: string };
}

const KIT = join(dirname(new URL(import.meta.url).pathname), '..', '..');
const read = (p: string) => readFileSync(p, 'utf8');
const json = (v: unknown) => `${JSON.stringify(v, null, 2)}\n`;
const files = (dir: string, ext: RegExp): string[] => (existsSync(dir) ? readdirSync(dir).filter((f) => ext.test(f)).sort() : []);
function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const f of readdirSync(dir)) {
    if (f === 'node_modules' || f.startsWith('.')) continue;
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p, out); else if (/\.(tsx?|jsx?|mjs)$/.test(f) && !/\.test\./.test(f)) out.push(p);
  }
  return out;
}

export function loadConfig(root: string): LearnConfig {
  const p = join(root, 'learn.config.json');
  if (!existsSync(p)) throw new Error('learn.config.json is missing at the repository root (see docs/kit/guides-academy-deck.md in the platform repo)');
  return JSON.parse(read(p)) as LearnConfig;
}

/** The learn.sql.tmpl migration text for this repository. */
export function learnSql(c: LearnConfig): string {
  const sql = read(join(KIT, 'src', 'sql', 'learn.sql.tmpl'))
    .replaceAll('{{STAFF_TABLE}}', c.sql.staffTable).replaceAll('{{STAFF_ACTIVE}}', c.sql.staffActive).replaceAll('{{STAFF_ADMIN}}', c.sql.staffAdmin);
  const out = c.sql.tableSelect === false ? sql.replace("    execute format('grant select on app.%I to service_role', t);\n", '') : sql;
  return c.sql.entry ? out + entrySql(c.sql.entry) : out;
}

/** The one entry function (sql.entry) for a database whose server role calls only pinned entries. */
export const LEARN_CALLS: Record<string, string> = {
  learn_guides: "app.learn_guides((p ->> 'p_staff')::uuid)",
  learn_guide_public: "app.learn_guide_public(p ->> 'p_portal')",
  learn_home: "app.learn_home((p ->> 'p_staff')::uuid)",
  learn_section: "app.learn_section((p ->> 'p_staff')::uuid, p ->> 'p_slug')",
  learn_attempt: "app.learn_attempt((p ->> 'p_staff')::uuid, p ->> 'p_slug', p -> 'p_answers')",
  learn_lesson_seen: "app.learn_lesson_seen((p ->> 'p_staff')::uuid, (p ->> 'p_lesson')::uuid)",
  learn_gate: "app.learn_gate((p ->> 'p_staff')::uuid)",
  learn_is_admin: "to_jsonb(app.learn_is_admin((p ->> 'p_staff')::uuid))",
  learn_admin: "app.learn_admin((p ->> 'p_staff')::uuid)",
  learn_admin_save: "app.learn_admin_save((p ->> 'p_staff')::uuid, p -> 'p')"
};
export function entrySql(entry: string): string {
  if (!/^[a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*$/.test(entry)) throw new Error('sql.entry is schema.function, for example public.learn');
  return [
    '',
    `-- The one entry to the learn functions for the server role (${entry}(name, arguments)): the app.learn_* functions`,
    '-- lose their direct grant, as every other function of this database is reached through a pinned entry.',
    `create function ${entry}(p_name text, p jsonb default '{}'::jsonb) returns jsonb`,
    "language plpgsql security definer set search_path = pg_catalog, pg_temp as $$",
    'begin',
    '  case p_name',
    ...Object.entries(LEARN_CALLS).map(([k, v]) => `    when '${k}' then return ${v};`),
    "    else raise exception 'That action is not available.' using errcode = '42883';",
    '  end case;',
    'end $$;',
    `revoke all on function ${entry}(text, jsonb) from public, anon, authenticated;`,
    `grant execute on function ${entry}(text, jsonb) to service_role;`,
    'do $$',
    'declare f regprocedure;',
    'begin',
    "  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname like 'learn\\_%' loop",
    "    execute format('revoke execute on function %s from service_role', f);",
    '  end loop;',
    'end $$;',
    ''
  ].join('\n');
}

// ------------------------------------------------------------------ guides
export function buildGuides(root: string, c: LearnConfig): { docs: GuideDoc[]; problems: string[] } {
  const docs: GuideDoc[] = []; const problems: string[] = [];
  for (const f of files(join(root, c.guides.src), /\.md$/)) {
    const r = parseGuideSource(f.replace(/\.md$/, ''), read(join(root, c.guides.src, f)));
    docs.push(r.doc); problems.push(...r.problems);
  }
  return { docs: docs.sort((a, b) => a.sort - b.sort || a.portal.localeCompare(b.portal)), problems };
}

// ------------------------------------------------------------------ academy
export function loadAcademy(root: string, c: LearnConfig): AcademyContent {
  const dir = join(root, c.academy);
  const paths = existsSync(join(dir, 'paths.json')) ? (JSON.parse(read(join(dir, 'paths.json'))) as { paths: AcademyPath[] }).paths : [];
  const sections = files(join(dir, 'sections'), /\.json$/).map((f) => JSON.parse(read(join(dir, 'sections', f))) as AcademySection);
  return { paths, sections };
}

// ------------------------------------------------------------------ investor updates
export function buildUpdates(root: string, c: LearnConfig): DeckUpdate[] {
  return files(join(root, c.releases), /\.md$/).sort(releaseOrder).map((f) => releaseUpdate(f.replace(/\.md$/, ''), read(join(root, c.releases, f))));
}

// ------------------------------------------------------------------ the bundle and its migration
export function bundle(root: string, c: LearnConfig): { bundle: LearnBundle; hash: string } {
  const b: LearnBundle = { guides: buildGuides(root, c).docs, academy: academyForSeed(loadAcademy(root, c)) };
  return { bundle: b, hash: createHash('sha256').update(JSON.stringify(b)).digest('hex') };
}
const MARK = /^-- learn-content sha256:([0-9a-f]{64})$/m;
/** The newest content migration and the hash it loaded. */
export function lastContent(root: string, c: LearnConfig): { file: string; hash: string } | null {
  for (const f of files(join(root, c.migrations), /^\d+_.*\.sql$/).reverse()) {
    const m = MARK.exec(read(join(root, c.migrations, f)));
    if (m) return { file: f, hash: m[1]! };
  }
  return null;
}
export function nextMigrationName(root: string, c: LearnConfig, name: string): string {
  const nums = files(join(root, c.migrations), /^\d+_.*\.sql$/).map((f) => Number(f.split('_')[0]));
  const width = files(join(root, c.migrations), /^\d+_/)[0]?.split('_')[0]!.length ?? 4;
  return `${String((nums.length ? Math.max(...nums) : 0) + 1).padStart(width, '0')}_${name}.sql`;
}
export function contentMigration(b: LearnBundle, hash: string, marker: number | null = null): string {
  const body = JSON.stringify(b);
  if (body.includes('$learn$')) throw new Error('the content contains the text $learn$, which the migration uses as its quote');
  return [
    '-- Guides and academy content, generated by almash-learn (npm run learn:migration) from docs/guides and docs/academy.',
    '-- Do not edit: change the content files and generate a new migration. A section an Admin edited in the portal keeps its edit.',
    `-- learn-content sha256:${hash}`,
    `select app.learn_seed($learn$${body}$learn$::jsonb);`,
    ...(marker == null ? [] : [`update app.schema_marker set version = ${marker}, applied_at = now();`]), ''
  ].join('\n');
}

// ------------------------------------------------------------------ commands
/** Writes the generated files: docs/guides/content/*.json and the investor updates. Returns what changed. */
export function generate(root: string, c: LearnConfig): string[] {
  const changed: string[] = [];
  const put = (rel: string, text: string) => {
    const p = join(root, rel);
    if (existsSync(p) && read(p) === text) return;
    mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, text); changed.push(rel);
  };
  for (const d of buildGuides(root, c).docs) put(join(c.guides.out, `${d.portal}.json`), json(d));
  put(c.deckUpdates, json(buildUpdates(root, c)));
  return changed;
}

/** Writes the next content migration when the content changed since the last one. Returns its name, or null. */
export function writeMigration(root: string, c: LearnConfig): string | null {
  const { bundle: b, hash } = bundle(root, c);
  if (lastContent(root, c)?.hash === hash) return null;
  const name = nextMigrationName(root, c, 'learn_content');
  const n = Number(name.split('_')[0]);
  writeFileSync(join(root, c.migrations, name), contentMigration(b, hash, c.schemaMarker === false ? null : n));
  const mf = join(root, c.markerFile ?? 'src/lib/schema-marker.ts');
  if (c.schemaMarker !== false && existsSync(mf)) {
    const t = read(mf);
    const next = t.replace(/(SCHEMA_MARKER\s*=\s*')(\d+)(')/, (_m, a: string, d: string, z: string) => `${a}${String(n).padStart(d.length, '0')}${z}`);
    if (next !== t) writeFileSync(mf, next);
  }
  return name;
}

/** Every check: sources parse, generated files are current, the last content migration holds the current content,
 *  the academy and the deck are valid, and every bold label in a guide is on a screen. */
export async function check(root: string, c: LearnConfig): Promise<{ problems: string[]; notices: string[] }> {
  const problems: string[] = []; const notices: string[] = [];
  const g = buildGuides(root, c);
  problems.push(...g.problems);
  for (const d of g.docs) {
    const out = join(root, c.guides.out, `${d.portal}.json`);
    if (!existsSync(out) || read(out) !== json(d)) problems.push(`${relative(root, out)} is not current: run npm run learn:build`);
  }
  for (const f of files(join(root, c.guides.out), /\.json$/)) if (!g.docs.some((d) => `${d.portal}.json` === f)) problems.push(`${c.guides.out}/${f} has no source in ${c.guides.src}`);
  const ac = loadAcademy(root, c);
  const a = checkAcademy(ac, c.roles);
  problems.push(...a.problems); notices.push(...a.notices);
  // the academy's screens: each webp is in public/ and at most 150 KB
  for (const sec of ac.sections) for (const l of sec.lessons ?? []) for (const sc of l.scenes ?? []) {
    const v = sc.visual;
    if (v?.kind !== 'pic') continue;
    const f = join(root, 'public', v.src);
    if (!existsSync(f)) problems.push(`academy/${sec.slug}: ${v.src} is not in public/`);
    else if (statSync(f).size > MAX_PICTURE_BYTES) problems.push(`academy/${sec.slug}: ${v.src} is ${Math.round(statSync(f).size / 1024)} KB; keep it at 150 KB or less`);
  }
  const up = join(root, c.deckUpdates);
  if (!existsSync(up) || read(up) !== json(buildUpdates(root, c))) problems.push(`${c.deckUpdates} is not current: run npm run learn:build`);
  const { hash } = bundle(root, c);
  const last = lastContent(root, c);
  if (!last) problems.push(`no content migration in ${c.migrations}: run npm run learn:migration`);
  else if (last.hash !== hash) problems.push(`the guides or the academy changed since ${last.file}: run npm run learn:migration`);
  try {
    const mod = (await import(pathToFileURL(join(root, c.deck)).href)) as { deck?: Deck };
    problems.push(...checkDeck(mod.deck as Deck));
  } catch (e) { problems.push(`${c.deck}: could not be read (${(e as Error).message})`); }
  const known = new Set<string>();
  for (const dir of [...c.ui.map((u) => join(root, u)), join(KIT, 'src', 'learn')]) for (const f of walk(dir)) for (const l of uiLabels(read(f))) known.add(l);
  for (const d of g.docs) for (const s of d.sections) for (const l of missingLabels(s.body_md, known, c.ignoreLabels)) problems.push(`${c.guides.src}/${d.portal}.md (${s.slug}): **${l}** is not on any screen; write the label the screen shows`);
  return { problems, notices };
}
