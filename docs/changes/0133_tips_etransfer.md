# 0133 tips_etransfer: every paid tip reaches the lister, and e-Transfers are recorded

- **Tips.** A tip paid through a link that was replaced stayed cancelled and the lister was never credited (0070). The old link is now closed before the tip is replaced, a payment that still arrives credits the lister once (one payment, one tip, enforced by a unique index), and tips lost before this migration are credited, or sent to Finance as a to do when the rental cannot be read.
- **e-Transfers.** Finance records one on Money: the reference, the exact amount and the bank's reference (used once). The rental, order, cart or gift card is booked the same way as by card. The payer can press I sent it on the pay page. Purchases, sales and carts can start while cards are off.
- Limits: Finance $5,000 and Admin $10,000 for one e-Transfer.

Test: `db/tests/99_z133_tips_etransfer.sql`.
