// The buttons of the bar at the top of every screen, in one map (kit native-app/bar-map): the tabs by their portal, pages by their
// path. The first names stand in sight, the rest in the menu; a button this person or page does not have is left out
// (src/bar.ts says what each one does). Pure: src/bar-map.test.ts checks that every tab and page has its own.
import type { BarMap, BarPlan } from '@almash/kit/native-app/bar-map';

const site: BarPlan = { lead: ['portals'], main: ['primary', 'account', 'help'], more: ['page', 'device'] };
const team: BarPlan = { lead: ['portals'], main: ['primary', 'help'], more: ['page', 'bug', 'device'] };
const investor: BarPlan = { lead: ['portals'], main: ['primary'], more: ['page', 'device'] };
/** A page of the site: sending it to a friend comes first. A page of an account has nothing to share. */
const open: BarPlan = { main: ['primary', 'share', 'search', 'alerts'], more: ['page', 'account', 'help'] };
const own: BarPlan = { main: ['primary', 'alerts', 'help'], more: ['page', 'search', 'account', 'device'] };
const desk: BarPlan = { main: ['primary', 'alerts', 'bug'], more: ['page', 'help', 'device'] };
/** A page about one or two people: Call first. The site gives the button, and only where it has a phone line. */
const person: BarPlan = { main: ['callthem', 'primary', 'alerts', 'bug'], more: desk.more! };
/** A page of questions: our own line, where there is one. */
const ask: BarPlan = { main: ['call', 'help'], more: ['page', 'search', 'alerts', 'account'] };
const bare: BarPlan = { main: [], more: ['help'] };

export const BAR: BarMap = {
  site, staff: team, admin: team, investor,
  '/*': open, '/search': { main: ['primary', 'alerts'], more: ['page', 'account', 'help'] }, '/account/*': own, '/compare': own, '/device': { main: [], more: ['alerts', 'account', 'help'] }, '/chat': { main: [], more: ['search', 'account'] },
  '/contact': ask, '/faq': ask,
  '/staff/*': desk, '/staff/leads/[id]': person, '/staff/accounts/[id]': person, '/staff/requests/[id]': person, '/admin/*': desk, '/staff/bug-reports/new': { main: ['alerts'], more: ['help', 'device'] },
  '/investor/*': { main: ['primary'], more: ['page', 'device'] },
  '/sign-in': bare, '/create-account': bare, '/reset-password': bare, '/update-password': bare, '/verify-email': bare, '/staff-sign-in': bare, '/app/staff-callback': bare, '/investor/sign-in': bare
};
/** The pages a person may send to someone else: public ones, without what was typed or searched on them. */
export const shareable = (path: string): boolean => /^\/(listing|rent|rent-a|in|shops|blog|catalogue|guide|buy|careers|where|notes|faq|answers|how-it-works|list-your-items|about)(\/|$)/.test(path);
