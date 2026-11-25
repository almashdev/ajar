import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { academyForSeed, checkAcademy, checkDeck, missingLabels, parseGuideSource, releaseOrder, releaseUpdate, uiLabels } from './content.ts';
import { gateAllows, parseAdminChange, parseQuiz, parseScenes, scenesText } from './store.ts';
import { check, generate, learnSql, writeMigration, type LearnConfig } from './build.ts';
import type { AcademyContent } from './types.ts';

const quiz = (n: number) => Array.from({ length: n }, (_, i) => (i % 3 === 0 ? { prompt: `Q${i}`, options: ['Yes', 'No', `Ask office plant number ${i}`], answer: 0, joke: 2 } : { prompt: `Q${i}`, options: ['Yes', 'No'], answer: 0 }));
const seeIt = { title: 'See it', scenes: [
  { caption: 'The steps', visual: { kind: 'flow' as const, heading: 'From lead to booking', alt: 'Three steps: a lead, a call, a booking', steps: [{ icon: 'user', label: 'A lead' }, { icon: 'phone', label: 'Call them' }, { icon: 'calendar', label: 'Book it' }] } },
  { caption: 'Do and do not', visual: { kind: 'dodont' as const, heading: 'On the phone', alt: 'Do greet with your own name; do not name the business', pairs: [{ do: 'Greet with your name', dont: 'Name the business' }] } }] };
const fd = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };

test('a guide source: front matter, sections with slugs, kinds and blurbs, rendered HTML', () => {
  const { doc, problems } = parseGuideSource('staff', '---\ntitle: Staff guide\nblurb: For the team.\naudience: staff, admin\nsort: 2\n---\n## Getting started {#start}\n> kind: start\n> blurb: The first day.\n1. Press **Save**.\n\n## Your queue\nText.\n');
  assert.deepEqual(problems, []);
  assert.equal(doc.title, 'Staff guide'); assert.deepEqual(doc.audience, ['staff', 'admin']); assert.equal(doc.sort, 2);
  assert.deepEqual(doc.sections.map((s) => [s.slug, s.kind, s.blurb]), [['start', 'start', 'The first day.'], ['your-queue', 'chapter', '']]);
  assert.match(doc.sections[0]!.html, /Save/);
  assert.ok(!doc.sections[0]!.html.includes('<script'));
});
test('a guide source without front matter, with a long dash or a repeated slug is reported', () => {
  assert.ok(parseGuideSource('staff', '## A\nx').problems.some((p) => p.includes('--- block')));
  assert.ok(parseGuideSource('staff', `---\ntitle: T\n---\n## A\nx \u2014 y`).problems.some((p) => p.includes('long dash')));
  assert.ok(parseGuideSource('staff', '---\ntitle: T\n---\n## A\n## A\n').problems.some((p) => p.includes('two sections')));
});

test('academy: at least 5 questions, answers among the options, known roles and sections', () => {
  const ok: AcademyContent = { paths: [{ code: 'sales', title: 'Sales', roles: ['sales'], sections: ['one'] }], sections: [{ slug: 'one', title: 'One', lessons: [{ title: 'L', scenes: [{ caption: 'C' }] }, seeIt], questions: quiz(5) }] };
  assert.deepEqual(checkAcademy(ok, ['sales']).problems, []);
  const noPics: AcademyContent = { ...ok, sections: [{ ...ok.sections[0]!, lessons: [{ title: 'L', scenes: [{ caption: 'C' }] }] }] };
  assert.match(checkAcademy(noPics, ['sales']).problems.join('\n'), /no "See it" lesson/);
  const badPic: AcademyContent = { ...ok, sections: [{ ...ok.sections[0]!, lessons: [{ ...seeIt, scenes: [seeIt.scenes[0]!, { caption: 'x', visual: { kind: 'pic' as const, heading: 'A screen', alt: 'short', src: '/academy/x.png', w: 0, h: 0 } }] }] }] };
  assert.match(checkAcademy(badPic, ['sales']).problems.join('\n'), /alt text[\s\S]*webp[\s\S]*width/);
  const pooled: AcademyContent = { ...ok, sections: [{ ...ok.sections[0]!, questions: quiz(5).map((q) => ({ prompt: q.prompt, options: ['Yes', 'No', 'Ask the office plant'], answer: 0, joke: 2 })) }] };
  assert.match(checkAcademy(pooled, ['sales']).problems.join('\n'), /also on/, 'a joke is written for its own question, never shared');
  const bad: AcademyContent = { paths: [{ code: 'sales', title: 'Sales', roles: ['nobody'], sections: ['two'] }], sections: [{ slug: 'one', title: 'One', lessons: [], questions: [...quiz(4).slice(0, 3), { prompt: 'Q', options: ['A', 'B'], answer: 2 }] }] };
  const p = checkAcademy(bad, ['sales']).problems.join('\n');
  for (const want of ['needs at least 5', 'answer is the index', 'role "nobody"', 'section "two"', 'no lesson']) assert.match(p, new RegExp(want));
  const noJoke: AcademyContent = { ...ok, sections: [{ ...ok.sections[0]!, questions: quiz(5).map((q, i) => (i ? q : { ...q, joke: 0 })) }] };
  assert.match(checkAcademy(noJoke, ['sales']).problems.join('\n'), /never the answer/, 'the joke is never the answer');
});
test('academy: a placeholder section is a notice and stays out of the database', () => {
  const c: AcademyContent = { paths: [{ code: 'all', title: 'All', roles: ['sales'], sections: ['todo'] }], sections: [{ slug: 'todo', title: 'To write', placeholder: true, lessons: [], questions: [] }] };
  const r = checkAcademy(c, ['sales']);
  assert.deepEqual(r.problems, []); assert.equal(r.notices.length, 1);
  assert.deepEqual(academyForSeed(c), { paths: [{ code: 'all', title: 'All', roles: ['sales'], sort: 0, sections: [] }], sections: [] });
});

test('upkeep: every bold label of a guide is on a screen, matched loosely', () => {
  const known = uiLabels(`<button type="submit">Send my answers</button> <a href="/x">Leads</a> const x = 'Save settings'; label: "Pay now"`);
  assert.ok(known.includes('Send my answers') && known.includes('Save settings') && known.includes('Leads'));
  assert.deepEqual(missingLabels('Press **Send my answers**, then **Leads**, **Save**. Open **Gone button**. **Never** do it. **Pay now:**', known), ['Gone button']);
  assert.deepEqual(missingLabels('**Enter**', [], ['Enter']), []);
  const tpl = uiLabels('<Act label={`Mark ${STATUS[s]?.toLowerCase()}`} /> const z = `${a}`;');
  assert.deepEqual(missingLabels('Press **Mark shipped**, then **Mark**, then **Ship**.', tpl), ['Mark', 'Ship']);
});

test('upkeep: one-letter literals and apostrophes do not hide the labels after them', () => {
  // a one-letter "d" or '1' used to shift the pairing of every quote after it on the line
  const line = uiLabels(`t.kind === 'task' ? <Do key="d" name="todo_close" values={{ id: t.id }} label="Done" /> : <Do key="s" name="todo_snooze" values={{ id: t.id, days: '1' }} label="Snooze a day" variant="ghost sm" />`);
  assert.ok(line.includes('Snooze a day') && line.includes('Done'), JSON.stringify(line));
  assert.ok(!line.some((l) => l.includes('label=')), JSON.stringify(line));
  // an apostrophe in JSX text opens no string: the attribute after it is still read
  const apos = uiLabels(`<p>Don't wait</p> <Btn label="Hold for later" /> <Act label={'Send again'} title={"Mark lost"} />`);
  for (const l of ['Hold for later', 'Send again', 'Mark lost', "Don't wait"]) assert.ok(apos.includes(l), `${l}: ${JSON.stringify(apos)}`);
  assert.deepEqual(missingLabels('Press **Snooze a day**, **Hold for later**, **Send again** or **Mark lost**.', [...line, ...apos]), []);
});

test('deck: a figure names its source; updates from release notes, newest first', () => {
  assert.deepEqual(checkDeck({ business: 'B', title: 'Deck', slides: [{ kind: 'title', title: 'B' }] }), []);
  assert.match(checkDeck({ business: 'B', title: 'D', slides: [{ kind: 'figures', title: 'F', figures: [{ label: 'Sales', value: '10', source: '' }] }] }).join(), /names no source/);
  const u = releaseUpdate('r3', '# R3: operations\n\nBuilt on 2026-11-13. Turnovers and **guest ID**.\n\n| Area | What |\n|---|---|\n| Turnovers | A job per check-out |\n\n- One more\n');
  assert.deepEqual(u, { id: 'r3', title: 'R3: operations', date: '2026-11-13', summary: 'Built on 2026-11-13. Turnovers and guest ID.', points: ['Turnovers: A job per check-out', 'One more'] });
  assert.equal(releaseUpdate('r1', '# R1\n\nInvestor update: Launched.\n\nOther.').summary, 'Launched.');
  assert.deepEqual(['r1', 'r10', 'r2a', 'r2'].sort(releaseOrder), ['r10', 'r2a', 'r2', 'r1']);
});

test('forms: the quiz needs every answer; Admin changes are parsed and checked', () => {
  assert.deepEqual(parseQuiz(fd({ slug: 'one', total: '2', q0: '1', q1: '0' })), { slug: 'one', answers: [1, 0] });
  assert.equal(parseQuiz(fd({ slug: 'one', total: '2', q0: '1' })), null);
  assert.equal(parseQuiz(fd({ slug: 'Bad slug', total: '1', q0: '0' })), null);
  assert.deepEqual(parseAdminChange(fd({ op: 'settings', pass_pct: '85', gate: 'on' })), { op: 'settings', pass_bps: 8500, gate: true });
  assert.deepEqual(parseAdminChange(fd({ op: 'question_add', slug: 'one', prompt: 'P', options: 'A\n\nB\n', answer: '2', explain: '' })), { op: 'question_add', slug: 'one', prompt: 'P', options: ['A', 'B'], answer: 1, explain: '' });
  assert.equal(parseAdminChange(fd({ op: 'question_delete', id: 'not-a-uuid' })), null);
  assert.equal(parseAdminChange(fd({ op: 'drop' })), null);
  const scenes = [{ caption: 'Hello', points: ['a', 'b'], say: 'Hello there' }, { caption: 'Bye' }];
  assert.deepEqual(parseScenes(scenesText(scenes)), scenes);
  assert.ok(gateAllows('/staff/academy/one?x=1', { academy: '/staff/academy', guide: '/staff/guide' }));
  assert.ok(!gateAllows('/staff/academy-other', { academy: '/staff/academy', guide: '/staff/guide' }));
});

test('build: generate, write a content migration once, and check a repository', async () => {
  const root = mkdtempSync(join(tmpdir(), 'learn-'));
  const c: LearnConfig = { business: 'Test', roles: ['admin', 'sales'], migrations: 'db/migrations', guides: { src: 'docs/guides/src', out: 'docs/guides/content' }, academy: 'docs/academy',
    releases: 'docs/releases', deckUpdates: 'src/content/deck-updates.json', deck: 'src/content/deck.ts', ui: ['src'], sql: { staffTable: 'app.staff', staffActive: 's.active', staffAdmin: "(s.owner or s.role = 'admin')" } };
  for (const d of ['db/migrations', 'docs/guides/src', 'docs/academy/sections', 'docs/releases', 'src/content']) mkdirSync(join(root, d), { recursive: true });
  writeFileSync(join(root, 'learn.config.json'), JSON.stringify(c));
  writeFileSync(join(root, 'db/migrations/0001_base.sql'), 'select 1;\n');
  writeFileSync(join(root, 'docs/guides/src/staff.md'), '---\ntitle: Staff guide\n---\n## Start\nPress **Save**.\n');
  writeFileSync(join(root, 'docs/academy/paths.json'), JSON.stringify({ paths: [{ code: 'sales', title: 'Sales', roles: ['sales'], sections: ['one'] }] }));
  writeFileSync(join(root, 'docs/academy/sections/one.json'), JSON.stringify({ slug: 'one', title: 'One', lessons: [{ title: 'L', scenes: [{ caption: 'C' }] }, seeIt], questions: quiz(5) }));
  writeFileSync(join(root, 'docs/releases/r1.md'), '# R1\n\nFirst.\n');
  writeFileSync(join(root, 'src/content/deck.ts'), "export const deck = { business: 'Test', title: 'Test deck', slides: [{ kind: 'title', title: 'Test' }] };\n");
  writeFileSync(join(root, 'src/page.tsx'), 'export const P = () => <button>Save</button>;\n');
  assert.match((await check(root, c)).problems.join('\n'), /not current[\s\S]*no content migration/);
  generate(root, c);
  assert.equal(writeMigration(root, c), '0002_learn_content.sql');
  assert.equal(writeMigration(root, c), null, 'nothing changed: no second migration');
  assert.match(readFileSync(join(root, 'db/migrations/0002_learn_content.sql'), 'utf8'), /^-- learn-content sha256:[0-9a-f]{64}$/m);
  assert.deepEqual((await check(root, c)).problems, []);
  writeFileSync(join(root, 'docs/guides/src/staff.md'), '---\ntitle: Staff guide\n---\n## Start\nPress **Vanished**.\n');
  generate(root, c);
  const p = (await check(root, c)).problems.join('\n');
  assert.match(p, /\*\*Vanished\*\* is not on any screen/); assert.match(p, /changed since 0002_learn_content\.sql/);
  assert.equal(writeMigration(root, c), '0003_learn_content.sql');
  assert.deepEqual(readdirSync(join(root, 'db/migrations')), ['0001_base.sql', '0002_learn_content.sql', '0003_learn_content.sql']);
  assert.ok(!learnSql(c).includes('{{'), 'every placeholder is filled');
  const entry = learnSql({ ...c, sql: { ...c.sql, entry: 'public.learn' } });
  assert.match(entry, /create function public\.learn\(p_name text/); assert.match(entry, /when 'learn_attempt' then return app\.learn_attempt/);
  assert.ok(learnSql(c).includes('grant select on app.%I') && !learnSql({ ...c, sql: { ...c.sql, tableSelect: false } }).includes('grant select on app.%I'));
});
