// The forms whose unsent contact becomes a lead (almash REQ-123, kit leads), their names for staff, and the page to finish
// them on. `finish: false`: never an email about it (a shop that has not joined gets nothing from us).
export const LEAD_FORMS: Record<string, { say: string; finish: boolean }> = {
  contact: { say: 'Contact form', finish: true }, lister: { say: 'List your items form', finish: true }, rent_request: { say: 'Rent request', finish: true }, item_ask: { say: 'Rent request', finish: true },
  wanted: { say: 'Wanted request', finish: true }, signup: { say: 'Account form', finish: true }, shop_claim: { say: 'Shop claim', finish: false }, long_look: { say: 'Looked at an item for a while', finish: false }
};
export const FORM_WORDS: Record<string, string> = { ...Object.fromEntries(Object.entries(LEAD_FORMS).map(([k, v]) => [k, v.say])), game: 'Discount game', chat: 'Chat' };
/** The page a person goes back to. Only a plain path of this site. */
export const finishPath = (form: string, about: string | null): string => {
  const page = about && /^\/[A-Za-z0-9/_.-]{0,190}$/.test(about) && !about.startsWith('//') ? about : null;
  return form === 'signup' ? '/create-account' : page ?? (form === 'lister' ? '/list-your-items' : '/contact');
};
export const HOW_IN = [['', 'Any way in'], ['sent', 'Sent a form'], ['unfinished_form', 'Form not sent'], ['phone_box', 'Phone box'], ['missed_call', 'Missed call']] as const;
export const WHOSE = [['', 'Anyone'], ['free', 'Nobody yet'], ['mine', 'Mine'], ['due', 'To contact today']] as const;
export const AGE = [['', 'Any time'], ['1', 'Last 24 hours'], ['7', 'Last 7 days'], ['30', 'Last 30 days']] as const;
export const SORT = [['', 'Hottest first'], ['new', 'Newest first'], ['due', 'Next contact first'], ['old', 'Oldest first']] as const;
