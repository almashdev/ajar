'use server';
import { api, said } from '@/lib/db/repo';
import { currentAccount, withinLimit } from '@/server/account';
import { sendEmail } from '@/server/mail';
import type { Result } from '@/features/forms/Form';

// Rent requests: send, answer (signed in or by the email link), reply, cancel. Each step emails the other side;
// neither side ever gets the other's contact details.
type Sent = { id: string; number: string; token: string; title: string; renter_email: string; renter_first: string; lister_email: string; lister_first: string; staff: string[] } & Record<string, unknown>;
type Answered = { id: string; number: string; status: string; title: string; renter_email: string; renter_first: string; note: string | null; staff: string[] } & Record<string, unknown>;

export async function sendRequest(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  const slug = String(fd.get('slug') ?? '');
  if (!a) return { ok: true, go: `/sign-in?next=${encodeURIComponent(`/listing/${slug}`)}` };
  if (!(await withinLimit('request', 10, '1 hour', a.id))) return { ok: false, message: 'That is a lot of requests. Wait a while and try again.' };
  const start = String(fd.get('start') ?? ''), end = String(fd.get('end') ?? '');
  const missing = [...(start ? [] : ['First day']), ...(end ? [] : ['Last day'])];
  if (missing.length) return { ok: false, missing };
  try {
    const r = await api<Sent>('request_create', { slug, account_id: a.id, start, end, message: String(fd.get('message') ?? '').slice(0, 2000) });
    await Promise.all([sendEmail('rent_request_received', r.renter_email, r), sendEmail('lister_rent_request_new', r.lister_email, r), sendEmail('staff_rent_request_new', r.staff, r)]);
    return { ok: true, go: `/account/requests/${r.id}?sent=1` };
  } catch (e) { return { ok: false, message: said(e) }; }
}
async function afterAnswer(r: Answered) {
  if (r.status === 'accepted') await Promise.all([sendEmail('rent_request_accepted', r.renter_email, r), sendEmail('staff_request_accepted', r.staff, r)]);
  else if (r.status === 'declined') await sendEmail('rent_request_declined', r.renter_email, r);
  else await sendEmail('renter_request_needs_info', r.renter_email, r);
}
export async function answerRequest(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  try { await afterAnswer(await api<Answered>('request_answer', { account_id: a.id, id: String(fd.get('id')), action: String(fd.get('action')), note: String(fd.get('note') ?? '') })); return { ok: true, message: 'Sent. The renter has been told.' }; }
  catch (e) { return { ok: false, message: said(e) }; }
}
export async function answerByToken(fd: FormData): Promise<Result> {
  if (!(await withinLimit('answer', 20, '1 hour'))) return { ok: false, message: 'Too many tries. Wait a while.' };
  try { await afterAnswer(await api<Answered>('request_answer_token', { token: String(fd.get('token')), action: String(fd.get('action')), note: String(fd.get('note') ?? '') })); return { ok: true, go: '/answer/done' }; }
  catch (e) { return { ok: false, message: said(e) }; }
}
export async function replyRequest(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  try {
    const r = await api<{ id: string; title: string; lister_email: string; message: string }>('request_reply', { account_id: a.id, id: String(fd.get('id')), body: String(fd.get('body') ?? '') });
    await sendEmail('lister_request_reply', r.lister_email, r);
    return { ok: true, message: 'Sent to the lister.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
export async function cancelRequest(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  try { await api('request_cancel', { account_id: a.id, id: String(fd.get('id')) }); return { ok: true, message: 'Your request is cancelled.' }; } catch (e) { return { ok: false, message: said(e) }; }
}
