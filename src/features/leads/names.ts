// The forms whose unsent contact becomes a lead (almash REQ-123, kit leads), their names for staff, and the page to finish
// them on. `finish: false`: never an email about it (a shop that has not joined gets nothing from us).
export const LEAD_FORMS: Record<string, { say: string; finish: boolean }> = {
  contact: { say: 'Contact form', finish: true }, lister: { say: 'List your items form', finish: true }, rent_request: { say: 'Rent request', finish: true }, item_ask: { say: 'Rent request', finish: true },
  wanted: { say: 'Wanted request', finish: true }, signup: { say: 'Account form', finish: true }, shop_claim: { say: 'Shop claim', finish: false }, long_look: { say: 'Looked at an item for a while', finish: false }
};
export const FORM_WORDS: Record<string, string> = { ...Object.fromEntries(Object.entries(LEAD_FORMS).map(([k, v]) => [k, v.say])), game: 'Discount game', chat: 'Chat', call: 'Booked call', finder: 'Lead finder' };
/** What a booked call is about. */
export const CALL_TOPICS: Record<string, string> = { renting: 'Renting something', listing: 'Listing my items', other: 'Something else' };
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
/** Where a fee for a lead finder stands. */
export const FINDER_STATE: Record<string, string> = { open: 'We contact them', ready: 'They list with us: your fee is being prepared', paid: 'Paid', none: 'No fee' };
/** The page a person goes back to. Only a plain path of this site. */
export const finishPath = (form: string, about: string | null): string => {
  const page = about && /^\/[A-Za-z0-9/_.-]{0,190}$/.test(about) && !about.startsWith('//') ? about : null;
  return form === 'signup' ? '/create-account' : page ?? (form === 'lister' ? '/list-your-items' : '/contact');
};
export const HOW_IN = [['', 'Any way in'], ['sent', 'Sent a form'], ['unfinished_form', 'Form not sent'], ['phone_box', 'Phone box'], ['missed_call', 'Missed call']] as const;
export const WHOSE = [['', 'Anyone'], ['free', 'Nobody yet'], ['mine', 'Mine'], ['due', 'To contact today']] as const;
export const AGE = [['', 'Any time'], ['1', 'Last 24 hours'], ['7', 'Last 7 days'], ['30', 'Last 30 days']] as const;
export const SORT = [['', 'Hottest first'], ['new', 'Newest first'], ['due', 'Next contact first'], ['old', 'Oldest first']] as const;
/** What a lead finder reads on their own page. */
export interface FinderPage { active: boolean; fee_cents: number; rows: Array<{ id: string; business: string; state: string; why: string | null; fee_cents: number; created_at: string }> }
