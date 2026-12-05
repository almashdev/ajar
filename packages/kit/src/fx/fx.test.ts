import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CUES, isMuted, setMuted, onMute } from './sound.ts';
import { pieces } from './confetti.ts';

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } }; };

test('every cue is short and quiet', () => {
  for (const [name, notes] of Object.entries(CUES)) {
    assert.ok(notes.length > 0, name);
    for (const [f, at, len, , gain] of notes) { assert.ok(f > 50 && f < 4000); assert.ok(at + len < 1); assert.ok(gain <= 0.2, `${name} gain`); }
  }
});
test('mute is kept in the store and announced', () => {
  const s = mem(); const seen: boolean[] = []; const off = onMute((m) => seen.push(m));
  assert.equal(isMuted(s), false);
  setMuted(true, s); assert.equal(isMuted(s), true);
  setMuted(false, s); assert.equal(isMuted(s), false);
  assert.deepEqual(seen, [true, false]); off();
});
test('confetti pieces fly upward and use every colour in turn', () => {
  const ps = pieces(6, ['a', 'b', 'c'], () => 0.5);
  assert.equal(ps.length, 6);
  assert.ok(ps.every((p) => p.vy < 0));
  assert.deepEqual(ps.map((p) => p.c), ['a', 'b', 'c', 'a', 'b', 'c']);
});

test('alert sound plays only when a known count rises', async () => {
  const { rose } = await import('./alert-sound.ts');
  assert.equal(rose(null, 3), false);
  assert.equal(rose(2, 3), true);
  assert.equal(rose(3, 3), false);
  assert.equal(rose(3, 1), false);
  assert.equal(rose(1, Number.NaN), false);
});
