import type { DeckUpdate } from '@almash/kit/learn';

// What each release added, written for an investor: the investor portal and the investor deck. By hand, because the notes in
// docs/releases are for the people who build it (file names, version numbers).
// investor-news.test.ts keeps build words and other companies' names out.
export const investorNews: DeckUpdate[] = [
  { id: 'p2026-12-25', title: 'One marketplace for everything to rent', date: '2026-12-25', summary: 'Items of people and of rental shops, cars, stays and boats in one list.', points: [
    'The home page shows everything to rent near a visitor in one list, nearest first, with filters.',
    'A member\'s listing shows its rates, available days and who rents it out. A shop\'s item shows what the shop publishes, and says what to ask.',
    'On December 25, 2,649 rental shops of Canada were listed. A shop\'s items come from its own website, with its photos and a credit.',
    'A person who does not finish a form, or leaves a number to see more photos, becomes a lead for the team to help.',
    'Members can block each other, and forbidden items are refused.',
    'Each notice to a member can reach the phone, and members choose which ones do.'] },
  { id: 'p2026-12-24', title: 'More supply, and more ways to say yes', date: '2026-12-24', summary: 'Rental shops, wanted requests and tools for listers.', points: [
    'A request that nobody answers goes to the next nearest similar item until someone says yes.',
    'A person who finds nothing says what they need, and hears when it is listed.',
    'Listers copy a listing, add many at once and get a suggestion for the day rate.',
    'Members can buy and use gift cards.',
    'A payout to a risky account is held by itself until an Admin has looked.',
    'The team sees a live map of visitors, leads and rentals.'] },
  { id: 'r50', title: 'A team that runs itself', date: '2026-12-22', summary: 'Less daily work for the team, clearer steps for listers.', points: [
    'Payouts to listers are prepared by the site and approved by a person before any money moves.',
    'Long rentals get a monthly check-in, so a problem is found early.',
    'A new lister sees the next step to take, from profile to first rental.',
    'The site finds and fixes common faults by itself and tells the team what is left.',
    'Every staff role has its own menu and a Today page that leads with what is waiting.'] },
  { id: 'r48', title: 'Charges with proof, and care for members', date: '2026-11-20', summary: 'Fair handling when something goes wrong.', points: [
    'A damage, late or cleaning charge needs photos or other proof before it can be approved.',
    'Renters can ask for a later last day without calling.',
    'Members choose how each notice reaches them, and when it stays quiet.',
    'When the terms change, members read and accept them with one button.'] },
  { id: 'r3', title: 'A marketplace for owners', date: '2026-11-15', summary: 'Income from both sides of a rental, and from listers who want more reach.', points: [
    'The renter pays a service fee and the lister pays a commission. Both can be set by category.',
    'Listers see the commission and what they keep on every rental.',
    'Listers can pay to feature a listing in its category or on the home page.',
    'Listers can open a store of their own on a monthly plan.'] },
  { id: 'r2', title: 'Rentals booked and paid on the site', date: '2026-11-13', summary: 'From a request to a signed and paid rental, online.', points: [
    'The renter signs the rental terms and pays on one page, and a deposit is held on the card.',
    'Refunds follow clear rules, and a large refund needs a second person.',
    'Renters search on a map, and each lister has a shop page.'] },
  { id: 'r1', title: 'Listings and rent requests', date: '2026-11-13', summary: 'The first release.', points: [
    'Owners list what they have, and the team can check a new listing before it is public.',
    'Renters ask for dates, and phone numbers and emails in messages are hidden.',
    'One account for renting and listing, on the website and on a phone.'] }
];
