import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { validateMenu } from '@almash/kit/site-menu/rules';
import type { MenuItem } from '@almash/kit/site-menu';
import { MENU } from './menu.ts';

const flat = (l: MenuItem[]): MenuItem[] => l.flatMap((i) => [i, ...flat(i.children ?? [])]);

test('the menu passes the kit rules', () => assert.deepEqual(validateMenu(MENU), []));
test('every menu link has a page', () => {
  for (const i of flat(MENU)) assert.ok(['page.tsx', '[[...path]]/page.tsx'].some((f) => existsSync(new URL(`../../app/(site)${i.href}/${f}`, import.meta.url))), `${i.href} has no page`);
});
