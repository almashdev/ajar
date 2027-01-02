'use server';
import { redirect } from 'next/navigation';
import { normaliseEmail } from '@almash/kit/src/track/leads.ts';
import { safeNext } from '@almash/kit/src/security/safe-next.ts';
import { api, said } from '@/lib/db/repo';
import { hashPassword, passwordProblem, verifyPassword } from '@/lib/auth/password';
import { toE164 } from '@/lib/format';
import { foldIdentity, signupEmailProblem } from '@/lib/identity';
import { currentAccount, endSession, mintToken, startSession, tokenHash, withinLimit } from '@/server/account';
import { storeMailBrand } from '@/server/store';
import { sendEmail } from '@/server/mail';
import { human } from '@/server/human';
import type { Result } from '@/features/forms/Form';

// Account actions: create, sign in, sign out, links, password, profile, become a lister.
const str = (fd: FormData, k: string, max = 200) => String(fd.get(k) ?? '').trim().slice(0, max);

export async function createAccount(fd: FormData): Promise<Result> {
  if (str(fd, 'website') || !(await human(fd))) return { ok: false, message: 'Please confirm you are not a robot and try again.' };
  if (!(await withinLimit('signup', 30, '1 hour'))) return { ok: false, message: 'Too many tries from here. Wait a while and try again.' };
  const email = normaliseEmail(foldIdentity(fd.get('email'))); const name = str(fd, 'name', 80); const password = String(fd.get('password') ?? '');
  const missing = [...(name ? [] : ['Your name']), ...(email ? [] : ['A valid email address'])];
  const pw = passwordProblem(password);
  if (missing.length) return { ok: false, missing };
  const bad = signupEmailProblem(email!);
  if (bad) return { ok: false, message: bad };
  if (pw) return { ok: false, message: pw };
  try {
    const { id } = await api<{ id: string }>('account_register', { email, name, password_hash: await hashPassword(password), ref: str(fd, 'ref', 20) });
    await startSession(id);
    // one confirmation email: it welcomes and verifies in one
    await sendEmail('account_created', email, { ...(await storeMailBrand()), first: name.split(' ')[0], token: await mintToken(id, 'verify', 3 * 24 * 60) });
    return { ok: true, go: safeNext(str(fd, 'next', 300), '/account?welcome=1') };
  } catch (e) { return { ok: false, message: said(e) }; }
}

export async function signIn(fd: FormData): Promise<Result> {
  const email = normaliseEmail(foldIdentity(fd.get('email'))); const password = String(fd.get('password') ?? '');
  if (!email || !password) return { ok: false, message: 'Enter your email address and password.' };
  if (!(await withinLimit('signin', 10, '5 minutes')) || !(await withinLimit('signin-email', 10, '15 minutes', email))) return { ok: false, message: 'Too many tries. Wait a few minutes, or use a sign-in link.' };
  const a = await api<{ id: string; password_hash: string | null; suspended: boolean } | null>('account_lookup', { email });
  const good = await verifyPassword(password, a?.password_hash);
  if (!a || !good) return { ok: false, message: 'That email and password do not match. Try again or reset your password.' };
  if (a.suspended) return { ok: false, message: 'This account is suspended. Contact support.' };
  try { await startSession(a.id, { tell: await storeMailBrand() }); } catch (e) { return { ok: false, message: said(e) }; }
  return { ok: true, go: safeNext(str(fd, 'next', 300), '/account') };
}

export async function signOut(): Promise<Result> { await endSession(); return { ok: true, go: '/' }; }
/** Sign out from a plain form (the app's lock screen): end the session and go home. */
export async function signOutNow(): Promise<void> { await endSession(); redirect('/'); }

/** A reset link or a sign-in link. The answer is the same whether or not the address has an account. */
export async function sendLink(fd: FormData): Promise<Result> {
  const email = normaliseEmail(foldIdentity(fd.get('email'))); const kind = fd.get('kind') === 'link' ? 'link' : 'reset';
  if (!email) return { ok: false, message: 'Enter a valid email address.' };
  if (!(await withinLimit('link', 5, '15 minutes')) || !(await withinLimit('link-email', 3, '15 minutes', email))) return { ok: false, message: 'Too many tries. Wait a few minutes.' };
  const a = await api<{ id: string; first: string; suspended: boolean } | null>('account_lookup', { email });
  if (a && !a.suspended) {
    if (kind === 'reset') await sendEmail('account_password_reset', email, { ...(await storeMailBrand()), first: a.first, token: await mintToken(a.id, 'reset', 60) });
    else await sendEmail('account_sign_in_link', email, { ...(await storeMailBrand()), first: a.first, token: await mintToken(a.id, 'link', 20) });
  }
  return { ok: true, message: 'If that address has an account, the email is on its way. Check your inbox.' };
}

export async function updatePassword(fd: FormData): Promise<Result> {
  const pw = passwordProblem(String(fd.get('password') ?? ''));
  if (pw) return { ok: false, message: pw };
  if (!(await withinLimit('password', 10, '15 minutes'))) return { ok: false, message: 'Too many tries. Wait a few minutes.' };
  try {
    const { account_id } = await api<{ account_id: string }>('token_use', { token_hash: tokenHash(str(fd, 'token', 200)), kind: 'reset' });
    await api('password_set', { account_id, password_hash: await hashPassword(String(fd.get('password'))) });
    await startSession(account_id);
    const who = await currentAccount();
    if (who) await sendEmail('account_security_notice', who.email, { ...(await storeMailBrand()), first: who.first, at: new Date().toISOString() });
    return { ok: true, go: '/account' };
  } catch (e) { return { ok: false, message: said(e) }; }
}

/** The button on the confirm page (the link alone changes nothing: mail programs open links). Signed in here as that member, the
 *  account goes on as it is; anywhere else its owner takes it over and chooses a password. */
export async function confirmEmail(fd: FormData): Promise<Result> {
  if (!(await withinLimit('token', 20, '15 minutes'))) return { ok: false, message: 'Too many tries. Wait a few minutes.' };
  const a = await currentAccount();
  try {
    const r = await api<{ account_id: string; handed_over: boolean }>('token_use', { token_hash: tokenHash(str(fd, 'token')), kind: 'verify', account_id: a && !a.acting ? a.id : null });
    if (r.handed_over) return { ok: true, go: `/update-password?token=${await mintToken(r.account_id, 'reset', 60)}` };
    return { ok: true, message: 'Your email is confirmed. You can publish listings and send rent requests now.' };
  } catch (e) { return { ok: false, message: `${said(e)} You can send a new link from your account.` }; }
}
/** The button on the sign-in link page: the link works once, then this browser is signed in. */
export async function signInByLink(fd: FormData): Promise<Result> {
  if (!(await withinLimit('token', 20, '15 minutes'))) return { ok: false, message: 'Too many tries. Wait a few minutes.' };
  try {
    const r = await api<{ account_id: string; handed_over: boolean }>('token_use', { token_hash: tokenHash(str(fd, 'token')), kind: 'link' });
    await startSession(r.account_id);
    return { ok: true, go: r.handed_over ? `/update-password?token=${await mintToken(r.account_id, 'reset', 60)}` : '/account' };
  } catch (e) { return { ok: false, message: said(e) }; }
}

export async function resendVerify(): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  if (a.verified) return { ok: true, message: 'Your email is already confirmed.' };
  if (!(await withinLimit('verify', 3, '15 minutes', a.id))) return { ok: false, message: 'We just sent one. Check your inbox, then try again in a few minutes.' };
  await sendEmail('account_created', a.email, { ...(await storeMailBrand()), first: a.first, token: await mintToken(a.id, 'verify', 3 * 24 * 60) });
  return { ok: true, message: 'Sent. Open the email and press the button.' };
}

export async function saveProfile(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  const rawPhone = str(fd, 'phone', 30); const phone = toE164(rawPhone);
  if (rawPhone && !phone) return { ok: false, message: 'Enter the mobile number with its area code, for example 416 555 0100.' };
  try { await api('profile_update', { account_id: a.id, name: str(fd, 'name', 80), phone, place_id: str(fd, 'place_id', 60) || null, bio: str(fd, 'bio', 1000), marketing_email: fd.get('marketing_email') === 'on' }); }
  catch (e) { return { ok: false, message: said(e) }; }
  return { ok: true, message: 'Saved.' };
}

export async function becomeLister(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.', go: undefined };
  const type = fd.get('type') === 'business' ? 'business' : 'individual';
  const answers: Record<string, string> = {};
  for (const [k, v] of fd.entries()) if (k.startsWith('f_') && typeof v === 'string') answers[k.slice(2)] = answers[k.slice(2)] ? `${answers[k.slice(2)]}, ${v}` : v;
  if (answers.phone) { const p = toE164(answers.phone); if (!p) return { ok: false, message: 'Enter the mobile number with its area code, for example 416 555 0100.' }; answers.phone = p; }
  try {
    const r = await api<{ status: string; staff: string[] }>('lister_apply', { account_id: a.id, type, answers });
    await sendEmail('lister_welcome', a.email, { first: a.first, status: r.status });
    if (r.status === 'pending') await sendEmail('staff_lister_ready_for_review', r.staff, {});
    return { ok: true, go: '/account?lister=1' };
  } catch (e) {
    const m = said(e);
    return m.startsWith('Missing: ') ? { ok: false, missing: m.slice(9).split(', ') } : { ok: false, message: m };
  }
}
