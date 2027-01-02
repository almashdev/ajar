// Live chat topics only Ajar answers (REQ-103; kit chat instant reply). An insurance, damage or payment
// question reads a fixed answer at once, then a person replies. The lines never state a price, a promise or a contact.
import type { Escalation, Faq } from '@almash/kit/chat';

export const ESCALATE: Array<[Escalation, RegExp]> = [['insurance', /\b(insurance|insured|coverage|covered|liability)\b/i]];
export const HOLD: Partial<Record<Escalation, string>> = {
  insurance: 'Rentals can include a card hold and handover photos; the listing and checkout show yours. A team member will reply here shortly.',
  problem: 'If anyone is hurt, call 911 first. A team member will reply here shortly.',
  payment: 'We will check the payment on our side. A team member will reply here shortly.'
};

// Words that make a money question a lister's: "How much does it cost to list an item?", "Can I earn with my drill?"
const LISTER = String.raw`\b(to list|list (an?|my|items?|something|things|stuff)|listing (an?|my|items?|fees?)|(as|for|be|become) (an? )?listers?|rent(ing)? (my|out)|rent .{1,30} out|commission|(can|do|could|would|will) i (earn|make))\b`;
const MONEY = String.raw`\b(price|prices|pricing|cost|costs|how much|fees?|deposit|charge|charges|free|commission|percent|percentage|earn|make)\b`;
/** The questions the assistant answers in fixed words. One question reads one answer: the kit stays silent when two match. */
export const FAQS: Faq[] = [
  { topic: 'how', test: /\bhow (does it|do you|does ajar) work\b/, reply: () => 'You find an item, send a rent request (it is free), and the lister answers. Then you sign the rental terms, pay Ajar, pick the item up and return it. The steps are on /how-it-works.' },
  { topic: 'listing_cost', test: new RegExp(`^(?=.*${LISTER})(?=.*${MONEY})`), reply: () => 'Listing an item is free. Ajar keeps a commission only when you earn, and you set your own price. The usual rate is on /list-your-items, and your listing shows your exact rate.' },
  { topic: 'pricing', test: new RegExp(`^(?!.*${LISTER}).*\\b(price|prices|pricing|cost|how much|fees?)\\b`), reply: () => 'Each listing shows its price and deposit, and the checkout shows your total before you pay. Open the item you like at /rent to see them.' },
  { topic: 'deposit', test: new RegExp(`^(?!.*${LISTER})(?!.*\\b(price|prices|pricing|cost|how much|fees?)\\b).*\\bdeposits?\\b`), reply: () => 'Some categories carry a refundable deposit. When you pay by card it is a hold on that card, not a charge. The amount is shown on the listing before you send a request.' },
  { topic: 'cancel', test: /\b(cancel|cancellation|refund)\b/, reply: () => 'The cancellation rules are on /cancellation-policy. For a rental you already booked, ask for a person and we will help.' }
];
