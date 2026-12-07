import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkNotes } from '@almash/kit/whatsnew';
import { STAFF_NOTES } from './notes.ts';

test('what is new notes are well formed', () => { assert.deepEqual(checkNotes(STAFF_NOTES), []); });
