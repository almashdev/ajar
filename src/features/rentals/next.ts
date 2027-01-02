// The rental's track and the one next step, for the side that is looking. Pure, so every status is covered by a test.
import { endSentence } from '../../lib/format.ts';
export type Side = 'renter' | 'lister';
export interface Next { mine: boolean; title: string; body: string; to?: string; label?: string }
export const TRACK = ['Asked', 'Agreed', 'Paid', 'Picked up', 'Returned', 'Done'] as const;
/** An offer whose time to answer is over, or a rental never paid whose days are over: both have ended. */
export const isOver = (status: string, offerUntil: string | null | undefined, end: string, today: string): boolean => (status === 'offered' ? !!offerUntil && Date.parse(offerUntil) < Date.now() : status === 'accepted' && end < today);
const AT: Record<string, number> = { new: 1, needs_info: 1, offered: 1, accepted: 2, confirmed: 3, active: 4, returned: 5, closed: 6 };
/** How many steps of the track are behind this status; null when the request ended early. */
export const trackAt = (status: string): number | null => AT[status] ?? null;

/** What the renter's ID check asks for: a first one, the wait for our answer, or one that is valid until the rental ends. */
export const idStep = (id: { on: boolean; ok: boolean; short?: unknown; current: { status: string } | null } | null | undefined): 'do' | 'wait' | 'short' | null =>
  !id?.on || (id.ok && !id.short) ? null : id.current?.status === 'pending' ? 'wait' : id.short ? 'short' : 'do';
export function nextStep(side: Side, status: string, x: { other: string; ends: string; total: string; reviewed: boolean; /** the renter's ID check, when paying needs one */ id?: 'do' | 'wait' | 'short' | null; /** the deposit waits for the renter */ deposit?: boolean; /** something is still to pay on a booked rental; the list below the card says how much */ owed?: boolean; /** the renter reported an e-Transfer */ sent?: boolean; /** the days are over or the offer ran out */ past?: boolean }): Next | null {
  const o = x.other, wait = (title: string, body: string): Next => ({ mine: false, title, body }), you = (title: string, body: string, to?: string, label?: string): Next => ({ mine: true, title, body, to, label });
  if (side === 'lister') switch (status) {
    case 'new': return you(`${o} is waiting for your answer`, 'Say yes, offer other days or another price, or ask a question.', '#answer', 'Answer now');
    case 'needs_info': return wait(`Waiting for ${o} to reply`, 'You asked a question. You can still accept or decline below.');
    case 'offered': return wait(`Waiting for ${o}`, 'Your offer is with the renter.');
    case 'accepted': return wait(`Waiting for ${o} to pay`, 'Accepted. The rental is confirmed as soon as the renter pays.');
    case 'confirmed': return you('Agree on the pickup, then hand it over', 'This rental is confirmed. Do the pickup check together, with photos, then mark it picked up.', '#handover', 'Go to the handover');
    case 'active': return wait('The item is out', `It is due back by ${endSentence(x.ends)} Do the return check, then mark it returned.`);
    case 'returned': return you('Look it over', 'Returned. If something is not right, open a claim before the return window ends. The review opens after that.', '#handover', 'Return check and claims');
    case 'closed': return x.reviewed ? null : you(`How was ${o}?`, 'This rental is finished. Rate the renter so other listers know.', '#review', 'Rate the renter');
    default: return null;
  }
  if (x.owed && ['confirmed', 'active', 'returned', 'closed'].includes(status)) return you('Something is still to pay', 'It is listed below, with a Pay button. We email you a receipt.', '#owed', 'See what to pay');
  switch (status) {
    case 'new': return x.id === 'do' ? { mine: false, title: `Waiting for ${o} to answer`, body: 'We email you as soon as there is an answer. Nothing is charged. While you wait, verify your ID once: you need it before you can pay.', to: '/account/id', label: 'Verify my ID' }
      : wait(`Waiting for ${o} to answer`, 'We email you as soon as there is an answer. Nothing is charged.');
    case 'needs_info': return you(`${o} asked you a question`, 'Reply in the messages so the lister can decide.', '#messages', 'Reply');
    case 'offered': if (x.past) return you('This offer has expired', 'Nobody answered it in time, so it closed. The item may still be available.', '#again', 'Ask again');
      return you(`${o} made you an offer`, 'Accept it or decline it below.', '#offer', 'See the offer');
    case 'accepted': if (x.past) return you('The days of this rental have passed', 'It was not paid in time, and nothing was charged. Choose other days.', '#again', 'Choose new days');
      if (x.sent) return wait('Your e-Transfer is on its way', 'We email you when it arrives. Then your rental is confirmed.');
      if (x.id === 'do') return you('Verify your ID, then sign and pay', `${o} said yes. It takes a minute, once; our team checks it within a few hours. Your total is ${x.total}.`, '/account/id', 'Verify my ID');
      if (x.id === 'short') return you('Add an ID that is valid longer', `${o} said yes. Your ID runs out before this rental ends, so add one that is valid until then. Your total is ${x.total}.`, '/account/id', 'Add my ID');
      if (x.id === 'wait') return wait('Your ID is being checked', `${o} said yes. You can pay ${x.total} as soon as your ID is approved; we email you.`);
      return you('Sign and pay to confirm', `Your total is ${x.total}. Your days are held once you pay.`, '#pay', 'Go to payment');
    case 'confirmed': if (x.deposit) return you('Place the deposit', 'The deposit is needed before the pickup. Try your card again or use another card.', '#deposit', 'Place the deposit');
      return you('Agree on the pickup time', 'This rental is confirmed. Write to the lister to settle when and where, and take photos at the pickup check.', '#messages', 'Write to the lister');
    case 'active': return you('Enjoy it', `Return it by ${endSentence(x.ends)} Take photos at the return check.`, '#handover', 'Return check');
    case 'returned': return wait('Returned', 'The rental closes after the return window, then the review opens.');
    case 'closed': return x.reviewed ? null : you('How was it?', 'This rental is finished. Your review helps the next renter.', '#review', 'Leave a review');
    case 'expired': return you('This offer has expired', 'Nobody answered it in time, so it closed. The item may still be available.', '#again', 'Ask again');
    case 'declined': return you('This request ended with a no', 'Nothing was charged. Other days may work.', '#again', 'Ask again');
    case 'cancelled': return you('This rental is cancelled', 'Money that comes back to you is listed below. Do you still need the item?', '#again', 'Ask again');
    default: return null;
  }
}
