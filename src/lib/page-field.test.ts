import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

// REQ-112: a page address a browser sends can hold a private link's key. Every server file that takes one reads it with the kit's
// pageField or cleanBeacon, which store "private" in place of the key.
const SRC = new URL('../', import.meta.url);
const RAW = /\b(?:path|page|landing|p_path|referrer)\b\s*[:=]\s*(?:\w+\(|String\(|typeof )?\(?(?:b|body|raw|o|q)\??\.(?:path|p|page|landing|ref|referrer)\b/;
test('no server file stores a page address as the browser sent it', () => {
  const files = (readdirSync(SRC, { recursive: true }) as string[]).filter((f) => /^(app\/api|server|features\/mobile)\/.*\.ts$/.test(f) && !/test|mobile\/(staff|desks)|\/(staff|admin)\//.test(f));
  const bad = files.flatMap((f) => readFileSync(new URL(f, SRC), 'utf8').split('\n').filter((l) => RAW.test(l.replace(/pageField\([^)]*\)/g, ''))).map((l) => `${f}: ${l.trim().slice(0, 160)}`));
  assert.ok(files.length > 20);
  assert.deepEqual(bad, []);
});
