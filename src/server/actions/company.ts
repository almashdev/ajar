'use server';
import { randomToken, sha256 } from '@almash/kit/src/auth/crypto.ts';
import { api, said } from '@/lib/db/repo';
import { currentAccount } from '@/server/account';
import { sendAll } from '@/server/mail';
import type { Result } from '@/features/forms/Form';

// Business accounts (YP-42): the company profile, its team and the shared list. The database checks who may do what
// (owners run the team and the profile, bookers rent on the invoice, viewers read); this only passes the form on.
type Notices = { notices?: Array<{ code: string; to: string[]; data: Record<string, unknown> }> };
const f = (fd: FormData, k: string, max = 300) => String(fd.get(k) ?? '').slice(0, max);
const SIGN_IN: Result = { ok: false, message: 'Sign in to continue.' };

export async function companySave(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return SIGN_IN;
  try {
    const r = await api<{ created: boolean }>('company_save', { account_id: a.id, name: f(fd, 'name', 120), legal_name: f(fd, 'legal_name', 200), tax_number: f(fd, 'tax_number', 40), address: f(fd, 'address'), billing_email: f(fd, 'billing_email', 200) });
    return { ok: true, message: r.created ? 'Sent. Our team checks it and you hear by email, usually within a business day.' : 'Saved.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}

export async function companyInvite(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return SIGN_IN;
  try {
    // the link carries the token; the database keeps only its hash
    const token = randomToken();
    const r = await api<Notices>('company_invite', { account_id: a.id, email: f(fd, 'email', 200), role: f(fd, 'role', 10), token, token_sha256: sha256(token) });
    await sendAll(r.notices);
    return { ok: true, message: 'Invite sent. It works for 14 days.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}

export async function companyJoin(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return SIGN_IN;
  try {
    const r = await api<{ company: string }>('company_join', { account_id: a.id, token_sha256: sha256(f(fd, 't', 200)) });
    return { ok: true, message: `You joined ${r.company}.`, go: '/account/company' };
  } catch (e) { return { ok: false, message: said(e) }; }
}

export async function companyMember(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return SIGN_IN;
  const action = f(fd, 'action', 20);
  try {
    await api('company_member', { account_id: a.id, member_id: f(fd, 'member_id', 40) || null, invite_id: f(fd, 'invite_id', 40) || null, action });
    return action === 'remove' && !f(fd, 'member_id') ? { ok: true, message: 'You left the business account.', go: '/account' } : { ok: true, message: 'Done.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}

export async function companyList(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return SIGN_IN;
  try {
    const r = await api<{ on: boolean }>('company_list', { account_id: a.id, listing_id: f(fd, 'listing_id', 40), on: f(fd, 'on', 5) !== 'false', note: f(fd, 'note', 200) });
    return { ok: true, message: r.on ? 'On your team\'s list.' : 'Taken off your team\'s list.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
