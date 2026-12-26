# 0235 A finished rental never charges extra days (REQ-136)

- When a rental ends (returned, closed or cancelled), extra days that were agreed but not paid are taken back and their pay link closes. The minute job charges extra days only while the rental runs, so not during a dispute either.
- Before, a renter who brought the item back could still be charged for days they did not have. A late return keeps its own late fee.
- If the item was kept past its last day for extra days that were never paid, Finance gets a To do to decide on a late charge.
- A payment that was already on its way becomes a To do for Finance to give back. A reported e-Transfer stays for a person to match.

Guide: none, no screen or word changed. What's new: none.

Rollback: drop the trigger `rent_request_extra_days` and deploy the commit before.

Test: `db/tests/99_zzzzzz_still_to_pay.sql`
