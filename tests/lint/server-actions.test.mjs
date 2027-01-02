import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

// Every function exported from a 'use server' file is a public address any visitor can call with any arguments. Each one
// must know who is asking (a session, a staff check) or be on the short visitor list below, which must be rate limited.
// Found Dec 24 2026: a mail helper exported from such a file let anyone send Ajar emails to any address.
const walk = (dir) => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(f) && !/\.test\./.test(f) ? [p] : []; });
const files = walk(new URL('../../src', import.meta.url).pathname).map((p) => ({ p: p.replace(/^.*\/src\//, 'src/'), text: readFileSync(p, 'utf8') })).filter((f) => /^['"]use server['"]/.test(f.text));
const WHO = /\b(currentAccount|currentStaff|requireStaff|requireAdmin|requireAccount|requireInvestorAdmin|asStaff|who|run|change|allowed|me|staffOnly)\(/;
// no session needed: signing in and out, one-time links, public prices and search
const VISITOR = new Set(['createAccount', 'signIn', 'sendLink', 'updatePassword', 'answerByToken', 'priceFor', 'handoffQuote', 'mapSearch', 'mapLoad', 'sendLead', 'bookCall', 'cancelCall', 'claimStart', 'claimDoc', 'claimEnter', 'claimAgain', 'claimStop', 'claimSave', 'removeBusiness', 'removePhotos', 'settlePayment', 'cardFormTrouble', 'etransferSent', 'wantedStop', 'shopNote', 'confirmEmail', 'signInByLink', 'claimSeen', 'payInvoice']);
const FREE = new Set(['signOut', 'signOutNow', 'showCurrency', 'endActAs', 'payWithTestCard', 'topUpAds', 'buyGiftCard', 'buyFeatured', 'startStorePlan', 'startListerPlan', 'usePlanFeatured']); // own session or cookie only, or they pass the form to a checked action
const fns = files.flatMap((f) => f.text.split(/^export async function /m).slice(1).map((x) => ({ p: f.p, name: /^\w+/.exec(x)[0], body: x })));

test('there are server actions to check', () => { assert.ok(files.length > 25 && fns.length > 100, `${files.length} files, ${fns.length} actions`); });
test('every server action checks who is asking', () => {
  assert.deepEqual(fns.filter((f) => !WHO.test(f.body) && !VISITOR.has(f.name) && !FREE.has(f.name)).map((f) => `${f.p}: ${f.name}`), []);
});
test('every action open to visitors is rate limited', () => {
  assert.deepEqual(fns.filter((f) => VISITOR.has(f.name) && !/withinLimit\(/.test(f.body)).map((f) => `${f.p}: ${f.name}`), []);
});
