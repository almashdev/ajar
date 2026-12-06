// REQ-085: the starting posts of the quiet blog, written by hand. Added to the database by the notes job (kit syncSeedTexts); a post an
// Admin unpublished stays unpublished. Checked by notes.test.ts.
export const NOTE_SEEDS: Record<string, string> = {
  'how-a-rental-request-becomes-a-rental-on-ajar': `---
title: "How a rental request becomes a rental on Ajar"
description: "The steps on Ajar from asking to rent an item to the review and payout: the request, the lister's answer, the deposit hold and the handover."
topic: request-to-rental
persona: desk
tags: renting
date: 2026-12-06T18:00:00Z
---
The first time you rent something from a neighbour, you're borrowing an object and trusting a person. The steps on Ajar are designed so that neither of those feels like a gamble, and it helps to see them in order.

## You ask, the lister answers

You find an item and send a request. The lister, who owns the item and sets the price, answers it. Nothing is charged at this stage. If the lister says yes, you move on, and if they say no, you've lost a minute. The lister can also reply with a question, which is often the quickest way to sort out dates or pickup.

## You sign and pay

Once the lister accepts, you sign and pay. A deposit hold goes on your card at the same time. The hold is set per category, because a power drill and a camera don't carry the same risk. It's a hold rather than a charge, which means the money is set aside while you have the item.

## The handover, with photos

When you collect the item, you and the lister record its condition with photos. This takes two minutes and it's the most useful thing in the whole process. The photos show what the item looked like when it left the lister's hands, which is the reference for everything that comes afterwards.

You bring it back. The lister checks it against the photos. If it's as it was, there's nothing more to do.

After the return, both of you can leave a review. Reviews work in two directions: renters rate listers, and listers rate renters. That's useful for you as a renter, because a lister can see you've returned things on time before, and the same goes the other way.

## The payout

The lister is paid after the return window closes with no open claim. That delay protects renters as well as listers, since it gives a short space for any problem to be raised before the money moves.

## A few habits

Three small things help.

- Ask your questions before you request, not after.
- Take the handover photos even if the lister doesn't mention them.
- Return the item clean and on time.

Do those, and nearly every rental is uneventful, which is exactly the point.
`,
  'rent-a-pressure-washer-or-hire-someone-who-owns-one': `---
title: "Rent a pressure washer or hire someone who owns one"
description: "How to decide between renting a pressure washer from a neighbour and booking a crew, with notes on surfaces, pressure and a small patch."
topic: diy-or-hire
persona: floor
tags: diy
date: 2026-12-06T18:30:00Z
---
A pressure washer is one of those tools that looks simple and isn't. It's also a classic item to rent, because you might use it twice a year and then it sits in a corner. So when the driveway starts to look tired, the question is whether to rent one or call someone who already has one.

## The case for renting

If it's a small, forgiving job, renting makes sense. A concrete patio, a few steps, a patch of fence. You'll spend a morning on it, you'll learn the machine as you go, and the cost is a day's rental rather than a purchase. On Ajar, owners rent their own equipment to people nearby, which often means you can also ask them how to use it.

## The case for hiring

Some jobs go wrong in quiet ways. Pressure is the usual culprit: too much can gouge a wood deck or strip the finish from siding, and you won't see the damage until it dries. A crew chooses the pressure and technique for each material, from a wood deck to concrete, and uses equipment with adjustable settings. They also pre-treat tough stains, which is where a lot of amateur results fall down.

[CleanGuys](https://cleanguys.ca/) is one Toronto-area crew that does driveways, walkways, patios, decks, siding and fences, and a single job can be booked without a contract.

## A rough guide

- Small and sturdy surface, no hurry: rent.
- Large area or several surfaces: hire.
- Wood, painted siding or anything delicate: hire.
- Unsure what the surface can take: hire, or test on a hidden corner first.

## If you do rent

Start with the lowest pressure and the widest spray, and test on a spot nobody will see. Keep the nozzle moving, and keep your distance until you've seen what the surface does. Wear eye protection and closed shoes, because a stone thrown off a driveway has real speed.

## Also think about the weather

A job done in cold weather can leave water that freezes in cracks, and a job done in the full sun dries before the dirt lifts. A mild, overcast day is the best choice.

Either way, the point is to match the choice to the job, not to the price of the tool.
`,
  'sell-your-old-camera-or-rent-it-out-and-keep-it': `---
title: "Sell your old camera, or rent it out and keep it"
description: "A practical way to decide whether an idle camera or laptop should be sold for cash or listed for rent, with notes on condition and how often it's used."
topic: sell-or-rent-gear
persona: floor
tags: electronics
date: 2026-12-06T18:40:00Z
---
A camera that's been in a drawer for a year is worth less than it was, and it earns nothing at all. Before you decide anything, spend five minutes working out which kind of idle it is. It matters more than the price.

Some gear you'll never use again: the old phone, the laptop you replaced, a camera body you've moved on from. Other gear you'll want once or twice a year: a good lens, a drone, a projector. The first kind should probably be sold. The second kind is a candidate for renting out.

## Why renting suits the second kind

If you'll want it again, selling means buying it back later at a worse moment. Listing it on Ajar lets you earn something while it's idle, and you still own it when you need it. Cameras and electronics are one of the categories people rent, and renters pay a deposit hold that's set per category. Handover photos record the condition, and you're paid after the return window closes with no open claim.

An item you won't use isn't earning anything by sitting there, and the value of used electronics tends to fall over time. If you'd rather turn it into cash once and be done, a buyback service is simpler than managing rentals. [BuyBack Program](https://buybackprogram.ca/) buys used phones, tablets and laptops in Canada, gives an instant estimate and has a person inspect every device.

## A quick test

- You'll use it again within a year: think about renting.
- It's a phone, tablet or laptop you've replaced: think about selling.
- It's fragile and expensive to replace: think carefully about renting, and photograph it well.

Whichever route you pick, wipe the device first. Back up what you want, sign out of your accounts and reset it. Gear that carries your photos or logins is a risk both to hand to a stranger and to post to a buyer.

Whether you rent or sell, the condition you describe is the condition people expect. A scratch you mention costs you a little. A scratch somebody finds on their own costs you the sale, or a bad review, which is a much bigger price than a small discount would have been.
`,
  'what-the-handover-photos-on-a-rental-are-for': `---
title: "What the handover photos on a rental are for"
description: "Why Ajar asks renter and lister to photograph an item at handover, how the photos settle a claim and what makes a useful condition photo."
topic: handover-photos
persona: desk
tags: trust
date: 2026-12-06T18:10:00Z
---
Most rentals end without a word of disagreement. But a few don't, and when one doesn't, the question is always the same: what state was it in when it left? Handover photos exist to answer that question without anyone having to remember.

## Two people, one set of photos

At the handover, the condition is recorded with photos. Both sides can see them. That matters because memory is a poor witness. A lister who's lent a ladder thirty times won't recall which dent was already there, and a renter who borrowed it once won't either. A photo taken at the moment of handover doesn't forget.

## What makes a photo useful

A few rules of thumb help.

- Take the whole item first, then close-ups of anything that's already worn or marked.
- Use good light, even if that means stepping outside.
- Include the serial number or any label, if there's one.
- For things with parts, photograph the parts together, so it's clear nothing's missing.

A photo of a camera that shows the lens, the body and the strap tells you far more than one blurry picture from across the room.

## Where claims come in

If something's wrong after a return, either side can raise a claim. The claim is judged against the handover photos, so the better the photos, the quicker and fairer the outcome. Trust and safety staff handle claims, and the photos are the main evidence they work from.

Listers feel better about lending when they know there's a record. Renters feel better about borrowing when they know a scratch that was already there won't become their problem. The photos make both parties less anxious, which is why we ask for them every time and not only for expensive items.

Photos work alongside other protections: verified people, card holds, claims and two-way reviews. No single one is enough by itself, and together they make it reasonable to hand an item to someone you've never met.

Take the photos together, in front of each other, before anything changes hands. It feels formal for about ten seconds and then it feels normal.
`,
  'what-to-know-before-you-list-something-on-ajar': `---
title: "What to know before you list something on Ajar"
description: "Before listing an item on Ajar: how ID checks and payouts work, what you set yourself and what Ajar does and doesn't do for your rentals."
topic: before-listing
persona: desk
tags: listing
date: 2026-12-06T18:20:00Z
---
Plenty of people have a garage full of things they use twice a year. Listing one of them on Ajar is easy, but a few facts will save you surprises, so here they are before you start.

## You're the one who rents it out

Ajar is a marketplace. You rent your own item, and you set the price and answer the requests. We run the site, the payments and the rules that both sides agree to. We don't own, store, deliver or insure your item, and we don't manage your rentals. That's a clear line, and it means you're in charge of your own calendar, your own replies and your own handovers.

Listers are asked to verify their ID before their first payout. It's a one-time step, and it's the reason renters can trust a lister they haven't met. Do it early, so it isn't holding up money when your first rental finishes.

Renters are checked too, before a rental with a deposit hold, or when something about the account is flagged.

Payouts happen after the return window closes with no open claim. So the sequence is: the rental happens, the item comes back, a short window passes, and then the payout is made. If a problem is raised during that window, it's looked at first.

Fees are charged on both ends, to the renter and to the lister, as a share of the rental subtotal. The exact figures are settings that can change, so check the fees page rather than relying on an old screenshot.

## Make a listing renters actually pick

- Photograph the item clearly, from a few angles.
- Say what's included, such as the case, charger or straps.
- Be honest about wear.
- Answer requests quickly, since a quick reply often decides which listing gets chosen.

Don't list your whole garage on day one. Pick a single item you won't miss for a weekend, run one rental from request to payout, and see how it feels. After that, adding the second and the third takes minutes. You'll also learn which questions renters ask most, and you can answer them in the listing next time, so fewer people need to ask at all.
`
};
