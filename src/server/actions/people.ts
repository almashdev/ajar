'use server';
import { headers } from 'next/headers';
import { completeSignature, createSignRequest } from '@almash/kit/src/esign/flow.ts';
import { signatureCheck } from '@almash/kit/src/esign/content.ts';
import { randomToken, sha256 } from '@almash/kit/src/auth/crypto.ts';
import { normaliseEmail } from '@almash/kit/src/track/leads.ts';
import { esign } from '@/integrations/esign';
import { verifyPassword } from '@/lib/auth/password';
import { api, said } from '@/lib/db/repo';
import { clientIp, foldIdentity, signupEmailProblem } from '@/lib/identity';
import { currentAccount, withinLimit } from '@/server/account';
import { sendAll, sendEmail, type Notice } from '@/server/mail';
import type { TermsBegin } from '@/server/program-terms';
import { asStaff, currentStaff } from '@/server/staff';
import type { Result } from '@/features/forms/Form';

// A member's sign-in addresses, joined accounts, documents and program terms (0293). An Admin who acts as the member, or only looks,
// can do none of it: the pages do not offer it and the database refuses it.
const str = (fd: FormData, k: string, max = 300) => String(fd.get(k) ?? '').trim().slice(0, max);
const SIGN_IN: Result = { ok: false, message: 'Sign in to continue.' };
const NOT_FOR_YOU: Result = { ok: false, message: 'Only the member can do this.' };
async function me() { const a = await currentAccount(); return !a ? SIGN_IN : a.acting ? NOT_FOR_YOU : a; }

/** Another address: a link goes to it. The answer is the same whether or not the address has an account. */
export async function emailAsk(fd: FormData): Promise<Result> {
  const a = await me();
  if (!('id' in a)) return a;
  const email = normaliseEmail(foldIdentity(fd.get('email')));
  if (!email) return { ok: false, message: 'Enter a valid email address.' };
  const bad = signupEmailProblem(email);
  if (bad) return { ok: false, message: bad };
  if (!(await withinLimit('email-ask', 5, '1 hour', a.id)) || !(await withinLimit('link-email', 3, '15 minutes', email))) return { ok: false, message: 'Too many tries. Wait a while and try again.' };
  const mine = await api<{ password_hash: string | null } | null>('account_lookup', { email: a.email });
  if (mine?.password_hash && !(await verifyPassword(String(fd.get('password') ?? ''), mine.password_hash))) return { ok: false, message: 'That password is not right. Enter the password of this account.' };
  const token = randomToken(32);
  try {
    const r = await api<{ email: string; first: string }>('email_ask', { account_id: a.id, email, token_hash: sha256(token) });
    if (!(await sendEmail('account_email_confirm', r.email, { first: r.first, main: a.email, token }))) return { ok: false, message: 'We cannot send an email to that address. Use another one.' };
    return { ok: true, message: `We sent a link to ${r.email}. Open it in this browser within an hour. Nothing changes until you do.` };
  } catch (e) { return { ok: false, message: said(e) }; }
}
/** The answer on the page of that link: sign in with it from now on, keep it as a second one, or join the account behind it. */
export async function emailUse(fd: FormData): Promise<Result> {
  const a = await me();
  if (!('id' in a)) return a;
  if (!(await withinLimit('token', 20, '15 minutes'))) return { ok: false, message: 'Too many tries. Wait a few minutes.' };
  const how = str(fd, 'how', 10);
  try {
    const r = await api<{ notices: Notice[] }>('email_use', { account_id: a.id, token_hash: sha256(str(fd, 'token')), how });
    await sendAll(r.notices);
    return { ok: true, message: how === 'join' ? 'The two accounts are one now.' : how === 'main' ? 'You sign in with the new address from now on.' : 'You can sign in with both addresses now.', go: '/account/emails' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
export async function emailRemove(fd: FormData): Promise<Result> {
  const a = await me();
  if (!('id' in a)) return a;
  try { await api('email_remove', { account_id: a.id, email: str(fd, 'email') }); return { ok: true, message: 'Removed. It no longer signs in to this account.' }; }
  catch (e) { return { ok: false, message: said(e) }; }
}
export async function listerDocWithdraw(fd: FormData): Promise<Result> {
  const a = await me();
  if (!('id' in a)) return a;
  try { await api('lister_document_withdraw', { account_id: a.id, id: str(fd, 'id', 36) }); return { ok: true, message: 'Taken back. The file is deleted.' }; }
  catch (e) { return { ok: false, message: said(e) }; }
}
/** The program terms, signed the way rental terms are: the signature is accepted only for the text that was on the page. */
export async function signProgramTerms(fd: FormData): Promise<Result> {
  const a = await me();
  if (!('id' in a)) return a;
  if (!(await withinLimit('sign', 20, '1 hour', a.id))) return { ok: false, message: 'Too many tries. Wait a while.' };
  const name = str(fd, 'signed_name'), consent = ['on', 'true'].includes(str(fd, 'consent')), shown = str(fd, 'content_sha256');
  const missing = [...(name ? [] : ['Your full name']), ...(consent ? [] : ['The box to sign electronically'])];
  if (missing.length) return { ok: false, missing };
  try {
    const t = await api<TermsBegin>('program_terms_begin', { account_id: a.id });
    if (t.state === 'signed') return { ok: true, go: '/account/lister-terms' };
    const check = signatureCheck({ method: 'typed', signedName: name, signerName: t.signer_name, consent });
    if (!check.ok) return { ok: false, message: check.message };
    const db = await esign();
    const r = await createSignRequest(db, { kind: 'lister_terms', subject: t.subject, partyId: t.party_id, signerName: t.signer_name, signerEmail: t.signer_email, fields: t.fields, expiresIn: '1 day' });
    if (r.contentSha256 !== shown) return { ok: false, message: 'The terms changed while the page was open. Read them again and sign.', go: '/account/lister-terms' };
    const h = await headers(), ip = clientIp(h);
    const done = await completeSignature(db, r.token, { signer_name: t.signer_name }, { method: 'typed', signedName: name, consent, contentSha256: shown, ip: ip === 'unknown' ? null : ip, userAgent: h.get('user-agent')?.slice(0, 300) ?? null });
    return done.ok ? { ok: true, message: 'Signed. Your copy is ready in about a minute.', go: '/account/lister-terms' } : { ok: false, message: done.message };
  } catch (e) { return { ok: false, message: said(e, 'The terms could not be signed. Try again in a moment.') }; }
}
/** An Admin looks at the other account before a join. The address stays out of the page's own address. */
export async function accountJoinLook(fd: FormData): Promise<Result> {
  const s = await currentStaff();
  if (!s || s.role !== 'admin') return { ok: false, message: 'Only an Admin can join accounts.' };
  const id = str(fd, 'id', 36);
  try {
    const r = await asStaff<{ found: boolean; id?: string }>('admin_read', 'account_join_look', { id, other: str(fd, 'other') });
    return !r.found || r.id === id ? { ok: false, message: 'No other account has that address.' } : { ok: true, go: `/staff/accounts/${id}?join=${r.id}` };
  } catch (e) { return { ok: false, message: said(e) }; }
}
