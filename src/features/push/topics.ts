// Phone alerts: the topics and their words (ported in shape from the source platform's push topics; Ajar's own
// list). No imports: the card and the unit tests share it. The database holds the same lists (app.push_topics_all).
export const CUSTOMER_TOPICS = ['requests', 'offers', 'bookings', 'reminders', 'messages', 'payouts', 'money', 'listings', 'account', 'news'] as const;
export const STAFF_TOPICS = ['requests', 'leads', 'alerts', 'visitors'] as const;
const CUSTOMER: Record<string, [string, string]> = {
  requests: ['Rent requests for my items', 'Someone asks to rent something you listed.'],
  offers: ['Answers to my requests', 'A lister accepts, declines or sends an offer.'],
  bookings: ['Confirmed rentals', 'A rental is confirmed, changed or cancelled.'],
  reminders: ['Pickup and return reminders', 'The day before and the morning of a pickup or a return.'],
  messages: ['Messages', 'A new message about a request or a rental.'],
  payouts: ['Payouts', 'Money on its way to you for a finished rental.'],
  money: ['Deposits, refunds and charges', 'A payment that failed, a refund, a deposit or a claim.'],
  listings: ['My listings', 'A listing is approved, runs low or needs a change.'],
  account: ['My account', 'Security notices, ID checks and privacy requests.'],
  news: ['Saved items and rewards', 'A price drop, an item that is back, a gift card or a credit.']
};
const STAFF: Record<string, [string, string]> = {
  requests: ['Rent requests', 'A request waits for an answer or a confirmation.'],
  leads: ['New leads', 'A lead came in and nobody has taken it.'],
  alerts: ['Urgent alerts', 'Anything that cannot wait, and site health.'],
  visitors: ['Hot visitors', 'A visitor on the site is very interested right now.']
};
export function topicLabel(role: 'customer' | 'staff', t: string): { label: string; hint: string } {
  const [label, hint] = (role === 'staff' ? STAFF : CUSTOMER)[t] ?? [t, ''];
  return { label, hint };
}
/** The channel Android shows the alerts under. */
export const ANDROID_CHANNEL = { id: 'alerts', name: 'Ajar alerts', description: 'Rent requests, answers, rentals and messages', importance: 4, visibility: 1, vibration: true };
