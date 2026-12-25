// The made-up people of the test stack (tests/browser/stack.mjs), signed in the way the app signs in: for the walk in a browser
// (walk.mjs) and for the app on a Simulator (../sim/demo.mjs).
import { createHash, randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { join } from 'node:path';

export const ROLES = ['support', 'trust_safety', 'finance', 'marketing'];
/** `s` is tests/browser/.state.json. DATABASE_URL is the test stack's own throwaway database. */
export async function people(root, s, browser) {
  const sql = createRequire(join(root, 'package.json'))('postgres')(process.env.DATABASE_URL, { max: 1, onnotice: () => {} });
  const api = async (path, body, token) => (await fetch(`${s.base}/api/m/v1${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) })).json();
  /** The app's own staff sign-in, in a browser: start, the hub's pages, back with a code, exchange. */
  async function staffToken() {
    const { data } = await api('/auth/staff/start', {});
    const c = await browser.newContext(), p = await c.newPage();
    let back = '';
    p.on('request', (r) => { if (r.url().includes('/app/staff-callback?')) back = r.url(); });
    await p.goto(data.url); await p.getByRole('button', { name: 'Continue to the app' }).click();
    await p.waitForURL(/staff-callback/).catch(() => {});
    await c.close();
    const r = await api('/auth/staff/exchange', { code: new URL(back).searchParams.get('code'), verifier: data.verifier });
    return r.data.token;
  }
  const tokens = { guest: null };
  for (const who of ['lister', 'renter', 'fresh']) {
    tokens[who] = randomBytes(32).toString('base64url');
    await sql`select app.api('session_create', ${sql.json({ account_id: s[who].id, token_hash: createHash('sha256').update(tokens[who]).digest('hex') })})`;
  }
  async function investorToken() {
    const email = 'ina-walk@example.test', link = randomBytes(32).toString('base64url'), [{ id: staff }] = await sql`select id from app.staff where role = 'admin' limit 1`;
    await sql`select app.investor('investor_save', ${sql.json({ staff, name: 'Ina Investor', email })})`;
    await sql`select app.investor('sign_in_request', ${sql.json({ email, link_sha256: createHash('sha256').update(link).digest('hex'), subject: 's', html: 'h', text: 't' })})`;
    return (await api(`/v/investor/in/${link}?act=use`, {})).data?.session;
  }
  return { sql, tokens, staffToken, investorToken };
}
