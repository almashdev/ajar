import { test } from 'node:test';
import assert from 'node:assert/strict';
import { downloadName, isPdf, shownKinds, validLink, versionLine } from './library.ts';
import { investorFeed } from './feed.ts';
import { investorEmail } from './email.ts';
import { cookieFrom, documentGet, fileGet, investorCookie, linkGet, newToken, sha256Hex, signInPost, type InvestorDeps } from './portal.ts';

const brand = { name: 'Testco', origin: 'https://testco.example.test', accent: '#123456', footer: 'Testco Inc., 1 Test St' };

test('library helpers', () => {
  assert.equal(versionLine({ version: 2, updated_on: '2026-11-24' }), 'Version 2, updated November 24, 2026');
  assert.equal(isPdf(new TextEncoder().encode('%PDF-1.7')), true);
  assert.equal(isPdf(new TextEncoder().encode('<html>')), false);
  assert.equal(downloadName('Pitch deck (2026)', 3), 'Pitch-deck-2026-v3.pdf');
  assert.equal(validLink('https://example.test/deck'), true);
  assert.equal(validLink('http://example.test/deck'), false);
  const lib = { kinds: [{ key: 'a', label: 'A', items: [{ id: '1', title: 'T', kind: 'a', version: 1, file_kind: 'pdf' as const, updated_at: '', updated_on: '2026-11-24', link_url: null, archived: true }] }] };
  assert.equal(shownKinds(lib).length, 0, 'a section with only hidden items is not shown to investors');
  assert.equal(shownKinds(lib, true).length, 1);
});

test('the feed never names a sister business, a vendor, a cost or build talk', () => {
  const feed = investorFeed([
    { id: 'r3', title: 'R3: bookings', date: '2026-11-01', summary: '', points: ['Book online in a minute.', 'Cards through Stripe.', 'Fee of $25 for late returns.', 'Same as Otherbrand does.'] },
    { id: 'r48', title: 'R48 port: the app', date: null, summary: '', points: ['The **app** for iPhone and Android.', 'Schema 0076 in CI.'] },
    { id: 'r2', title: 'R2', date: '2026-10-01', summary: '', points: ['Migration 0040 only.'] }
  ], { brands: ['Otherbrand'] });
  assert.deepEqual(feed.map((f) => f.id), ['r3', 'r48'], 'dated first, then the releases not live yet; empty ones dropped');
  assert.deepEqual(feed[0]!.points, ['Book online in a minute.']);
  assert.deepEqual(feed[1]!.points, ['The app for iPhone and Android.']);
  assert.equal(feed[1]!.title, 'the app');
});

test('emails are in the business branding and carry the link', () => {
  const m = investorEmail(brand, { kind: 'document_updated', name: 'Ina Investor', title: 'Business plan', section: 'Business plan', version: 2, date: '2026-11-24', link: 'https://testco.example.test/investor/documents' });
  assert.equal(m.subject, 'New version: Business plan');
  assert.match(m.html, /#123456/);
  assert.match(m.html, /Testco investor portal/);
  assert.match(m.text, /Hello Ina,/);
  assert.match(m.text, /November 24, 2026/);
  const s = investorEmail(brand, { kind: 'sign_in', link: 'https://testco.example.test/investor/in/x' });
  assert.match(s.html, /href="https:\/\/testco\.example\.test\/investor\/in\/x"/);
  assert.doesNotMatch(s.html, /<script/i);
});

function fake(): { d: InvestorDeps; calls: Array<[string, Record<string, unknown>]> } {
  const calls: Array<[string, Record<string, unknown>]> = [];
  const d: InvestorDeps = {
    slug: 'testco', brand, fileSecret: 'x'.repeat(40),
    async call<T>(name: string, p: Record<string, unknown>): Promise<T> {
      calls.push([name, p]);
      if (name === 'sign_in_use') return { ok: true } as T;
      if (name === 'library_file') return { version_id: '00000000-0000-4000-8000-000000000001', version: 2, file_kind: 'pdf', link_url: null, title: 'Business plan' } as T;
      if (name === 'file_signed') return { title: 'Business plan', version: 2, b64: Buffer.from('%PDF-1.4').toString('base64') } as T;
      return { ok: true } as T;
    }
  };
  return { d, calls };
}

test('sign-in: the database keeps hashes only, the cookie is __Host-, HttpOnly and Secure', async () => {
  const { d, calls } = fake();
  const f = new FormData(); f.set('email', 'ina@example.test');
  const r = await signInPost(d, new Request('https://testco.example.test/investor/sign-in', { method: 'POST', body: f }));
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('location'), '/investor/sign-in?sent=1');
  const p = calls[0]![1];
  assert.match(String(p.link_sha256), /^[0-9a-f]{64}$/);
  const token = /\/investor\/in\/([A-Za-z0-9_-]{43})/.exec(String(p.text))![1]!;
  assert.equal(await sha256Hex(token), p.link_sha256, 'the emailed token is never stored, only its hash');
  const l = await linkGet(d, token);
  const c = l.headers.get('set-cookie')!;
  assert.match(c, /^__Host-testco-investor=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=1209600; Secure$/);
  assert.equal(investorCookie(d), '__Host-testco-investor');
  assert.equal((await linkGet(d, 'bad')).headers.get('location'), '/investor/sign-in?error=link');
});

test('a document opens through a 5-minute signed link, and a changed link is refused', async () => {
  const { d } = fake();
  const t = await newToken();
  const req = new Request('https://testco.example.test/investor/documents/x', { headers: { cookie: `a=b; __Host-testco-investor=${t.token}` } });
  assert.equal(cookieFrom(req, d), t.token);
  const r = await documentGet(d, req, '00000000-0000-4000-8000-000000000009');
  const to = r.headers.get('location')!;
  assert.match(to, /^\/investor\/file\/00000000-0000-4000-8000-000000000001\?exp=\d+&sig=/);
  const ok = await fileGet(d, new Request(`https://testco.example.test${to}`), '00000000-0000-4000-8000-000000000001');
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('content-type'), 'application/pdf');
  assert.equal(ok.headers.get('cache-control'), 'private, no-store');
  const bad = await fileGet(d, new Request(`https://testco.example.test${to.replace(/sig=./, 'sig=A')}`), '00000000-0000-4000-8000-000000000001');
  assert.equal(bad.status, 403);
  const other = await fileGet(d, new Request(`https://testco.example.test${to}`), '00000000-0000-4000-8000-000000000002');
  assert.equal(other.status, 403, 'a link for one version never opens another');
  assert.equal((await documentGet(d, new Request('https://testco.example.test/x'), '00000000-0000-4000-8000-000000000009')).headers.get('location'), '/investor/sign-in');
});
