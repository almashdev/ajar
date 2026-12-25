import assert from 'node:assert/strict';
import { test } from 'node:test';
import { apart, groupPins, middle, PIN } from './pins.ts';

const at = (lat: number, lng: number, id = `${lat},${lng}`) => ({ id, lat, lng });

test('a price pin on a shop pin becomes one pin that holds both', () => {
  const shop = at(43.6532, -79.3832, 'shop'), item = at(43.6532, -79.3833, 'item');
  assert.deepEqual(groupPins([shop, item], 10).map((p) => p.at.map((x) => x.id)), [['shop', 'item']]);
});

test('no two pins ever lie on each other, and nothing is lost', () => {
  let n = 7; const r = () => (n = (n * 16807) % 2147483647) / 2147483647;
  const list = Array.from({ length: 160 }, (_, i) => at(43.6 + r() * 0.4, -79.6 + r() * 0.6, `p${i}`));
  for (let z = 5; z <= 16; z++) {
    const pins = groupPins(list, z);
    assert.equal(new Set(pins.flatMap((p) => p.at.map((x) => x.id))).size, list.length);
    pins.forEach((a, i) => pins.slice(i + 1).forEach((b) => assert.ok(Math.abs(a.x - b.x) >= PIN.w || Math.abs(a.y - b.y) >= PIN.h)));
  }
});

test('zooming in is offered only when it parts them: the listings of one town stand at the same point', () => {
  assert.equal(apart([at(43.65, -79.38), at(43.66, -79.39)], 10), true);
  assert.equal(apart([at(43.65, -79.38, 'a'), at(43.65, -79.38, 'b')], 10), false);
  assert.equal(apart([at(43.65, -79.38), at(43.66, -79.39)], 16), false);
  assert.deepEqual(middle([at(43, -80), at(45, -78), at(43.5, -79)]), { lat: 44, lng: -79 });
});
