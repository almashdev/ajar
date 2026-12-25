# Still to pay, and changes after the offer (REQ-112)

- A renter sees every open amount in one list, each with its own Pay button: an accepted offer, a changed price, extra days, a monthly payment and the rest of a charge. The database works out the amount when Pay is pressed and asks again just before the card is charged. Pressing Pay again closes the renter's older link. With cards off, a line says how to pay by e-Transfer with its reference.
- A lister can send the next version of an offer. An answer names the version it is for, so an older one cannot be accepted.
- Staff can change the days or the price after the renter and the lister agreed. Before payment the older link closes. After payment a higher price is a balance to pay, and a lower price is one refund that waits for approval and follows later changes. The lister's share, the service fee and the commission follow the price.
- Extra days cost the price a day booked, and a day that was paid is never charged again unless its money was given back.
- An email can be left out of a change. The history says so, and staff can send it later.
- Works with the image that is live: new fields are added, no answer loses one, and an offer answered without a version still works.
- New here: tables and columns for changes, versions and links; four API calls (`owed`, `owed_begin`, `owed_view`, `request_again`) and two staff actions (`request_change`, `request_change_send`).
