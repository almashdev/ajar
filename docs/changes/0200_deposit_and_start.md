# 0200 Deposits that wait for a person, and Good to go before a start (almash REQ-112)

From the reference platform (REQ-1240, 1367, 1390 and the ID and dates rows) through kit 0.80.0: `start-watch`, `hold-renew`, `ready`, `idPhotoProblem`.

**Deposit**
- `app.hold_due` says which holds are due: a refused one is tried every 3 hours; two of the tries of `deposit_hold_tries` (5) are kept for the last hour before a rental by the hour, 30 minutes apart. `app.api_deposit_result` keeps the count. A processor that does not answer is not a refusal, and a refusal is never written over a hold that is there.
- The renter gets one email, on the first refusal, and places the hold on the rental page with the card on file or with another card (`placeDeposit`, `app.api_hold_begin`, a pay link with plan `deposit`). A To do closes as soon as the hold is there, whoever placed it (trigger `payment_deposit_placed`).
- A hold is renewed a day before the bank lets it go, and replaced when Finance or an Admin lowers the deposit (`app.d_deposit_change`, never above what the renter agreed to). The new hold comes first; when it is refused the old one and its amount stay. A card that keeps refusing a renewal is asked `deposit_hold_tries` times, and Finance hears it once. A hold that ended while the rental is booked or out is asked for again.
- `app.deposit_blockers`: an open claim, a monthly payment not paid, cash not confirmed, a return check that says something is wrong, or words about damage. Any of them stops the job and the button. A person clears a message with a reason ("Not damage to charge"); an Admin can release with a written reason of 10 letters or more, but never over an open claim: that is decided first. No rule that kept a hold before was taken away.

**Before the start**
- `app.rental_ready` is the one list behind Good to go: terms, payment, ID until the last day, deposit, address, cash. Staff read it on the request, the renter with their own links, the lister only whether the renter is ready.
- `app.tick_watch`, every minute: a start within 24 hours that is not ready, "I'm here" or two missed calls with no answer, a pickup or return nobody recorded (the lister once a day for two days, then Trust and Safety), a deposit that waits for a person to read a message. One To do each, alerts that come back, closed by itself. Nothing from before Dec 24 is asked for. A person can close a To do to end its alerts. Words that name no rental, and calls, count for the closest pickup or return of that person. A missing check stays with our team for a week after the rental moves on. The deposit words are read every 15 minutes.
- New emails: `lister_start_waiting`, `rental_waiting_for_you` (also one text), `lister_check_missing`. The switches are in Notification settings: `rental_not_ready`, `rental_waiting`, `rental_records_missing`, `deposit_words_read`.

**ID and dates**
- An ID is turned down with an exact fix (`id_fixes`); the picture that was good is kept, and only the other one is asked for. A picture nobody can read is asked for again at the upload. An ID that ends before the rental does is not enough, for paying too. A reminder once a day, three at most, while a rental waits.
- When the days are taken, the price answer carries the nearest free days and similar items that are free (`near`, `like`), in the rent form and in the app.

- Tests: `db/tests/99_zzzzzzzzzzzzzzzzzzz_deposit_start.sql`, `src/features/rentals/deposit.test.ts`, `src/server/outage.test.ts`, `tests/browser/rentals.spec.ts`, `tests/browser/trust.spec.ts`.
- Rollback: put the previous site version back; it works with these tables and columns. Deposits it refuses to release then need the new version.
