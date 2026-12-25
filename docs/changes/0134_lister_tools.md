# 0134 lister_tools: copy, add many, price suggestion, earnings, reply badges

- Copy this listing; Add many items from a spreadsheet or photos (drafts, up to the setting `listing_import_max`).
- Suggest a price for a day, a week and a month, from the category and the middle price of similar live listings.
- My earnings: a chart by month and a year summary to download for taxes.
- Reply time and acceptance rate from real answers only, shown after `response_min_answers`.
- Instant book accepts at once when the renter has a checked ID or an earlier finished rental; otherwise the request waits for the lister.
- A late rental offers the renter one-tap extra days when the item is free.
- The listing page explains what happens if something is damaged, from the deposit settings. It never promises insurance.

Test: `db/tests/99_z134_lister_tools.sql`, `src/lib/csv.test.ts`, `src/features/listing/*.test.ts`.
