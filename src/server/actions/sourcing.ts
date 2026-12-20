'use server';
import { api, said } from '@/lib/db/repo';
import { currentAccount, mintToken, startSession, withinLimit } from '@/server/account';
import { sendAll } from '@/server/mail';
import type { Result } from '@/features/forms/Form';

// REQ-105: a renter asks a rental business for an item, the business answers from its leads page, and a business claims
// (or removes) its free account from the link in its email. The database decides; these pass verified ids and send the notices.
type Notices = Array<{ code: string; to: string[]; data: Record<string, unknown> }>;
const str = (fd: FormData, k: string, max = 200) => String(fd.get(k) ?? '').trim().slice(0, max);

export async function askItem(fd: FormData): Promise<Result> {
  const item = str(fd, 'item_id', 40);
  const a = await currentAccount();
  if (!a) return { ok: true, go: `/sign-in?next=${encodeURIComponent(`/ask/${item}`)}` };
  if (!(await withinLimit('item-ask', 10, '1 hour', a.id))) return { ok: false, message: 'That is a lot of requests. Wait a while and try again.' };
  const start = str(fd, 'start', 10), end = str(fd, 'end', 10);
  const missing = [...(start ? [] : ['First day']), ...(end ? [] : ['Last day'])];
  if (missing.length) return { ok: false, missing };
  try {
    const r = await api<{ id: string; notices: Notices }>('item_ask_create', { account_id: a.id, item_id: item, start, end, message: str(fd, 'message', 2000) });
    await sendAll(r.notices);
    return { ok: true, go: '/account/leads?sent=1' };
  } catch (e) { return { ok: false, message: said(e) }; }
}

export async function answerLead(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  try {
    const r = await api<{ status: string; notices: Notices }>('item_ask_answer', { account_id: a.id, id: str(fd, 'id', 40), action: fd.get('action') === 'no' ? 'no' : 'yes', note: str(fd, 'note', 2000) });
    await sendAll(r.notices);
    return { ok: true, message: r.status === 'answered' ? 'Sent. The renter has your answer.' : 'Done. The renter is offered another item.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}

/** Claim: the email that carried the link is confirmed, then the business chooses a password. */
export async function claimBusiness(fd: FormData): Promise<Result> {
  if (!(await withinLimit('claim', 10, '15 minutes'))) return { ok: false, message: 'Too many tries. Wait a few minutes.' };
  try {
    const { account_id } = await api<{ account_id: string }>('source_claim', { token: str(fd, 'token', 200) });
    await startSession(account_id);
    return { ok: true, go: `/update-password?token=${await mintToken(account_id, 'reset', 60)}` };
  } catch (e) { return { ok: false, message: said(e) }; }
}

export async function removeBusiness(fd: FormData): Promise<Result> {
  if (!(await withinLimit('claim', 10, '15 minutes'))) return { ok: false, message: 'Too many tries. Wait a few minutes.' };
  try { await api('source_opt_out', { token: str(fd, 'token', 200) }); }
  catch (e) { return { ok: false, message: said(e) }; }
  return { ok: true, message: 'Done. The business is removed from Ajar and we will not write again.' };
}
