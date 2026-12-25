import type { Deck } from '@almash/kit/learn';

// The investor deck's slides (kit learn): see docs/kit/guides-academy-deck.md in the platform repo. Every figure names
// its source (the handoff pack, the build plan or the fee settings in the migrations); traction and financials stay
// "to confirm" until real numbers exist. Never a number, review or price that cannot be traced.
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
      'A marketplace where listers list items and renters send rent requests for the days or hours they need.',
      'One list of everything nearby to rent: members\' listings, items of local rental shops and items from partner sites, with price and distance.',
      'Messages stay on Ajar and members see first names only; contact details typed in public text are hidden.',
      'Our team reviews every new listing and lister profile before it goes live.',
      'Card payment, a deposit hold returned after the rental, and payouts to listers: built, switched on once the card processor is set up.'
    ] },
    { kind: 'figures', title: 'What renters find', figures: [
      { label: 'Categories at launch', value: '8', source: 'db/migrations/0007_settings_catalogue.sql, category seed' },
      { label: 'Ontario places a listing can be in', value: '444', source: 'docs/handoff/START_HERE.md, kit places' }
    ] },
    { kind: 'figures', title: 'Revenue model', figures: [
      { label: 'Renter service fee', value: '10% of the rental subtotal', source: 'Setting renter_fee_percent, db/migrations/0007_settings_catalogue.sql' },
      { label: 'Lister commission', value: '10% of the rental subtotal', source: 'Setting lister_commission_percent, db/migrations/0007_settings_catalogue.sql' }
    ], note: 'Both are settings an Admin can change. Average rental value and volume: to confirm.' },
    { kind: 'figures', title: 'Search reach', figures: [
      { label: 'Launch sitemap slice', value: '20,260 pages', source: 'docs/handoff/SEO_PAGES.md, header table' }
    ], note: 'Only pages with 3 or more live listings in range enter the sitemap, so the indexed set grows with real supply.' },
    { kind: 'figures', title: 'Traction', figures: [
      { label: 'Live listings', value: 'to confirm', source: 'Staff portal, Listings, once live' },
      { label: 'Completed rentals', value: 'to confirm', source: 'Staff portal, Rent requests, once live' }
    ] },
    { kind: 'points', title: 'Operations', points: [
      'Support guides each rent request from answer to return, on the shared phone line and in messages.',
      'Trust and safety reviews listings and listers and can suspend an account at once.',
      'Finance holds a payout while anything is checked and records every refund with its reason.',
      'Every role trains in the academy; every sensitive change is in the audit log.'
    ] },
    { kind: 'points', title: 'Roadmap', points: [
      'Switch on card payments.',
      'Put the built iOS and Android apps in the App Store and Google Play.',
      'Supply and search growth: lister onboarding, rental shops joining, Arabic, partners.',
      'Protection products and field staff.'
    ], note: 'From docs/handoff/BUILD_PLAN.md and docs/owner/open-items-2026-12-24.md. ID checks, handover photos, claims, two-way reviews and live chat are built.' },
    { kind: 'text', title: 'The ask', body: 'The amount, its use and the terms are to confirm with the owner before this deck is shared.' },
    { kind: 'updates', title: 'Latest updates', count: 3 }
  ]
};
