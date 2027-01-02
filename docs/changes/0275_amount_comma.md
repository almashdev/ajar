# An amount typed with a comma for the cents (platform REQ-120)

Before: "12,50" was read as 1,250, because every comma was taken out. That was true for a budget, an offered price, a shipping price, a tip and the prices of an imported list.

Now (0275, kit 0.121.23): a comma before one or two last digits is the cents. Every other comma is a thousand, so "$1,250" stays 1,250. `app.cents_of` reads these amounts in the database (the other money boxes never took commas out: they answer that the amount is not right); the import of a list uses the kit's `amountText`, the same rule. The app's own boxes read it the same way.

Test: `db/tests/99_amount_comma.sql`, `src/lib/csv.test.ts`; a budget and an offer typed with a comma in `99_zzz_shops_wanted.sql` and `99_zz_sourcing_chase.sql`.
