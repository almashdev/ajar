# 0204 A greeting on every holiday (platform REQ-132)

- From the shared kit (almash `docs/changes/kit-0.85.0.md`): 25 holidays with their words and days to the end of 2036, and one email a person on the day, between 10:00 and 18:00 Toronto time, never late.
- The code is a promo code of 0069: 5% off, up to $50 (the new `app.promo_code.max_off_cents`), for 14 days, once for each person. A rental holds one code. Ajar pays the discount (5020).
- The points go in the new `app.reward_gift` and count in the balance of `app.reward_points`. Points have no tier and no end date here.
- Who gets it: members with a confirmed address whose newest answer on marketing email is yes. Not staff, and not someone who unsubscribed, owes money or has an open claim or dispute.
- Switching marketing email on in the profile is now written in `app.contact_consent`, as switching it off already was.
- A greeting still in the outbox after its day (the day's limit, a pause) is stopped, never sent late. The job runs every minute of every day, before the outbox, also at night and without a mailing address.
- Nothing opens while the setting `invite_mail_address` is empty. Greetings use at most half of the day's email limit (`email_ses_daily_cap`), so emails about rentals keep their room. Who does not fit on the day is skipped.
- `app.greeting_settings.enabled` is off until a STOP text reaches this business. Promo codes, Holiday greetings: Admin changes it, Marketing, Support and Finance read it. The phone app shows the list.
- Test: `db/tests/99_yp_promos_tips.sql`, `tests/e2e/run.mjs`.
- Rollback: `update app.greeting_settings set enabled = false`, then put the previous site version back. The tables may stay.
