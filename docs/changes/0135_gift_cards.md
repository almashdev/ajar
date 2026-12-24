# 0135 gift_cards: gift cards

- A member buys a card ($25 to $500, settings), pays on the usual pay page, and the person gets the code by email on the chosen day. The code puts its whole value in one wallet, once. It never expires and no tax is charged on the sale.
- An unpaid, disputed, refunded or cancelled card is worth nothing. Ten tries an hour for a code.
- The books hold a card as Gift cards not used yet (2350) until it is used, then as wallet credit (2300).
- Staff > Wallets lists the cards with their last four characters; Finance or an Admin cancels an unused one and gets a to do to give the money back.

Test: `db/tests/99_z135_gift_cards.sql`, `tests/browser/extras.spec.ts`.
