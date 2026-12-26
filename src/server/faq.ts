import 'server-only';
import { boot, contentList, setting } from './site';

/** The questions and answers on /faq, filled with the fees and limits in force. The website's AI reads the same list (REQ-142). */
export async function faqItems(): Promise<Array<{ question: string; answer: string }>> {
  const [b, more] = await Promise.all([boot(), contentList('faq').catch(() => [])]);
  const items: Array<{ question: string; answer: string }> = [
    { question: 'What does Ajar cost?', answer: `Listing is free and sending a rent request is free. When a rental is paid, the renter pays a service fee of ${setting(b, 'renter_fee_percent', 10)} percent of the rental and the lister keeps the rental price less a commission of ${setting(b, 'lister_commission_percent', 10)} percent. These are the usual rates; some categories differ, and the quote shows the exact amounts first.` },
    { question: 'How do I pay?', answer: 'When the lister accepts, open the rental from your account and choose Sign and pay. You sign the rental terms and pay by card on one page, and the rental is booked at once. Your card details go straight to our payment provider.' },
    { question: 'Is there a deposit?', answer: 'Some categories carry a refundable deposit hold. When there is one, the amount is shown on the listing before you send a request.' },
    { question: 'How long does a lister have to answer?', answer: `Listers have ${setting(b, 'request_expiry_hours', 48)} hours. After that our team follows up with the lister for you.` },
    { question: 'Can I see the lister\'s phone number?', answer: 'Phone numbers and emails stay private on both sides. Messages go through the request page, and our team passes on anything urgent.' },
    { question: 'Where do I pick the item up?', answer: 'Each listing shows a pickup area, such as a city. The exact address and time are shared for a confirmed rental.' },
    { question: 'Who can list?', answer: 'Anyone with a confirmed email can become a lister, as a person or as a business. New lister profiles get a quick review by our team.' },
    { question: 'What can I list?', answer: `Things you own and can hand over safely, in ${b.categories.length} categories: ${b.categories.map((c) => c.name.toLowerCase()).join('; ')}.` },
    { question: 'How do I change or cancel a request?', answer: `Open the request from your account. Before it is confirmed nothing is charged and you can cancel at any time. A confirmed rental cancelled ${setting(b, 'cancel_full_refund_hours', 48)} hours or more before the pickup day gets a full refund; later than that, ${setting(b, 'cancel_late_refund_percent', 50)} percent of the rental price comes back, a tip or a delivery price comes back in full, and the service fee is kept.` }
  ];
  // the answers the team adds in Admin follow the fixed ones; only published answers are listed (and marked up)
  for (const x of more) if (x.body && !items.some((i) => i.question === x.title)) items.push({ question: x.title, answer: x.body });
  return items;
}
