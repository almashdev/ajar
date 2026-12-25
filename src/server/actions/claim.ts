'use server';
import { claimWords, type ClaimAnswer, type ClaimMail } from '@almash/kit/claim';
import { api, said } from '@/lib/db/repo';
import { forgetGood } from '@/lib/last-good';
import { hashPassword, passwordProblem } from '@/lib/auth/password';
import { startSession, visitorKey, withinLimit } from '@/server/account';
import { appCall } from '@/server/app-context';
import { claimCookie, claimSteps, mailLater, saveClaimDoc, setClaimCookie, STEP_HOURS } from '@/server/claim';
import { human } from '@/server/human';

// Claim a business: ask for the link, open it, the steps. The website and the app call the same functions; the app carries the
// secret of the steps itself (it has no cookies), for one day.
const W = claimWords('Ajar');
const str = (fd: FormData, k: string, max = 200) => String(fd.get(k) ?? '').trim().slice(0, max);
const TOO_MANY: ClaimAnswer = { ok: false, message: 'Too many tries. Wait a few minutes.' };

export async function claimStart(fd: FormData): Promise<ClaimAnswer> {
  if (!(await human(fd))) return { ok: false, message: 'Please confirm you are not a robot and try again.' };
  if (!(await withinLimit('claim-ask', 20, '1 hour'))) return TOO_MANY;
  try {
    const r = await api<{ key: string; send: ClaimMail | null }>('shop_claim_start', { slug: str(fd, 'slug', 90), email: str(fd, 'email'), name: str(fd, 'name', 80), rate_key: await visitorKey() });
    mailLater(r.send);
    return { ok: true, key: r.key, message: W.answer };
  } catch (e) { return { ok: false, message: said(e) }; }
}
/** From the app: its file field sends the file with the form. The website posts it to /api/claim-doc. */
export async function claimDoc(fd: FormData): Promise<ClaimAnswer> {
  if (!(await withinLimit('claim-doc', 10, '1 hour'))) return TOO_MANY;
  const f = fd.get('doc');
  if (!(f instanceof Blob) || !f.size) return { ok: false, message: 'Choose a file first.' };
  return saveClaimDoc(str(fd, 'key'), new Uint8Array(await f.arrayBuffer()));
}
export async function claimEnter(fd: FormData): Promise<ClaimAnswer> {
  if (!(await withinLimit('claim', 10, '15 minutes'))) return TOO_MANY;
  try {
    const r = await api<{ ok: boolean; check?: boolean; session?: string }>('shop_claim_enter', { token: str(fd, 'token'), hours: appCall() ? 24 : STEP_HOURS });
    if (!r.ok || !r.session) return { ok: true, message: r.check ? W.check : W.taken };
    if (appCall()) return { ok: true, go: `/claim/setup?s=${r.session}` };
    await setClaimCookie(r.session);
    return { ok: true, go: '/claim/setup' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
export async function claimAgain(fd: FormData): Promise<ClaimAnswer> {
  if (!(await withinLimit('claim-ask', 20, '1 hour'))) return TOO_MANY;
  try {
    mailLater((await api<{ send: ClaimMail | null }>('shop_claim_again', { token: str(fd, 'token'), rate_key: await visitorKey() })).send);
    return { ok: true, message: W.againDone };
  } catch (e) { return { ok: false, message: said(e) }; }
}
export async function claimStop(fd: FormData): Promise<ClaimAnswer> {
  if (!(await withinLimit('claim', 10, '15 minutes'))) return TOO_MANY;
  try { await api('shop_claim_stop', { token: str(fd, 'token') }); return { ok: true, message: W.stopped }; }
  catch (e) { return { ok: false, message: said(e) }; }
}
export async function claimSave(fd: FormData): Promise<ClaimAnswer> {
  if (!(await withinLimit('claim-step', 40, '15 minutes'))) return TOO_MANY;
  const app = appCall(), session = app ? str(fd, 'session') : await claimCookie(), step = str(fd, 'step', 20), s = await claimSteps(session);
  if (!s) return { ok: false, message: 'These steps are closed. Open the link in our email again.' };
  try {
    const p: Record<string, unknown> = { session, step };
    if (step === 'password') {
      const pass = String(fd.get('password') ?? ''), bad = passwordProblem(pass);
      if (bad) return { ok: false, message: bad };
      p.password_hash = await hashPassword(pass);
    } else if (step === 'terms') Object.assign(p, { agree: fd.get('agree') === 'on', signed: str(fd, 'signed', 80), sha256: str(fd, 'sha256') });
    else Object.assign(p, { name: str(fd, 'name', 80), business: str(fd, 'business', 120), phone: str(fd, 'phone', 40), about: str(fd, 'about', 1000) });
    const r = await api<{ done: boolean; account_id?: string; tell?: ClaimMail | null }>('shop_claim_save', p);
    if (!r.done) return { ok: true, go: app ? `/claim/setup?s=${session}` : '/claim/setup' };
    forgetGood();
    mailLater(r.tell);
    await startSession(r.account_id!);
    if (!app) await setClaimCookie(null);
    return { ok: true, go: '/account/leads?claimed=1' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
