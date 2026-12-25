import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';

// On the live site nothing pretend may answer: with no keys, and with a setting that asks for a stand-in, every outside
// service is the real one or off. Each adapter module is loaded and asked here, the way the site asks it.
const SRC = new URL('../../src/', import.meta.url);
const file = (u) => ['', '.ts', '.tsx', '/index.ts'].map((x) => new URL(u.href + x)).find((x) => existsSync(x) && statSync(x).isFile());
registerHooks({ resolve(spec, ctx, next) {
  if (spec === 'server-only') return { url: 'data:text/javascript,', shortCircuit: true };
  if (/^(next|react)(\/|$)/.test(spec)) return { url: 'data:text/javascript,export const headers=0,cookies=0,cache=(f)=>f,redirect=0,notFound=0,after=0,revalidatePath=0,revalidateTag=0;export default 0;', shortCircuit: true };
  const at = spec.startsWith('@/') ? file(new URL(spec.slice(2), SRC)) : spec.startsWith('.') && ctx.parentURL?.startsWith(SRC.href) ? file(new URL(spec, ctx.parentURL)) : null;
  return at ? next(at.href, ctx) : next(spec, ctx);
} });
const KEYS = ['APP_ENV', 'NODE_ENV', 'PAYMENTS_PROVIDER', 'FX_SOURCE', 'STORAGE', 'STORAGE_ENDPOINT', 'AIRWALLEX_CLIENT_ID', 'AIRWALLEX_API_KEY', 'GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_OAUTH_CLIENT_SECRET', 'FCM_SERVICE_ACCOUNT'];
const setEnv = (o) => { for (const k of KEYS) { if (o[k] === undefined) delete process.env[k]; else process.env[k] = o[k]; } };
const load = async (name, n) => import(new URL(`integrations/${name}/index.ts?${n}`, SRC).href);
const ASKS_FOR_FAKES = { PAYMENTS_PROVIDER: 'fake', FX_SOURCE: 'fake', STORAGE: 'memory' };
let n = 0;
for (const [label, vars] of Object.entries({ 'APP_ENV=production': { APP_ENV: 'production', NODE_ENV: 'production' }, 'APP_ENV forgotten': { NODE_ENV: 'production' }, 'APP_ENV misspelled': { APP_ENV: 'prod', NODE_ENV: 'production' } })) {
  for (const [how, extra] of [['no keys', {}], ['a setting asks for the stand-ins', ASKS_FOR_FAKES]]) test(`${label}, ${how}: nothing pretend`, async () => {
    setEnv({ ...vars, ...extra }); n++; delete globalThis.__ajarPayments;
    const pay = await load('payments', n);
    assert.equal(pay.payments().provider, 'off'); assert.equal(pay.paymentsReady(), false);
    assert.equal((await load('gsc', n)).gscMode(), 'off'); assert.equal((await load('gsc', n)).gscConfig().keys, null);
    assert.equal((await load('fx', n)).fxMode(), 'bank');
    assert.equal((await load('push', n)).pushSender(), null);
    assert.notEqual((await load('storage', n)).storage().constructor.name, 'MemoryStore');
  });
}
test('a test run still has its stand-ins', async () => {
  setEnv({ APP_ENV: 'test', NODE_ENV: 'production', ...ASKS_FOR_FAKES }); n++; delete globalThis.__ajarPayments;
  assert.equal((await load('payments', n)).payments().provider, 'fake'); assert.equal((await load('gsc', n)).gscMode(), 'fake'); assert.equal((await load('fx', n)).fxMode(), 'fake'); assert.equal((await load('push', n)).pushSender().name, 'fake');
  delete globalThis.__ajarPayments;
});
test('a new stand-in is added to this list on purpose', () => {
  const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : /\.ts$/.test(f) && !/\.test\./.test(f) ? [p] : []; });
  const dir = new URL('integrations', SRC).pathname;
  assert.deepEqual([...new Set(walk(dir).filter((p) => /\bfake|MemoryStore/i.test(readFileSync(p, 'utf8'))).map((p) => p.slice(dir.length + 1).split('/')[0]))].sort(), ['fx', 'gsc', 'payments', 'push', 'storage']);
  assert.match(readFileSync(new URL('../../infra/Dockerfile', import.meta.url), 'utf8'), /APP_ENV=production/);
});
