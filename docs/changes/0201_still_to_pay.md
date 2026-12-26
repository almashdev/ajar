# Still to pay, and changes after the offer (REQ-112)

- A renter sees every open amount in one list, each with its own Pay button: an accepted offer, a changed price, extra days, a monthly payment and the rest of a charge. The database works out the amount when Pay is pressed and asks again just before the card is charged. Pressing Pay again closes the renter's older link. With cards off, a line says how to pay by e-Transfer with its reference.
- A lister can send the next version of an offer. An answer names the version it is for, so an older one cannot be accepted.
- Staff can change the days or the price after the renter and the lister agreed. Before payment the older link closes. After payment a higher price is a balance to pay, and a lower price is one refund that waits for approval and follows later changes. The lister's share, the service fee and the commission follow the price.
- Extra days cost the price a day booked, and a day that was paid is never charged again unless its money was given back.
- An email can be left out of a change. The history says so, and staff can send it later.
- Works with the image that is live: new fields are added, no answer loses one, and an offer answered without a version still works.
- New here: tables and columns for changes, versions and links; four API calls (`owed`, `owed_begin`, `owed_view`, `request_again`) and two staff actions (`request_change`, `request_change_send`).
- Nobody is shown a debt they may not have. Cash is shown until the day of pickup only. A month the card refused for good and the rest of a charge are shown while Finance's To do is open; closing it settles them. Months that were due and extensions that were asked before this release are not shown. A rental confirmed without a payment has no balance and no refund when its price changes.
- The person who lowered the price is the one who asked for its refund. Everyone who ever lowered the price of that paid rental is refused as its approver, also when someone else lowered it last, so another Admin approves it. With one Admin it waits, and when two Admins both lowered it a third one decides. Money not paid by card goes back through a Finance To do, credit as credit, and never more than was paid.
- A cancellation counts only the price that was paid. A dearer change nobody paid does not make the refund larger or the lister's part smaller.
- The books split a balance, or its refund to a card or as credit, by the changes since the last settled one. After a cancellation of a changed rental each refund brings the books back to what is kept, so the lister's account ends at what the lister earns. A price cut whose refund was declined stays on Unallocated payments. A cart is booked as a whole and keeps the older rule.
- A renter can take back extra days that were agreed while cards are off, or ask for other days, until they say that their e-Transfer is on its way. The lister gets a push notice.
- A month whose card is declined shows under Still to pay at once, also one that was due before this release.
- Refund approvals says when a rental was cancelled after a refund was asked: the cancellation refund does not include that money, so declining it keeps it.
- One order of locks: the rental, then its payment link, then what it pays for. A payment and a price change at the same moment wait for each other, so a charged card is always recorded. Checked with two sessions at once, 20 rentals for each pair of steps: no deadlock.
- A lister's payout of a rental waits as a whole while its balance is open.
