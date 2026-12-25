'use server';
import { revalidatePath } from 'next/cache';
import { api, said } from '@/lib/db/repo';
import { forgetGood } from '@/lib/last-good';
import { currentAccount, mintToken, startSession, withinLimit } from '@/server/account';
import { sendAll } from '@/server/mail';
import { PHOTOS_OFF } from '@/features/sourcing/words';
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
    return { ok: true, go: `/ask/${item}?sent=1` };
  } catch (e) { return { ok: false, message: said(e) }; }
}

export async function answerLead(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  try {
    const r = await api<{ status: string; notices: Notices }>('item_ask_answer', { account_id: a.id, id: str(fd, 'id', 40), action: str(fd, 'action', 10), note: str(fd, 'note', 2000), price: str(fd, 'price', 20), start: str(fd, 'start', 10), end: str(fd, 'end', 10) });
    await sendAll(r.notices);
    return { ok: true, message: r.status === 'answered' ? 'Sent. The renter has your yes, and everyone else is told it is taken.' : r.status === 'talking' ? 'Sent. The renter says yes or no to your offer.' : 'Done. We ask someone else for the renter.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}

/** The renter answers a shop's price or days. */
export async function decideOffer(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  try {
    const r = await api<{ status: string; notices: Notices }>('item_ask_decide', { account_id: a.id, id: str(fd, 'id', 40), accept: fd.get('accept') === 'true' });
    await sendAll(r.notices);
    return { ok: true, message: r.status === 'answered' ? 'Done. The shop has your yes.' : 'Done. We ask the next one.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
const SAID: Record<string, string> = { stop: 'Stopped. We ask nobody else; the ones we asked can still answer.', cancel: 'Cancelled.', price_yes: 'Thank you. We ask it now.', price_no: 'We stop here. The ones we asked can still answer.' };
/** The renter's own hand on a request that is passed on: stop, cancel everywhere, or the answer about a dearer item. */
export async function chainDo(fd: FormData): Promise<Result> {
  const a = await currentAccount(), act = str(fd, 'do', 20);
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  try { await api('ask_chain_do', { account_id: a.id, chain_id: str(fd, 'chain_id', 40), do: act }); return { ok: true, message: SAID[act] ?? 'Done.' }; }
  catch (e) { return { ok: false, message: said(e) }; }
}
/** An item of a claimed shop becomes a listing draft with its name, category and town filled in. */
export async function finishItem(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  try { return { ok: true, go: `/account/listings/${(await api<{ id: string }>('lead_item_start', { account_id: a.id, item_id: str(fd, 'item_id', 40) })).id}` }; }
  catch (e) { return { ok: false, message: said(e) }; }
}

/** The claim page is open in a browser (counted once for the invitation; a mail program that only fetches the link does not count). */
export async function claimSeen(token: string): Promise<void> {
  if (typeof token === 'string' && token.length < 200 && (await withinLimit('claim-seen', 30, '15 minutes'))) await api('source_claim_seen', { token }).catch(() => null);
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

const STAYS = 'Done. We will not send this address another invitation. The business has an Ajar account, so it stays: sign in to take its items down.';
export async function removeBusiness(fd: FormData): Promise<Result> {
  if (!(await withinLimit('claim', 10, '15 minutes'))) return { ok: false, message: 'Too many tries. Wait a few minutes.' };
  const token = str(fd, 'token', 200);
  try {
    const r = await api<{ stays?: boolean }>('source_opt_out', { token });
    forgetGood();
    return { ok: true, message: r.stays ? STAYS : 'Done. The business is removed from Ajar and we will not write again.', go: `/claim/${encodeURIComponent(token)}?done=${r.stays ? 'stays' : 'removed'}` };
  } catch (e) { return { ok: false, message: said(e) }; }
}

/** The photos of a shop's own website go at once, and the shop stays: from the link in its email, or from its own account. */
export async function removePhotos(fd: FormData): Promise<Result> {
  if (!(await withinLimit('claim', 10, '15 minutes'))) return { ok: false, message: 'Too many tries. Wait a few minutes.' };
  const token = str(fd, 'token', 200);
  try { await api('source_photos_off', { token }); forgetGood(); revalidatePath('/', 'layout'); return { ok: true, message: PHOTOS_OFF, go: `/claim/${encodeURIComponent(token)}?done=photos` }; }
  catch (e) { return { ok: false, message: said(e) }; }
}
export async function removeMyPhotos(): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  try { await api('source_my_photos_off', { account_id: a.id }); forgetGood(); revalidatePath('/', 'layout'); return { ok: true, message: PHOTOS_OFF }; }
  catch (e) { return { ok: false, message: said(e) }; }
}
