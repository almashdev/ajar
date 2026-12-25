# 0159: Complete listings (REQ-122)

Request (Dec 25): "Boook and ajar need pricing, calendar, info about the person, photos, details, everything. Make it more complete and build it more like CarmaCars".

- `listing.included`: what comes with the item, one thing a line. Saved by `listing_save`, copied by `listing_duplicate`, shown with contact details hidden.
- `listing_get` also answers with `calendar` (taken days and days without pickup or return for 183 days, as ranges, by the same rules as a booking), `weekend` (the next free Saturday and Sunday, priced by `app.quote`), `area` (the middle of the town, about 1 km wide, never the address), `questions`, `lister_items` and more facts about the lister: ID, email and phone checked, finished rentals, the shop's picture. `shop_get` has the same facts.
- `listing_question`: a member with a confirmed email asks, the lister answers or takes the question away. Answered questions stand on the listing without a name. Three open questions a member on one listing, ten an hour a member; blocked members cannot ask. New notices: `lister_question_new` and `renter_question_answered`, each with a phone alert under Messages.
- Two optional details in every category that had none like it: "Brand and model" and "Size or weight". Admin can change or hide them.
- Pages: `/listing/<slug>`, `/ask/<item>`, `/shop/<handle>`, `/shops/<slug>`, the listing editor and the same screens in the phone app. New page `/report?about=<page>` (the app had it before the website did).
- An item of a rental shop shows only what the shop published. The estimate for chosen days uses the shop's own day, weekend and week prices; a price without a period is never multiplied. What is not known stands in one line: "Ask the shop about: free dates, deposit, delivery, opening hours."
- Test: `db/tests/99_zzzzzzzz_complete_listings.sql`, `src/features/item/*.test.ts`, `tests/browser/item-page.spec.ts`.
- Undo: put the pages back; a new migration patches the functions back and drops `listing_question` and `listing.included`.
