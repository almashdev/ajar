# 0291: changes that wait for a yes, quotes in one step, steps put right, and Rent requests for Marketing (REQ-150)

- **A change to a booked rental waits for a yes.** The renter asks for other days, the lister for other days or another price, and our team for either. The other side sees the money before and after, and says yes or no on the rental page or in the app. It waits `change_answer_hours` (24), and never past the morning of the pickup or the last day. Both sides hear how it ends. What our team asked and nobody agreed to becomes a to do for Support. One change waits at a time, and a rental that changes or ends another way closes it.
  One reminder can go out before the time is up: `change_remind_hours`, 0 (off) at release.
- A higher price shows under Still to pay and nothing is charged by itself. A lower one is a prepared refund on Refund approvals, as with every change.
- **Change the days or the price** still changes a rental at once. `app.d_request_change` is a small door now; the work is in `app.request_change_do`. A later migration that changes the work patches that one.
- **A quote in one step.** `/staff/requests/<id>/quote`: the days, the price, a message and who agreed for the lister; what the renter gets, line by line; what is missing; and a draft that may be half done. A price far below the listing needs an Admin, as before. Sending it makes the same offer a lister makes.
- **A step put right.** Support and Trust and Safety write down an earlier pickup or return, or take one back, with a reason. No email, text or phone alert goes out. A claim, a payout or a finished rental refuses it. A return that is written down late gives the lister the whole time to open a claim (`returned_noted_at`).
- **Marketing (sales)** opens Rent requests: what is not booked yet, what they booked or look after, and their own leads. They make quotes, ask for extra days, ask the renter to pay (once a day) and book for a renter. They do not read the messages between both sides, and they do not accept, cancel or refund.
  Before, Marketing could only hold days. An Admin closes Rentals for one person under Team access.
- New emails: `renter_change_asked`, `lister_change_asked`, `renter_change_ended`, `lister_change_ended`. Each is an answer to something a person did.
- Table: `app.rental_proposal`. Settings: `change_answer_hours`, `change_remind_hours`.

Test: `db/tests/99_zzzzzzzzzzzzzzzzzzzzzzzzzzzzz_rental_gaps.sql`, `emails/moments.test.mjs`, `tests/browser/rental-gaps.spec.ts`
