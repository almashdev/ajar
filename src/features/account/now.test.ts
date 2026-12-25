import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeChecks, needsNow, type Req } from './now.ts';
import { accountNav, currentItem } from './nav.ts';

const r = (o: Partial<Req>): Req => ({ id: 'x', number: 'AJ-1', status: 'new', start_date: '2027-01-05', end_date: '2027-01-06', subtotal_cents: 3600, currency: 'CAD', title: 'Ladder', other_first: 'Ravi', ...o });
const TODAY = '2027-01-04';

test('each side sees its own next step, an overdue return first', () => {
  const now = needsNow([r({ id: 'a' }), r({ id: 'b', status: 'active', start_date: '2027-01-01', end_date: '2027-01-03' })], [r({ id: 'c', status: 'accepted', other_first: 'Lena' })], TODAY);
  assert.deepEqual(now.map((n) => n.id), ['b', 'a', 'c']);
  assert.match(now[0]!.title, /Return overdue: Ravi/);
  assert.equal(now[2]!.action, 'Sign and pay');
});
test('waiting, finished and far-off rentals need nothing', () => {
  assert.deepEqual(needsNow([r({ status: 'accepted' }), r({ status: 'closed' }), r({ status: 'confirmed', start_date: '2027-02-01' })], [r({ status: 'new' }), r({ status: 'declined' })], TODAY), []);
});
test('the phone number is asked for once, and what blocks comes first', () => {
  const c = (code: string, level: 'block' | 'warn', body: string) => ({ code, level, title: code, body, fix_url: '/', fix_label: 'Fix' });
  assert.deepEqual(mergeChecks([c('phone', 'warn', 'x'), c('address_region', 'warn', 'y'), c('lister_fields', 'block', 'Still needed: Mobile number.')]).map((x) => x.code), ['lister_fields', 'address_region']);
  assert.deepEqual(mergeChecks([c('phone', 'warn', 'x'), c('lister_fields', 'block', 'Still needed: Pickup days.')]).map((x) => x.code), ['lister_fields', 'phone']);
});
test('a phone number that is on the account is not asked for again by the lister form check', () => {
  const c = (body: string) => ({ code: 'lister_fields', level: 'block' as const, title: 't', body, fix_url: '/', fix_label: 'Fix' });
  assert.deepEqual(mergeChecks([c('Still needed: Mobile number. Your rental agreements use these details.')]), []);
  assert.equal(mergeChecks([c('Still needed: Mobile number, Business name. Your rental agreements use these details.')])[0]!.body, 'Still needed: Business name. Your rental agreements use these details.');
});
test('a renter sees no lister tools, and a page finds its menu entry', () => {
  const lend = (s: 'none' | 'approved') => accountNav(s).find((g) => g.title === 'Lending')!.items.map((x) => x.href);
  assert.deepEqual(lend('none'), ['/become-a-lister']);
  assert.ok(lend('approved').includes('/account/checklists'));
  assert.ok(!accountNav('none').flatMap((g) => g.items).some((x) => x.href === '/account/payouts'));
  assert.equal(currentItem(accountNav('approved'), '/account/company/join')?.label, 'Business account');
  assert.equal(currentItem(accountNav('approved'), '/account'), null);
});
