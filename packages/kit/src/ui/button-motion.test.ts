import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { magnet } from './button-motion-math.ts';

test('magnet: centre is still, edges lean at most 3 and 2 px, a bad size is still', () => {
  assert.deepEqual(magnet(50, 20, 100, 40), { x: 0, y: 0 });
  assert.deepEqual(magnet(0, 0, 100, 40), { x: -3, y: -2 });
  assert.deepEqual(magnet(100, 40, 100, 40), { x: 3, y: 2 });
  assert.deepEqual(magnet(900, -900, 100, 40), { x: 3, y: -2 }, 'a pointer outside the box is clamped');
  assert.deepEqual(magnet(5, 5, 0, 0), { x: 0, y: 0 });
});

test('css: every rule sits behind full motion and the pause control; hover and pointer rules only for fine pointers', () => {
  const css = readFileSync(new URL('./button-motion.css', import.meta.url), 'utf8');
  const rules = css.split('\n').filter((l) => /^\s*html:/.test(l));
  assert.ok(rules.length >= 8);
  for (const r of rules) assert.match(r, /^\s*html:not\(\[data-motion="reduced"\]\)/);
  const fine = css.slice(css.indexOf('(hover: hover)'), css.indexOf('@media (prefers-reduced-motion: no-preference) {'));
  assert.match(fine, /::before/); assert.match(fine, /--mag-x/); assert.match(fine, /background-size/);
  assert.ok(!/ \.btn--primary[^{]*:active/.test(fine), 'the press is not a fine-pointer rule');
  assert.ok(!/[\u2013\u2014]/.test(css), 'no long dashes');
});

test('css: the switch is plain under reduced motion and uses tokens, not hex', () => {
  const css = readFileSync(new URL('./button-motion.css', import.meta.url), 'utf8');
  const sw = css.slice(css.indexOf('the toggle reel'));
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(sw));
  const motion = sw.slice(sw.indexOf('@media (prefers-reduced-motion: no-preference)'));
  assert.ok(!/transition/.test(sw.slice(0, sw.indexOf('@media (prefers-reduced-motion: no-preference)'))), 'transitions only inside full motion');
  for (const l of motion.split('\n').filter((x) => /^\s*html:/.test(x))) assert.match(l, /html:not\(\[data-motion="reduced"\]\)/);
});
