import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { SCHEMA_MARKER } from './schema-marker.ts';

test('SCHEMA_MARKER equals the highest migration number', () => {
  const top = readdirSync(new URL('../../db/migrations', import.meta.url)).filter((f) => f.endsWith('.sql')).sort().pop()!;
  assert.equal(SCHEMA_MARKER, top.slice(0, 4));
});
