# 0162: Refund and dispute messages are recorded (REQ-057)

- The Airwallex webhook acknowledged refund and dispute messages and wrote nothing. It now reads the refund or dispute again from Airwallex (kit 0.61.1 `airwallexRecordCalls`) and records it once.
- `refund_event`: a refund the bank sends back after it was reported as made leaves the books as they are, and Finance gets one To do to pay the person another way.
- `refund_event`: a refund that went to the wallet still counts when a card refund comes after it. Before, the card refund worked the total out again without it, so the same money could have been refunded twice.
- `dispute_event`: a dispute of a payment Ajar does not know is ignored, because the card account is shared. A new one of ours stops the payout (as before) and is a To do for Finance.
- Cards are still off on the live site, so no message was lost.
- Test: `db/tests/99_zzzzzzzzz_card_messages.sql`.
- Undo: a new migration patches the two functions back.
