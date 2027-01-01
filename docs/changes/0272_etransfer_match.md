# 0272: a bank email finds what it pays, and a payment can be put right

The bank writes an email about each e-Transfer. The mail door gives it to the kit's matcher (`bank-receipts.sql.tmpl`, kit 0.120.6), which looks at every open amount: a rental, a cart, an order, a tip, extra days, a monthly payment, a charge, a changed price and a company invoice.

- By itself only when the email is proven, the money is deposited, and the amount, the person and one open amount fit, and the owner's switch on Money is on. It ships off. A forwarded, forged or edited email, a part of an amount and two open amounts of one person always wait for Finance, with the likely match. A To do comes after a few minutes. The address in the setting `etransfer_email` is read too.
- Money is booked through the same two functions as before (`manual_payment_record`, `d_company_paid`). Only a payment that came with a bank email may have no person on it.
- Receipts say how the money came in.
- Finance can tell a customer that an e-Transfer did not work, take a payment back, move it with its bank email and its known payer, or correct its bank reference (`d_etransfer_declined`, `d_payment_fix`). Each asks for a reason. Nothing is deleted (table `app.payment_back`), and no money is sent.
- What was taken back is owed again everywhere: Still to pay, the pay link, the bank match, the list for Finance, and reminders counted from that day. The days, the stock and the wallet credit of the record stay as they are, and paying again changes none of them twice.
- The lister is never paid on money that was taken back. The rental leaves what can be withdrawn, a payout that waits is put on hold and nobody can lift the hold until the money is recorded again, and a payout that was sent gives Finance a To do.
- Everything that was taken back can end: it is paid, the rental is cancelled, or Finance lets it go. Letting go drops the charge, the month, the invoice or the rest after a price change; a lower price later gives nobody money back that never came. When the lister was to be paid out of it, Finance then pays the lister all the same (a cost for us in the books) or takes the share out of the payout. Both work with and without a payout that waits.
- A charge the lister has already, or that is in a payout, is not paid to them again when it is taken back and paid once more, however often. A payout that was on hold for another reason keeps that reason.
- Of a cart or an invoice only the rentals that still run are asked for again. The payout of a cancelled one waits for Finance.
- No share for the lister takes each part out of what they earned before any cut (kept in `app.payment_back.cut`), so three months of a third each leave nothing over and nothing too much.
- An order whose money never came opens no refund when it is cancelled or returned, and the email to the buyer promises none. A rental of a cart that was not waiting any more when the cart was paid is not given back by hand once that payment is taken back.
- The match reads the open amounts once for an email, and works out only the price changes that are still open: with 20,000 old changes and 2,000 open amounts it takes about two seconds.
- The tax report counts a payment that was taken back: its entry in the books is of the kind `payment_reversal`.
- An e-Transfer that is in a bank email is not recorded a second time by hand unless Finance ticks Record it anyway.

Left to a person: a payment that bought credit or a plan is not taken back here, since the credit may be spent. A part of an amount is not booked.

Settings: the switch is on Money, for the owner. `etransfer_email` in Settings; while it is empty the customer sees no address.

Test: db/tests/99_zzzzzzzzzzzzzzzzzzzzzzzzzz_etransfer_match.sql

REQ-150.
