import test from 'node:test';
import assert from 'node:assert/strict';
import { pickedHref, readPick } from './words.ts';

test('the address of a pick keeps only what makes sense (REQ-053)', () => {
  assert.deepEqual(readPick({ kind: 'party_tent', start: '2027-02-01', end: '2027-02-03' }, '2027-01-01'), { kind: 'party_tent', start: '2027-02-01', end: '2027-02-03' });
  assert.deepEqual(readPick({ kind: 'Drill;--', start: '2026-02-01' }, '2027-01-01'), { kind: '', start: '', end: '' });
  assert.deepEqual(readPick({ kind: 'drill', start: '2027-02-01' }, '2027-01-01'), { kind: 'drill', start: '2027-02-01', end: '2027-02-01' });
  assert.equal(pickedHref('/request/x1', { kind: 'drill', start: '2027-02-01', end: '2027-02-03' }), '/request/x1?pick=drill&start=2027-02-01&end=2027-02-03');
});
