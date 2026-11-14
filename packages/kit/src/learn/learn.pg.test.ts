import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRepo } from '../db/repo.ts';
import { postgresClient } from '../db/postgres.ts';
import { createLearn } from './store.ts';

// The learn store through the real driver against sql/learn.sql.tmpl: the answers and an Admin change reach the
// functions as jsonb objects. Runs when KIT_TEST_PGURL points at a database with the kit templates (npm run test:sql).
const url = process.env.KIT_TEST_PGURL;
test('home, study, a quiz attempt and an Admin change through the driver', { skip: !url && 'KIT_TEST_PGURL is not set' }, async (t) => {
  const sql = await postgresClient(url!, { max: 2, onnotice: () => {} });
  try {
    if (!(await sql.query<{ ok: boolean }>(`select to_regclass('app.academy_section') is not null as ok`))[0]!.ok) { t.skip('the database has no kit templates'); return; }
    const repo = createRepo(sql);
    const learn = createLearn((fn, args) => repo.rpc(fn, args));
    const run = randomUUID().slice(0, 8), admin = randomUUID(), rep = randomUUID();
    await sql.query(`insert into app.staff (id, email, name, role, owner) values ($1, $2, 'Learn Admin', 'admin', false), ($3, $4, 'Learn Rep', 'rep_${run}', false)`,
      [admin, `la-${run}@example.test`, rep, `lr-${run}@example.test`]);
    const q = Array.from({ length: 5 }, (_, i) => ({ prompt: `Q${i}`, options: ['Yes', 'No'], answer: 1 }));
    await sql.query(`select app.learn_seed($1::jsonb)`, [{ academy: { paths: [{ code: `p_${run}`, title: 'Path', roles: [`rep_${run}`], sections: [`s-${run}`] }],
      sections: [{ slug: `s-${run}`, title: 'Section', lessons: [{ title: 'L', scenes: [{ caption: 'C' }] }], questions: q }] } }]);
    const home = await learn.home(rep);
    assert.equal(home.paths[0]!.sections[0]!.status, 'open');
    const study = await learn.section(rep, `s-${run}`);
    assert.equal(study.questions.length, 5);
    await learn.seen(rep, study.lessons[0]!.id);
    const r = await learn.attempt(rep, `s-${run}`, [1, 1, 1, 1, 0]);
    assert.deepEqual([r.correct, r.score_bps, r.passed], [4, 8000, r.pass_bps <= 8000]);
    await learn.save(admin, { op: 'question', id: (await learn.admin(admin)).sections.find((s) => s.slug === `s-${run}`)!.questions[0]!.id, prompt: 'Edited', options: ['A', 'B', 'C'], answer: 2, explain: 'Why' });
    assert.equal((await learn.section(rep, `s-${run}`)).questions[0]!.prompt, 'Edited');
    assert.equal((await learn.gate(rep)).blocked, false);
    assert.deepEqual([await learn.isAdmin(admin), await learn.isAdmin(rep)], [true, false]);
  } finally { await sql.end(); }
});
