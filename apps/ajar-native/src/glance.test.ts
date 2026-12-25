import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lookOf } from '@almash/kit/glance';
import { GLANCE_MIN_APP, LOOK } from '../../../src/features/mobile/glance-view.ts';
import { changesGlance, QUICK } from './quick.ts';

const text = (f: string) => readFileSync(`${import.meta.dirname}/${f}`, 'utf8') as unknown as string;
const json = (f: string) => JSON.parse(text(f)) as Record<string, never>;
// read as text: theme.ts loads React Native
const colours = (mode: string) => Object.fromEntries([...new RegExp(`${mode}: \\{([^}]+)\\}`).exec(text('theme.ts'))![1]!.matchAll(/(\w+): '([^']+)'/g)].map((m) => [m[1], m[2]])) as never;
test('the card the site starts has the colours and the version of this app', () => {
  assert.deepEqual(LOOK, lookOf({ name: 'Ajar', light: colours('light'), dark: colours('dark') }, 'ajar', 'key.fill'));
  assert.equal((json('../app.json').expo as { version: string }).version, GLANCE_MIN_APP);
});
test('every quick action opens a page of the app', () => {
  const pages = new Set(Object.keys(json('../parity.json')));
  for (const [role, list] of QUICK) for (const a of list) assert.ok(pages.has(a.path), `${role}: ${a.path}`);
});
test('an act on a rental renews the card', () => {
  assert.deepEqual([changesGlance('/account/requests/1/check?act=save'), changesGlance('/account/requests/'), changesGlance('/search')], [true, false, false]);
});
