import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkNotes } from '@almash/kit/whatsnew';
import { notesFor, STAFF_NOTES } from './notes.ts';
import { ROLE_NAME } from '../staff/menu.ts';

test('what is new notes are well formed', () => { assert.deepEqual(checkNotes(STAFF_NOTES), []); });
test('each role reads its own notes and nobody else\u2019s', () => {
  for (const role of Object.keys(ROLE_NAME)) assert.ok(notesFor(role).some((n) => n.roles?.length === 1) && notesFor(role).every((n) => !n.roles || (n.roles as string[]).includes(role)), role);
});
