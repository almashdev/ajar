import type { Deck } from '@almash/kit/learn';

// The investor deck's slides (kit learn): see docs/kit/guides-academy-deck.md in the platform repo. Every figure names
// its source (the build plan, the migrations, or a count of the live site with its day); listings, rentals and financials
// stay "to confirm" until real numbers exist. Never a number, review or price that cannot be traced.
export const deck: Deck = {
  business: 'Ajar',
  title: 'Ajar: investor deck',
  asOf: '2026-12-25',
  slides: [
    { kind: 'title', title: 'Ajar', subtitle: 'Rent what you need from people nearby. Earn from what you own.' },
    { kind: 'text', title: 'The name', body: 'In Arabic the root of Ajar is the root of renting and hiring. In English a door left ajar is slightly open: an invitation in. Owners open up what they have; renters find a way in without buying.' },
    { kind: 'points', title: 'The problem', points: [
      'Many things people need for a weekend or a single job sit unused in someone else\'s garage.',
      'Buying for one use costs money and space.',
      'Lending between strangers needs trust, a record of what was agreed and a safe way to pay.'
    ] },
    { kind: 'points', title: 'Our answer', points: [
      'One list of what can be rented near you: items of people, of rental shops, cars, stays and boats, nearest first, with filters.',
      'A lister rents out an item for the days or hours a renter needs. Messages stay on Ajar and members see first names only.',
      'A request that nobody answers goes to the next nearest similar item, until someone says yes.',
      'Card payment, a deposit hold returned after the rental, and payouts to listers.'
    ] },
    { kind: 'figures', title: 'What renters find', figures: [
      { label: 'Categories', value: '20', source: 'Table app.category built from db/migrations, Dec 25, 2026' },
      { label: 'Ontario places a listing can be in', value: '444', source: 'docs/handoff/START_HERE.md, kit places' }
    ] },
    { kind: 'figures', title: 'Supply on the site', figures: [
      { label: 'Rental shops listed in Canada', value: '2,649', source: 'Count of the live site, Dec 25, 2026' },
      { label: 'Items read from the websites of shops in Ontario', value: '44,717', source: 'Count of the live site, Dec 25, 2026' },
      { label: 'Cars from CarmaCars.ca', value: '156', source: 'Count of the live site, Dec 25, 2026' }
    ], note: 'These shops are listed from open maps and have not joined Ajar. They get nothing from Ajar, and each can claim its page or have it removed. Cars are booked on CarmaCars.ca.' },
    { kind: 'points', title: 'Built for trust', points: [
      'An ID check before a renter pays a first rental. Listers never see the ID.',
      'Checklists and photos at pickup and at return, seen by both sides.',
      'Charges for damage or lateness need proof, and our team decides them.',
      'A payout to an account with strong warning signs is held until an Admin has looked.',
      'Members can block each other, and forbidden items are refused.',
      'Live chat on the site, and reviews both ways after each rental.'
    ] },
    { kind: 'figures', title: 'Revenue model', figures: [
      { label: 'Renter service fee', value: '10% of the rental subtotal', source: 'Setting renter_fee_percent, db/migrations/0007_settings_catalogue.sql' },
      { label: 'Lister commission', value: '10% of the rental subtotal', source: 'Setting lister_commission_percent, db/migrations/0007_settings_catalogue.sql' }
    ], note: 'Both are settings an Admin can change. Average rental value and volume: to confirm.' },
    { kind: 'figures', title: 'Search reach', figures: [
      { label: 'Main pages in the sitemap', value: '3,230', source: 'Sitemap of ajar.rent, read Dec 25, 2026 (docs/seo/keywords.md)' },
      { label: 'Item pages in the sitemap', value: '2,227', source: 'Sitemap of ajar.rent, read Dec 25, 2026 (docs/seo/keywords.md)' }
    ], note: 'Search volumes and positions: to confirm once Search Console is connected.' },
    { kind: 'figures', title: 'Traction', figures: [
      { label: 'Live listings of members', value: 'to confirm', source: 'Staff portal, Listings' },
      { label: 'Completed rentals', value: 'to confirm', source: 'Staff portal, Rent requests' }
    ] },
    { kind: 'points', title: 'Operations', points: [
      'Support guides each rent request from answer to return, on the shared phone line and in messages.',
      'Trust and safety reviews listings and listers and can suspend an account at once.',
      'Finance holds a payout while anything is checked and records every refund with its reason.',
      'People who may want to rent or list become leads with an owner, a next step and an outcome.',
      'Every role trains in the academy; every sensitive change is in the audit log.'
    ] },
    { kind: 'points', title: 'Roadmap', points: [
      'The iOS and Android apps are built. Next: the App Store and Google Play.',
      'Invitations to rental shops to claim their page. They are ready and not turned on.',
      'A photo studio for listers, and Arabic beside English.',
      'More channels, protection products and field staff.'
    ], note: 'From docs/handoff/BUILD_PLAN.md, releases R1A to R5, and what is built on Dec 25, 2026.' },
    { kind: 'text', title: 'The ask', body: 'The amount, its use and the terms are to confirm with the owner before this deck is shared.' },
    { kind: 'updates', title: 'Latest updates', count: 3 }
  ]
};
