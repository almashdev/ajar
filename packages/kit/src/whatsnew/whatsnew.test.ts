import test from 'node:test';
import assert from 'node:assert/strict';
import { checkNotes, pickRelease, prettyDate, type ReleaseNote } from './notes.ts';

const n = (release: string, date: string): ReleaseNote => ({ release, date, summary: 'Faster pages.', items: ['One thing'] });

test('the newest release by date opens once, and not again after it was seen', () => {
  const notes = [n('r1', '2026-11-01'), n('r3', '2026-12-05'), n('r2', '2026-11-20')];
  assert.deepEqual(pickRelease(notes, []), { latest: notes[1], autoOpen: true });
  assert.equal(pickRelease(notes, ['r3'])!.autoOpen, false);
  assert.equal(pickRelease(notes, ['r1', 'r2'])!.autoOpen, true);
  assert.equal(pickRelease([], []), null);
});
test('two notes on one day: the higher id is newer', () => {
  assert.equal(pickRelease([n('r2', '2026-12-05'), n('r3', '2026-12-05')], [])!.latest.release, 'r3');
});
test('checkNotes accepts a good list and names every problem', () => {
  assert.deepEqual(checkNotes([n('r1', '2026-11-01')]), []);
  const bad = checkNotes([n('R 1', '11/01'), { release: 'r2', date: '2026-11-01', summary: ' ', items: [] }, n('r2', '2026-11-02'), { release: 'r4', date: '2026-11-01', summary: `a ${String.fromCharCode(0x2014)} b`, items: ['x'] }]);
  assert.equal(bad.length, 6);
});
test('prettyDate', () => { assert.equal(prettyDate('2026-12-05'), 'December 5, 2026'); assert.equal(prettyDate('soon'), 'soon'); });
