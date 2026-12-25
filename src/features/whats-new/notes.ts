import type { ReleaseNote } from '@almash/kit/whatsnew';

// What staff see once after a release (newest by date). Add a note when a release changes what staff do; the release name is unique.
export const STAFF_NOTES: ReleaseNote[] = [
  { release: 'p2026-12-25b', date: '2026-12-25', summary: 'The public site is now one list of everything to rent, and members can block each other.',
    items: [
      'The home, browse, town and search pages show members\u0027 listings, rental shop items, cars and Boook.ca items in one list, nearest first.',
      'Members can block each other. No requests or messages go between them, and the other one is not told.',
      'A listing title that names a weapon, drugs, tobacco or the like is refused. The same word in a description sends the listing to review.',
      'A request that reaches no one on Ajar is under Rental businesses, Shops to phone for a renter.',
      'Admin: Site health has a line for the car list and one for the Boook.ca list.',
      'Agents is in the menu: ask the agent of your role to do a piece of work. Every agent is off until an Admin switches it on.'
    ] },
  { release: 'p2026-12-25', date: '2026-12-25', summary: 'Every staff role has an agent that can do ordinary work.',
    items: [
      'Agents is a new menu item: ask the agent of your role to do a piece of work, and read its answer there.',
      'An agent answers people who wait and works ordinary to-dos. It never moves money.',
      'A to-do that says it needs a person comes from an agent, with the facts and the one thing to decide.',
      'Every agent is off until an Admin switches it on.'
    ] },
  { release: 'p2026-12-24b', date: '2026-12-24', summary: 'Visitors now opens with a Live map: who is on the site, on a street map.',
    items: [
      'Visitors shows a street map of who is on the site now, today and in the last 7 days, with leads and rentals. It is for Admin, Support and Marketing, and it is in the app too.',
      'Press a pin or a line in the list to see the page a person reads and open the lead or the rental.',
      'Admin: Payout approvals lists each payout that did not go, with Release and Cancel the payout.',
      'A payout that was on hold and is released is asked for again, and closing an old e-Transfer to-do no longer marks a tried payout as sent.'
    ] },
  { release: 'p2026-12-24', date: '2026-12-24', summary: 'Your menu shows your job only, and Today starts with what is waiting.',
    items: [
      'The menu is grouped by job. Type a name in Find a page, or press the / key, to jump to it.',
      'Today starts with Needs you now: each line opens the desk where the work is.',
      'On a phone, every table shows its rows as cards with labels.',
      'A sound and a desktop message can tell you about a new alert. The switches are at the foot of the menu.',
      'Reviews has its own page, and a deposit waits while a claim on that rental is open.'
    ] },
  { release: 'p2026-12-19', date: '2026-12-19', summary: 'Renters see a tip for a cheaper weekly price, and the chat answers at once.',
    items: [
      'While a renter prices a rental, a tip says how many more days reach the weekly price, with an Add days button.',
      'A chat question about insurance, damage or a payment gets a fixed answer at once, and a person still replies.',
      'A form that takes an email warns when it is an Apple Hide My Email address, which may not get our messages.'
    ] },
  { release: 'p2026-12-07', date: '2026-12-07', summary: 'The staff portal now has a What\'s new note.',
    items: [
      'What\'s new is in the menu bar: open it any time to read the latest changes.',
      'Report a bug is next to it: describe what happened and a screenshot goes with the report.',
      'The prize game and the chat sit in their own corners and no longer cover each other.',
      'Payouts to lister banks run through Airwallex once an Admin approves them.'
    ] }
];
