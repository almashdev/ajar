// The member account's one map: the same groups on the account home, beside every inner page on a wide screen and in the
// menu on a phone. Lending tools show once the person lends; the approved-only ones when their lister profile is approved.
export interface NavItem { href: string; label: string; hint: string }
export interface NavGroup { title: string; items: NavItem[] }
export type ListerStatus = 'none' | 'pending' | 'approved' | 'rejected';
const i = (href: string, label: string, hint: string): NavItem => ({ href, label, hint });

export function accountNav(status: ListerStatus): NavGroup[] {
  const ok = status === 'approved';
  return [
    { title: 'Renting', items: [i('/account/saved', 'Saved', 'Listings you kept'), i('/account/quotes', 'Quotes', 'Ask several listers for a price'), i('/account/gift-cards', 'Gift cards', 'Give rentals to someone'), i('/account/cart', 'Cart', 'Pay for several rentals at once'), i('/account/orders', 'Orders', 'What you bought or sold')] },
    { title: 'Lending', items: status === 'none' ? [i('/become-a-lister', 'Start lending', 'Earn from what you own')] : [
      i('/account/listings/new', 'List an item', 'One page, from your phone'), i('/account/listings/import', 'Add many items', 'From a spreadsheet or photos'), i('/account/wanted', 'Wanted near you', 'What renters are looking for'), i('/account/calendar', 'Calendar', 'Rentals, blocked and closed days'), i('/account/leads', 'Leads', 'Who asked about your items'), i('/account/history', 'Rental history', 'Every rental of your items'),
      ...(ok ? [i('/account/checklists', 'Checklists', 'What you both check'), i('/account/labels', 'Item labels', 'Print a code for each item'), i('/account/scan', 'Scan a label', 'Open the rental of an item')] : []),
      i('/account/lister-documents', 'Documents', 'Proof, insurance and your terms'), i('/become-a-lister', 'Lister profile', 'Your details as a lister')] },
    ...(ok ? [{ title: 'My shop', items: [i('/account/shop', 'Shop page', 'Your public page on Ajar'), i('/account/store', 'Own store', 'Your brand, your address'), i('/account/catalog', 'List from the catalog', 'Start from a ready description'), i('/account/pricing', 'Pricing rules', 'Weekends, seasons, last minute'),
      i('/account/shipping', 'Shipping', 'Profiles for posting items'), i('/account/promote', 'Promote', 'Show your items first'), i('/account/plan', 'Plan', 'Limits and commission')] }] : []),
    { title: 'Money', items: [...(status === 'none' ? [] : [i('/account/payouts', 'Payouts', 'What Ajar pays you'), i('/account/earnings', 'Earnings', 'Each month, and a year file for taxes'), i('/account/statements', 'Statements', 'What we sent you for each month')]), i('/account/wallet', 'Wallet', 'Credit and where refunds go'), i('/account/discounts', 'Discounts', 'Codes and reward points')] },
    { title: 'Settings', items: [i('/account/updates', 'Updates', 'Everything we told you'), i('/account/profile', 'Profile', 'Name, phone and area'), i('/account/emails', 'Sign-in addresses', 'Change your email, or join two accounts'), i('/account/notifications', 'Notifications', 'How we reach you'), i('/account/id', 'ID check', 'For rentals that need it'), i('/account/company', 'Business account', 'One invoice for a team'), i('/account/privacy', 'Privacy', 'Your data, or delete it')] }
  ];
}
/** The menu entry a page belongs to: the longest matching address. */
export function currentItem(groups: NavGroup[], path: string): NavItem | null {
  return groups.flatMap((g) => g.items).filter((x) => path === x.href || path.startsWith(`${x.href}/`)).sort((a, b) => b.href.length - a.href.length)[0] ?? null;
}
