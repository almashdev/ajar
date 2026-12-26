# A business on two lists is not written to twice in a short time (REQ-105)

Ajar and Boook can both list the same business. Each email domain now has its own 120 days: Ajar may write first on days 0 to 29, Boook on days 60 to 89, so 30 days or more lie between the two. Neither site learns who is on the other's list.

- `app.invite_turn(email, second, day)` is the kit's (0.91.0, `sql/invite-who.sql.tmpl`); its text must stay the same in both brands. Ajar passes `false`.
- It is asked on the day an invitation goes out (`app.source_claim_release`), not when the address is found.
- Rental businesses shows **With their turn today**: about a quarter of the shops that are ready.
- Sending stays off (`sourced_claim_email_on`).
- Undo: a new migration that takes the call out of `app.source_claim_release` and `app.invite_counts`.
- Tests: `db/tests/99_zzzzzzzzzzzzzzzzzzzzz_invite_turn.sql`; the older invitation tests make every day a turn.
