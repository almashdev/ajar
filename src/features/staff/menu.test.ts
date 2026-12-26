import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { MENU, deskOf, menuFor, roleOpens, shutWords } from './menu.ts';
import { AREA } from './areas.ts';
import { auditWords, hasWords } from './audit.ts';

const root = new URL('../../../', import.meta.url), read = (p: string) => readFileSync(new URL(p, root), 'utf8');
const DESKS = MENU.flatMap((g) => g.desks), ROLES = ['support', 'trust_safety', 'finance', 'marketing'];
// what the database lets each role read: every app.door_role line, the newest migration last
const DOOR = new Map<string, string[]>();
for (const f of readdirSync(new URL('db/migrations/', root)).sort()) {
  const sql = read(`db/migrations/${f}`);
  if (sql.includes('app.door_role')) for (const m of sql.matchAll(/\('([a-z_]+)', '\{([a-z_,]*)\}'\)/g)) DOOR.set(m[1]!, m[2] ? m[2].split(',') : []);
}

test('every page of the portal is in the menu once, and every menu line has a page', () => {
  const pages = ['staff', 'admin'].flatMap((d) => readdirSync(new URL(`src/app/${d}/`, root), { withFileTypes: true }).filter((e) => e.isDirectory() && readdirSync(new URL(`src/app/${d}/${e.name}/`, root)).includes('page.tsx')).map((e) => `/${d}/${e.name}`));
  // the search is opened from the box at the top of the menu
  assert.deepEqual([...pages.filter((p) => p !== '/staff/search'), '/staff', '/admin'].sort(), DESKS.map((d) => d.href).sort());
  assert.equal(new Set(DESKS.map((d) => d.label)).size, DESKS.length);
});

test('a role that has the desk may read it in the database, and one that has not may not', () => {
  assert.ok(DOOR.size > 40);
  const other: Record<string, string> = { book: 'drafts', pricing: 'price_rules', fees: 'rental_rules' }, gaps: string[] = [];
  for (const d of DESKS.filter((x) => x.href.startsWith('/staff/') && x.roles)) {
    const name = d.href.slice(7).replace(/-/g, '_'), roles = DOOR.get(other[name] ?? name);
    if (roles && [...roles].sort().join() !== [...d.roles!].sort().join()) gaps.push(`${d.href}: menu ${d.roles!.join()} database ${roles.join()}`);
  }
  assert.deepEqual(gaps, []);
});

test('Admin pages are for the Admin, and a refusal says who opens the page', () => {
  for (const d of DESKS.filter((x) => x.href.startsWith('/admin'))) for (const r of ROLES) assert.equal(roleOpens(r, d.href), false, d.href);
  assert.equal(deskOf('/staff/claims/abc')?.label, 'Claims');
  assert.equal(deskOf('/admin/health')?.label, 'Site health');
  assert.equal(shutWords('/staff/wallet', 'support'), 'Wallets is for Admin and Finance. Ask an Admin if you need it.');
  assert.equal(shutWords('/staff/money', 'finance'), 'Money is turned off for you. Ask an Admin if you need it.');
  assert.ok(!menuFor('finance', (h) => AREA[h] === 'payments').some((g) => g.desks.some((d) => d.href === '/staff/money')));
});

test('the audit log has words for every action staff can take, and links to the record', () => {
  const names = [...read('src/server/actions/staff.ts').matchAll(/\b([a-z]+(?:_[a-z]+)*): '(?:ops|staff|admin)_do'/g)].map((m) => m[1]!).filter((n) => n !== 'alert_read' && n !== 'draft_close');
  assert.ok(names.length > 60);
  assert.deepEqual(names.filter((n) => !hasWords(n)), []);
  const id = '96651c4e-ed70-4f01-b34d-5189cb297c94', row = { id: 1, at: '', actor: 'Ada' };
  assert.deepEqual(auditWords({ ...row, action: 'refund.approve', subject: 'x', target: id, facts: { number: 'AJ-1', amount_cents: '32000' } }), { who: 'Ada', what: 'Approved a refund', about: 'AJ-1 · $320.00', href: `/staff/requests/${id}` });
  assert.equal(auditWords({ ...row, action: 'staff_do', subject: 'lead.assign', target: id }).href, `/staff/leads/${id}`);
  assert.equal(auditWords({ ...row, actor: 'rules', action: 'something_new', subject: null }).what, 'Something new');
});
