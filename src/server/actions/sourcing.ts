'use server';
import { revalidatePath } from 'next/cache';
import { api, said } from '@/lib/db/repo';
import { forgetGood } from '@/lib/last-good';
import { currentAccount, withinLimit } from '@/server/account';
import { sendAll } from '@/server/mail';
import { appCall } from '@/server/app-context';
import { human } from '@/server/human';
import { toE164 } from '@/lib/format';
import { pickupPassed } from '@/lib/dates';
import { PASSED } from '@/features/item/words';
import { PHOTOS_OFF } from '@/features/sourcing/words';
import type { Result } from '@/features/forms/Form';

// REQ-105: a renter requests an item of a rental business, the business answers from its leads page, and a business claims
// (or removes) its free account from the link in its email. The database decides; these pass verified ids and send the notices.
type Notices = Array<{ code: string; to: string[]; data: Record<string, unknown> }>;
const str = (fd: FormData, k: string, max = 200) => String(fd.get(k) ?? '').trim().slice(0, max);

// a ticked box of the website, or a switch of the app
const ticked = (fd: FormData, k: string) => ['1', 'on', 'true'].includes(str(fd, k, 5));
export async function askItem(fd: FormData): Promise<Result> {
  const item = str(fd, 'item_id', 40);
  if (str(fd, 'website')) return { ok: true, go: `/request/${item}?sent=1` };
  const a = await currentAccount();
  if (!a) {
    // no robot check in the app: there a member sends, and the sign-in proves the address
    if (appCall()) return { ok: true, go: `/sign-in?next=${encodeURIComponent(`/request/${item}`)}` };
    if (!(await human(fd))) return { ok: false, message: 'Please confirm you are not a robot and try again.' };
  }
  if (!(await withinLimit('item-ask', a ? 10 : 5, '1 hour', a?.id))) return { ok: false, message: 'That is a lot of requests. Wait a while and try again.' };
  const start = str(fd, 'start', 10), end = str(fd, 'end', 10), phone = toE164(str(fd, 'phone', 24)), handover = str(fd, 'handover', 10) === 'delivery' ? 'delivery' : 'pickup';
  const missing = [...(start ? [] : ['First day']), ...(end ? [] : ['Last day']), ...(a || str(fd, 'first') ? [] : ['First name']), ...(a || str(fd, 'last') ? [] : ['Last name']), ...(a || str(fd, 'email') ? [] : ['Email']),
    ...(phone ? [] : ['Phone']), ...(handover === 'delivery' && !str(fd, 'address', 300) ? ['Delivery address'] : []), ...(ticked(fd, 'agree') ? [] : ['I agree to the terms'])];
  if (missing.length) return { ok: false, missing };
  if (pickupPassed(start, str(fd, 'time_from', 5))) return { ok: false, message: PASSED };
  try {
    const r = await api<{ id: string; notices: Notices }>('item_ask_create', { ...(a ? { account_id: a.id } : { first: str(fd, 'first', 40), last: str(fd, 'last', 40), email: str(fd, 'email'), marketing: ticked(fd, 'marketing') }),
      item_id: item, pick: str(fd, 'pick', 20), start, end, phone, handover, address: str(fd, 'address', 300), time_from: str(fd, 'time_from', 5), time_to: str(fd, 'time_to', 5), quantity: str(fd, 'quantity', 3).replace(/\D/g, ''), heard: str(fd, 'heard', 40), message: str(fd, 'message', 2000) });
    await sendAll(r.notices);
    return { ok: true, go: `/request/${item}?sent=1` };
  } catch (e) { return { ok: false, message: said(e) }; }
}

export async function answerLead(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  try {
    const r = await api<{ status: string; notices: Notices; check?: string }>('item_ask_answer', { account_id: a.id, id: str(fd, 'id', 40), action: str(fd, 'action', 10), note: str(fd, 'note', 2000), price: str(fd, 'price', 20), start: str(fd, 'start', 10), end: str(fd, 'end', 10) });
    if (r.check) return { ok: false, message: r.check };
    await sendAll(r.notices);
    return { ok: true, message: r.status === 'answered' ? 'Sent. The renter has your yes, and everyone else is told it is taken.' : r.status === 'talking' ? 'Sent. The renter says yes or no to your offer.' : 'Done. The renter gets another option.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}

/** The renter answers a shop's price or days. */
export async function decideOffer(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  try {
    const r = await api<{ status: string; notices: Notices }>('item_ask_decide', { account_id: a.id, id: str(fd, 'id', 40), accept: fd.get('accept') === 'true' });
    await sendAll(r.notices);
    return { ok: true, message: r.status === 'answered' ? 'Done. The shop has your yes.' : 'Done. We look for another one.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
const SAID: Record<string, string> = { stop: 'Done. We keep to this item.', cancel: 'Cancelled.', price_yes: 'Request sent.', price_no: 'Done.' };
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
