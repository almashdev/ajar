'use server';
import { api, said } from '@/lib/db/repo';
import { toE164 } from '@/lib/format';
import { currentAccount, visitorKey, withinLimit } from '@/server/account';
import { human } from '@/server/human';
import { sendAll, sendEmail, type Notice } from '@/server/mail';
import type { Result } from '@/features/forms/Form';

// A call with our team at a time the person chose (0290), its cancel button, and the businesses a lead finder brings.
const f = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim();
export async function bookCall(fd: FormData): Promise<Result> {
  if (f(fd, 'website')) return { ok: true, message: 'Thanks. We will reply soon.' };
  if (!(await human(fd))) return { ok: false, message: 'Please confirm you are not a robot and try again.' };
  if (!(await withinLimit('call', 5, '1 hour'))) return { ok: false, message: 'Too many bookings from here. Wait a while and try again.' };
  const a = await currentAccount(), phone = toE164(f(fd, 'phone')), missing = [...(f(fd, 'at') ? [] : ['A time']), ...(f(fd, 'name') ? [] : ['Your name']), ...(f(fd, 'email') ? [] : ['Email']), ...(phone ? [] : ['A phone number we can call'])];
  if (missing.length) return { ok: false, missing };
  try {
    const r = await api<{ id: string; lead_id: string; staff: string[]; notices: Notice[] }>('meeting_book', { at: f(fd, 'at'), name: f(fd, 'name'), email: f(fd, 'email'), phone, topic: f(fd, 'topic'), note: f(fd, 'note'), visitor: await visitorKey(), account_id: a && !a.acting ? a.id : null });
    await sendAll(r.notices);
    await sendEmail('staff_lead_new', r.staff, { id: r.lead_id, what: 'a booked call' });
    return { ok: true, go: `/book-a-call/${r.id}` };
  } catch (e) { return { ok: false, message: said(e) }; }
}
/** The number of the call is in our email only: who has it may cancel. */
export async function cancelCall(fd: FormData): Promise<Result> {
  const id = f(fd, 'id');
  if (!/^[0-9a-f-]{36}$/.test(id)) return { ok: false, message: 'That call was not found.' };
  if (!(await withinLimit('call-cancel', 20, '1 hour'))) return { ok: false, message: 'Too many tries from here. Wait a while and try again.' };
  try { await sendAll((await api<{ notices: Notice[] }>('meeting_cancel', { id })).notices); return { ok: true, message: 'Cancelled. We do not ring.' }; } catch (e) { return { ok: false, message: said(e) }; }
}
export async function bringBusiness(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Your session ended. Sign in again.' };
  if (a.acting) return { ok: false, message: 'Only the member brings a business: it earns them a fee.' };
  const phone = toE164(f(fd, 'phone')), missing = [...(f(fd, 'business') ? [] : ['Name of the business']), ...(phone ? [] : ['Their phone number']), ...(fd.get('agreed') ? [] : ['They agreed that we call'])];
  if (missing.length) return { ok: false, missing };
  try {
    const r = await api<{ id: string | null; known: boolean; staff: string[] }>('finder_bring', { account_id: a.id, business: f(fd, 'business'), phone, note: f(fd, 'note'), agreed: true });
    if (r.id) await sendEmail('staff_lead_new', r.staff, { id: r.id, what: 'a lead finder' });
    return { ok: true, message: r.known ? 'We were in contact with them already, so there is no fee for this one.' : 'Thank you. A person on our team calls them.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
