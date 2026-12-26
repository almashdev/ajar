// The pages that open with no signal once they were opened before (REQ-112, kit native-app/saved). Pure, for the test.
// Never here: money, the ID check, support chat, sign-in and links with a key in them, the investor pages and every team and
// Admin page (other people's details).
export const KEEP: RegExp[] = [
  /^\/(meta|session)$/,
  // what is on offer
  /^\/v\/(search|rent|shops|listing|in|more|filters)?(\/[^?]*)?(\?|$)/,
  // my own things: the overview, my rentals and their pickup check, my calendar, saved items, listings, checklists and labels
  /^\/v\/account(\/(updates|calendar|saved|checklists|labels|listings\/[^/?]+|requests\/[^/?]+(\/check)?))?(\?|$)/
];
