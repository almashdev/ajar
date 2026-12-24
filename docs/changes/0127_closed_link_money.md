# 0127: No money is taken on a closed card link

Pressing Pay again closes the older card link. A client who finished in the older card form was still charged, and the money stood only in the unlinked payments with nobody told.

- The card is now let go instead of charged (kit 0.49.2, `settlePayLink` asks the database before it captures).
- If the money was taken all the same (the link closed in that very moment), nothing is booked on old facts: the payment stays in the unlinked list and Finance gets one to-do to match it or give it back (`app.payreq_settle`).

Found in a review of the same payment code in another build. Test: `db/tests/90_payments.sql`. Rollback: none needed.
