// REQ-085: the quiet blog at /notes (kit @almash/kit/blog). Ajar's part: who writes, what about, which facts, which businesses a post may link.
import type { BlogConfig } from '@almash/kit/blog';

export const NOTES_PATH = '/notes';

export const NOTES: BlogConfig = {
  brandSlug: 'ajar', brandName: 'Ajar', origin: 'https://ajar.rent', basePath: NOTES_PATH, cadenceDays: 3, maxLinks: 1,
  bannedTerms: ['stripe', 'helcim'],
  personas: [
    { id: 'desk', byline: 'Ajar, from the support desk', voice: 'Patient and clear, like the person who answers the first-time renter and the first-time lister and explains the steps twice without minding. Short paragraphs, plain words.' },
    { id: 'floor', byline: 'The Ajar neighbourhood team', voice: 'Practical and a little wry, like someone who has lent out a ladder and got it back with a dent. Talks about real objects and real weekends, never marketplace theory.' }
  ],
  targets: [
    { key: 'cleanguys', name: 'CleanGuys', url: 'https://cleanguys.ca/', topics: ['diy'], anchors: ['a Toronto-area exterior cleaning crew', 'booking a single outside job', 'cleanguys.ca'] },
    { key: 'buyback', name: 'BuyBack Program', url: 'https://buybackprogram.ca/', topics: ['electronics'], anchors: ['a service that buys used phones, tablets and laptops', 'selling a used laptop or tablet', 'buybackprogram.ca'] }
  ],
  topics: [
    { id: 'request-to-rental', title: 'How a rental request becomes a rental', brief: 'The steps from a request to the payout.', tags: ['renting'],
      facts: ['Ajar is a marketplace where people rent items from people nearby.', 'The steps are: request, lister accepts, sign and pay with a deposit hold, handover with condition photos, return, review, payout.', 'The lister sets the price and answers requests.', 'The deposit hold is set per category.', 'Reviews go both ways: renters rate listers and listers rate renters.', 'The lister is paid after the return window closes with no open claim.'] },
    { id: 'handover-photos', title: 'What the handover photos are for', brief: 'Condition photos at handover and how claims use them.', tags: ['trust'],
      facts: ['The condition of an item is recorded with photos at handover.', 'Claims are judged against the handover photos.', 'Trust and safety staff handle claims.', 'Protections include verified people, card holds, condition photos, claims and two-way reviews.'] },
    { id: 'before-listing', title: 'What to know before you list something', brief: 'ID checks, payouts and what Ajar does and does not do.', tags: ['listing'],
      facts: ['Ajar is a marketplace; owners rent their own items and set the price.', 'Ajar does not own, store, deliver or insure the items and does not manage anyone\'s rentals.', 'Listers verify their ID before their first payout.', 'Renters are ID checked before a rental with a deposit hold, or when flagged.', 'Payouts happen after the return window closes with no open claim.', 'Fees are charged to both the renter and the lister as a share of the rental subtotal, and are settings that can change.'] },
    { id: 'diy-or-hire', title: 'Rent a pressure washer or hire a crew', brief: 'When to rent equipment and when to hire.', tags: ['diy'],
      facts: ['Owners on Ajar rent their own tools and equipment to people nearby.', 'CleanGuys is a Toronto-area crew that books a single outside job without a contract.', 'The CleanGuys crew chooses the pressure and technique for each material, from a wood deck to concrete, with adjustable pressure settings.', 'A CleanGuys visit can cover driveways, walkways, patios, decks, siding and fences.', 'CleanGuys pre-treats tough stains.'] },
    { id: 'sell-or-rent-gear', title: 'Sell your old camera, or rent it out', brief: 'Choosing between selling spare electronics and renting them out.', tags: ['electronics'],
      facts: ['Cameras and electronics are one of the rental categories on Ajar.', 'BuyBack Program buys used phones, tablets and laptops in Canada and gives an instant estimate.', 'A person inspects every device BuyBack Program receives.', 'The deposit hold on Ajar is set per category.'] }
  ]
};
