import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRepo, jsonb } from './repo.ts';
import { postgresClient } from './postgres.ts';

// A real database and the real driver: an object and an array go through a jsonb parameter and come back as an object
// and an array (before kit 0.1.2 they arrived as jsonb strings). Runs when KIT_TEST_PGURL is set (npm run test:sql
// runs it too); skipped otherwise, so `npm test` needs no database.
const url = process.env.KIT_TEST_PGURL;
test('jsonb parameters round-trip through the postgres driver', { skip: !url && 'KIT_TEST_PGURL is not set' }, async () => {
  for (const prepare of [false, true]) {
    const sql = await postgresClient(url!, { max: 1, prepare, onnotice: () => {} });
    try {
      await sql.query('create schema if not exists kit_jsonb_test');
      await sql.query(`create or replace function kit_jsonb_test.echo(p jsonb, p_label text default null) returns jsonb language sql
        set search_path = '' as $$ select jsonb_build_object('type', jsonb_typeof(p), 'value', p, 'label', p_label) $$`);
      const repo = createRepo(sql, { schema: 'kit_jsonb_test' });
      const obj = { a: 1, nested: { list: [1, 'two', null], quote: 'it\'s "quoted"' } };
      const arr = [{ id: 1 }, 'x', 2, [3]];
      assert.deepEqual(await repo.rpc('echo', { p: obj, p_label: 'o' }), { type: 'object', value: obj, label: 'o' });
      assert.deepEqual(await repo.rpc('echo', { p: jsonb(arr) }), { type: 'array', value: arr, label: null });
      assert.deepEqual(await repo.rpc('echo', { p: jsonb([]) }), { type: 'array', value: [], label: null });
      assert.deepEqual(await repo.rpc('echo', { p: jsonb('plain') }), { type: 'string', value: 'plain', label: null });
      // statements a business writes itself: the cast, with a value or with JSON text, and no cast at all
      const typeOf = async (text: string, p: unknown) => (await sql.query<{ r: { type: string; value: unknown } }>(text, [p]))[0]!.r;
      assert.deepEqual(await typeOf('select kit_jsonb_test.echo($1::jsonb) as r', obj), { type: 'object', value: obj, label: null });
      assert.deepEqual(await typeOf('select kit_jsonb_test.echo($1::jsonb) as r', arr), { type: 'array', value: arr, label: null });
      assert.deepEqual(await typeOf('select kit_jsonb_test.echo($1::jsonb) as r', JSON.stringify(obj)), { type: 'object', value: obj, label: null });
      assert.deepEqual(await typeOf('select kit_jsonb_test.echo($1) as r', obj), { type: 'object', value: obj, label: null });
      assert.deepEqual(await typeOf('select kit_jsonb_test.echo($1) as r', jsonb(arr)), { type: 'array', value: arr, label: null });
      // stored and read back
      await sql.query('create table if not exists kit_jsonb_test.t (id int primary key, doc jsonb not null)');
      await sql.query('insert into kit_jsonb_test.t values (1, $1::jsonb), (2, $2::jsonb) on conflict (id) do update set doc = excluded.doc', [obj, arr]);
      const rows = await sql.query<{ id: number; doc: unknown; t: string }>('select id, doc, jsonb_typeof(doc) as t from kit_jsonb_test.t order by id');
      assert.deepEqual(rows.map((r) => [r.t, r.doc]), [['object', obj], ['array', arr]]);
    } finally {
      await sql.query('drop schema if exists kit_jsonb_test cascade');
      await sql.end();
    }
  }
});
