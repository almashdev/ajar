'use server';
import { when } from '@/lib/format';
import { laterAt } from '@/lib/dates';
import { api, said } from '@/lib/db/repo';
import { currentAccount, withinLimit } from '@/server/account';
import { sendAll } from '@/server/mail';
import { finishVisit, saveCheck, useLastReturn as fromLastReturn } from '@/server/handover';
import { payments } from '@/integrations/payments';
import type { Result } from '@/features/forms/Form';

type Notices = { notices: Array<{ code: string; to: string[]; data: Record<string, unknown> }> };
const SIGN_IN: Result = { ok: false, message: 'Sign in to continue.' };

// Privacy requests (YP-19): a copy of my data, or deletion. Never while a team member acts as the member.
export async function privacyAsk(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return SIGN_IN;
  if (a.acting) return { ok: false, message: 'Only the member can ask for this, not a team member acting for them.' };
  try {
    const kind = String(fd.get('kind') ?? '');
    const r = await api<Notices>('privacy_ask', { account_id: a.id, kind, note: String(fd.get('note') ?? '') });
    await sendAll(r.notices);
    return { ok: true, message: kind === 'export' ? 'Asked. We email you a download link, usually well before the 30 days are up.' : 'Asked. We email you when your account is deleted.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
export async function privacyWithdraw(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return SIGN_IN;
  try { await api('privacy_withdraw', { account_id: a.id, id: String(fd.get('id') ?? '') }); return { ok: true, message: 'Withdrawn. Nothing changes on your account.' }; } catch (e) { return { ok: false, message: said(e) }; }
}
// Members block each other (REQ-031): no requests and no messages between them, and the other one is not told.
export async function memberBlock(fd: FormData): Promise<Result> {
  const a = await currentAccount(), f = (k: string) => String(fd.get(k) ?? '').slice(0, 90);
  if (!a) return { ok: true, go: `/sign-in?next=${encodeURIComponent(f('listing') ? `/listing/${f('listing')}` : f('handle') ? `/shop/${f('handle')}` : '/account/privacy')}` };
  if (!(await withinLimit('member_block', 30, '1 hour'))) return { ok: false, message: 'Too many changes at once. Wait a while.' };
  try {
    const r = await api<{ first: string }>('member_block_set', { account_id: a.id, request_id: f('request_id'), listing: f('listing'), handle: f('handle'), undo: f('undo') });
    return { ok: true, message: f('undo') ? `${r.first} can write to you and ask to rent again.` : `Blocked. ${r.first} cannot ask to rent from you or write to you, and is not told. Undo it under My privacy.` };
  } catch (e) { return { ok: false, message: said(e) }; }
}
// Saved listings (YP-22)
export async function toggleSaved(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: true, go: `/sign-in?next=${encodeURIComponent(`/listing/${String(fd.get('slug') ?? '')}`)}` };
  try {
    const r = await api<{ saved: boolean }>('saved_toggle', { account_id: a.id, slug: String(fd.get('slug') ?? '') });
    return { ok: true, message: r.saved ? 'Saved. Find it under Saved on your account.' : 'Removed from your saved listings.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
export async function savedAlerts(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return SIGN_IN;
  try {
    const on = fd.get('on') === 'true';
    await api('saved_alerts', { account_id: a.id, on });
    return { ok: true, message: on ? 'On. We email you when a saved listing drops its price or is back to rent.' : 'Off. Your saved listings stay here.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
// Handover checks (pickup and return, by either side) and claims
export async function handoverSave(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return SIGN_IN;
  try { return await saveCheck(a, fd); } catch (e) { return { ok: false, message: said(e) }; }
}
export async function handoverFromLast(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return SIGN_IN;
  try { return await fromLastReturn(a, fd); } catch (e) { return { ok: false, message: said(e) }; }
}
export async function claimOpen(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return SIGN_IN;
  try {
    const r = await api<Notices>('claim_open', { account_id: a.id, id: String(fd.get('id') ?? ''), kind: String(fd.get('kind') ?? ''), amount: String(fd.get('amount') ?? ''), description: String(fd.get('description') ?? '') });
    await sendAll(r.notices);
    const missing = (r as Notices & { missing?: string[] }).missing ?? [];
    return { ok: true, message: missing.length ? 'Sent. Add the evidence listed on the charge below so Trust and Safety can decide.' : 'Sent. Our Trust and Safety team looks at the evidence and decides. The renter can answer.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
export async function claimAnswer(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return SIGN_IN;
  try { await api('claim_answer', { account_id: a.id, claim_id: String(fd.get('claim_id') ?? ''), note: String(fd.get('note') ?? '') }); return { ok: true, message: 'Sent to the Trust and Safety team.' }; } catch (e) { return { ok: false, message: said(e) }; }
}
export async function claimWithdraw(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return SIGN_IN;
  try { await api('claim_withdraw', { account_id: a.id, claim_id: String(fd.get('claim_id') ?? '') }); return { ok: true, message: 'Withdrawn.' }; } catch (e) { return { ok: false, message: said(e) }; }
}
export async function claimNote(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return SIGN_IN;
  try { await api('claim_evidence_add', { account_id: a.id, claim_id: String(fd.get('claim_id') ?? ''), kind: 'note', label: String(fd.get('label') ?? '') }); return { ok: true, message: 'Added to the evidence.' }; } catch (e) { return { ok: false, message: said(e) }; }
}
// Extensions: the renter asks to keep the item longer; the lister answers; the card on file is charged by the minute job
export async function extensionAsk(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return SIGN_IN;
  // cards off: no card on file is needed, the extra days are paid by e-Transfer once the lister agrees
  const cardsOff = payments().provider === 'off';
  try {
    const r = await api<Notices & { extension: { status: string; pay_by: string | null } }>('extension_ask', { account_id: a.id, id: String(fd.get('id') ?? ''), end: String(fd.get('end') ?? ''), cards: !cardsOff });
    await sendAll(r.notices);
    // agreed at once: the days are available and nobody has to be asked. Nothing is charged by itself
    if (r.extension.status === 'accepted') return { ok: true, message: `Agreed. Pay under Still to pay on this page${r.extension.pay_by ? ` by ${when(r.extension.pay_by)}` : ''} and the days are yours.`.replace('.m. and', '.m., and') };
    if (cardsOff) return { ok: true, message: 'Asked. When the lister agrees, you pay for the extra days by e-Transfer on this page.' };
    return { ok: true, message: 'Asked. The lister answers within a few hours; nothing is charged until they agree.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
export async function extensionAnswer(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return SIGN_IN;
  try {
    const r = await api<Notices & { extension: { status: string; to_pay: boolean } }>('extension_answer', { account_id: a.id, extension_id: String(fd.get('extension_id') ?? ''), accept: fd.get('accept') === 'true' });
    await sendAll(r.notices);
    return { ok: true, message: r.extension.status === 'accepted' ? r.extension.to_pay ? 'Agreed. The renter was emailed to pay for the extra days, and you both get an email when it is paid.' : 'Agreed. The renter is charged now and you both get an email.' : r.extension.status === 'cancelled' ? 'Withdrawn. Nothing was charged.' : 'Declined. The renter was told the rental ends as agreed.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
/** The lister gives a later return, free of charge. Both sides see the new time and the reminders follow it. */
export async function rentalLater(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return SIGN_IN;
  const at = laterAt(fd.get('day'), fd.get('time'));
  if (!at) return { ok: false, message: 'Choose the day and the time, for example 18:00.' };
  try {
    const r = await api<Notices & { back_by: string }>('rental_later', { account_id: a.id, id: String(fd.get('id') ?? ''), at });
    await sendAll(r.notices);
    return { ok: true, message: `Saved. It is due back by ${r.back_by.replace(/\.$/, '')}. The renter was emailed.` };
  } catch (e) { return { ok: false, message: said(e) }; }
}
/** Other days or another price on a booked rental: the other side says yes or no. */
export async function changePropose(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return SIGN_IN;
  if (a.acting) return { ok: false, message: 'Only the member can ask for this, not a team member acting for them.' };
  try {
    const r = await api<Notices & { expires_at: string }>('change_propose', { account_id: a.id, id: String(fd.get('id') ?? ''), start: String(fd.get('start') ?? ''), end: String(fd.get('end') ?? ''), price: String(fd.get('price') ?? ''), note: String(fd.get('note') ?? '') });
    await sendAll(r.notices);
    return { ok: true, message: `Asked. They have until ${when(r.expires_at)} to answer, and you get an email. Until then the rental stays as it is.` };
  } catch (e) { return { ok: false, message: said(e) }; }
}
/** Yes or no to it. The side that asked takes it back. */
export async function changeAnswer(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return SIGN_IN;
  if (a.acting) return { ok: false, message: 'Only the member can answer this, not a team member acting for them.' };
  try {
    const r = await api<Notices & { status: string }>('change_answer', { account_id: a.id, proposal_id: String(fd.get('proposal_id') ?? ''), accept: fd.get('accept') === 'true' });
    await sendAll(r.notices);
    return { ok: true, message: r.status === 'accepted' ? 'Changed. You both get an email with the new details.' : r.status === 'withdrawn' ? 'Taken back. The rental stays as it is.' : 'You said no. The rental stays as it is, and they were told.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
/** The renter reports that something went wrong while they have the item. */
export async function rentalProblem(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return SIGN_IN;
  try {
    const r = await api<Notices & { kind: string }>('rental_incident', { account_id: a.id, id: String(fd.get('id') ?? ''), kind: String(fd.get('kind') ?? ''), text: String(fd.get('text') ?? '') });
    await sendAll(r.notices);
    return { ok: true, message: `${r.kind === 'danger' ? 'If anyone is hurt or in danger, call 911 now. ' : ''}Our team has your report and calls you. Keep your phone near you.` };
  } catch (e) { return { ok: false, message: said(e) }; }
}
export async function rateRenter(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return SIGN_IN;
  try { await api('renter_review_create', { account_id: a.id, id: String(fd.get('id') ?? ''), rating: String(fd.get('rating') ?? ''), body: String(fd.get('body') ?? '') }); return { ok: true, message: 'Thanks. Both reviews show once the renter has reviewed too, or after 14 days.' }; } catch (e) { return { ok: false, message: said(e) }; }
}
// Checklists (YP-20)
export async function checklistSave(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return SIGN_IN;
  try { await api('checklist_save', { account_id: a.id, id: String(fd.get('id') ?? ''), name: String(fd.get('name') ?? ''), category_id: String(fd.get('category_id') ?? ''), items: String(fd.get('items') ?? ''), remove: fd.get('remove') === 'true' }); return { ok: true, message: 'Saved.' }; } catch (e) { return { ok: false, message: said(e) }; }
}
export async function listingChecklist(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return SIGN_IN;
  try { await api('listing_checklist_set', { account_id: a.id, listing_id: String(fd.get('listing_id') ?? ''), checklist_id: String(fd.get('checklist_id') ?? '') }); return { ok: true, message: 'Saved.' }; } catch (e) { return { ok: false, message: said(e) }; }
}

// Monthly check-in visits on long rentals (0086): the renter picks a time; the lister answers the checklist with photos.
export async function checkinPick(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return SIGN_IN;
  try {
    const r = await api<Notices>('checkin_pick', { account_id: a.id, visit: String(fd.get('visit') ?? ''), at: String(fd.get('at') ?? '') });
    await sendAll(r.notices);
    return { ok: true, message: 'Booked. You both get an email with the time.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
export async function checkinComplete(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return SIGN_IN;
  try { return await finishVisit(a, fd); } catch (e) { return { ok: false, message: said(e) }; }
}
