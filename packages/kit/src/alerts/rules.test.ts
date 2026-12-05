import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collapse, feed, inQuietHours, routeAlert, todoOrder } from './rules.ts';
import type { AlertItem, AlertPrefs } from './types.ts';

const prefs = (o: Partial<AlertPrefs> = {}): AlertPrefs => ({ custom: false, quiet_on: true, quiet_from: 21 * 60, quiet_until: 8 * 60, focus_until: null, ...o });
const NIGHT = Date.UTC(2026, 10, 12, 4, 0), NOON = Date.UTC(2026, 10, 12, 17, 0);   // 23:00 and 12:00 at UTC-5
test('quiet hours wrap midnight; urgent always pushes; normal is held; digest never pushes', () => {
  assert.equal(inQuietHours(prefs(), 23 * 60), true); assert.equal(inQuietHours(prefs(), 12 * 60), false); assert.equal(inQuietHours(prefs({ quiet_on: false }), 23 * 60), false);
  assert.equal(routeAlert('urgent', prefs(), NIGHT, -300), 'push'); assert.equal(routeAlert('normal', prefs(), NIGHT, -300), 'hold'); assert.equal(routeAlert('normal', prefs(), NOON, -300), 'push'); assert.equal(routeAlert('digest', prefs(), NOON, -300), 'digest');
  assert.equal(routeAlert('normal', prefs({ focus_until: new Date(NOON + 3600_000).toISOString() }), NOON, -300), 'hold');
});
const a = (o: Partial<AlertItem>): AlertItem => ({ id: 'x', code: 'c', tier: 'normal', title: 't', body: null, url: '/', created_at: '2026-11-12T10:00:00Z', read_at: null, snoozed_until: null, group: 'g', ...o });
test('feed: urgent first, snoozed hidden, filters; collapse groups unread by kind', () => {
  const items = [a({ id: '1' }), a({ id: '2', tier: 'urgent', created_at: '2026-11-12T09:00:00Z' }), a({ id: '3', snoozed_until: '2026-11-13T00:00:00Z' }), a({ id: '4', read_at: '2026-11-12T11:00:00Z' })];
  const now = Date.parse('2026-11-12T12:00:00Z');
  assert.deepEqual(feed(items, 'all', now).map((x) => x.id), ['2', '1', '4']); assert.deepEqual(feed(items, 'unread', now).map((x) => x.id), ['2', '1']); assert.deepEqual(feed(items, 'urgent', now).map((x) => x.id), ['2']);
  assert.deepEqual(collapse(items).map((c) => c.count), [3, 1]);
});
test('to-do: overdue, then today, then the rest; done and snoozed leave', () => {
  const now = Date.parse('2026-11-12T12:00:00Z');
  const t = todoOrder([{ id: 'a', title: '', due: '2026-11-14', priority: 1, done: false }, { id: 'b', title: '', due: '2026-11-12T20:00:00Z', priority: 2, done: false }, { id: 'c', title: '', due: '2026-11-10', priority: 3, done: false }, { id: 'd', title: '', due: null, priority: 1, done: true }, { id: 'e', title: '', due: null, priority: 1, done: false, snoozedUntil: '2026-11-20T00:00:00Z' }], now);
  assert.deepEqual(t.map((x) => x.id), ['c', 'b', 'a']);
});
