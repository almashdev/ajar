# 0299: documents are chased, two days between offers, a held deposit on an invoice

Platform REQ-150. Nothing is switched on.

- **Documents to sign are chased** (kit `sign-docs-chase`). `sign_docs_morning` runs once a day between 9:00 and 12:00 Toronto: a reminder 2, 5 and 10 days after the first email, then one To do to call. The reminder of the lister terms (0293) is another list with its own switch, so nobody gets two emails for one paper.
- **Two days between two offers** (kit `greeting-partners`). `app.marketing_rested` is asked by the holiday greeting, a promo email to everybody, a game code that ends, rent again, new listings, the unfinished form, the follow-up of a lead and the invitation of a business. Who has to wait gets the email later: the windows are longer now (a promo email 4 days after its day, new listings Thursday to Saturday, an unfinished form 4 days). Emails about a rental, money or a document are never held. Approved listers with a live listing get the words of a holiday, with no gift and no button, when Greetings are on.
- **A held deposit on an invoice.** Finance types the rental number and ticks Use the held deposit. The database takes the smaller of the hold and the invoice. A draft keeps the deposit: it is not released and a claim cannot collect it. Send collects it, only after the rental is closed and with no open claim, and above `claim_finance_limit_cents` only for an Admin. The customer pays what is left. Cancelled before that, the hold is as it was. Cancelled after that, the money goes back as a refund, above `refund_admin_above_cents` after an Admin approves it.
- A card hold is collected once, and the bank lets the rest go at that moment. That is why it happens at the end of the rental and not when the draft is written.
- By hand: 300.00 and 13% tax is 339.00. A hold of 200.00 leaves 139.00 to pay. A hold of 500.00 pays all of it and 161.00 goes back.
- The books: the collected part is invoiced income (4040) and its tax (2100), not the lister's money.
- Going back to the older site is safe: it does not know the tick, and a draft with a deposit sent from it answers with an error and changes nothing at the bank.

Test: `db/tests/99_zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz_deposit_invoice.sql`, `src/features/money/words.test.ts`, `emails/moments.test.mjs`, `tests/browser/invoice-deposit.spec.ts`
