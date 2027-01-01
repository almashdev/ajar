# 0254: emails at the right moment

Each email is raised by the database, once (table `app.notice_once`), and sent by two new jobs of the minute tick: `notice_moments` (every minute) and `notice_rounds` (every quarter of an hour).

- Leads: everyone who leaves an email address on the contact form, the lister form or in the chat gets a confirmation, once a day for one address. Staff can ask the leads who went quiet, with the list shown first (Leads, Gone quiet).
- Offers: a follow-up after 4 hours, a reminder 6 hours before an offer runs out, and a lister can take an offer back (`rent_offer.status = 'withdrawn'`).
- Starts: the reminder names the place and the first name of the other person, as the rental page does. A second one goes on the day.
- Money owed: a reminder every 3 days with each open amount, five times at most; a list for Finance each morning and on Money. Nothing is charged or moved.
- Listers: a reason with a no, a question with an open profile, a request for bank details while a payout waits, a Monday summary, and notice of a commission or terms change. A commission change can start on a later day (table `app.fee_change`). Booked rentals keep their rate.
- Offers by email: rent again, new listings near a member, a won code that ends. They follow the switch of Greetings, need consent, our mailing address and a fresh STOP list, and go at most once in three days to one person. Until the mailing address is in Settings nothing of this goes out.
- Team: an alert repeats while nobody took a new request or a new lead. What staff write to a person is refused when it carries an address or number that is not ours or theirs.

First run: nobody hears about a moment that passed. An amount that is owed today is only written down, and the first reminder follows after 3 days.

Settings: offer_follow_hours, offer_remind_hours, reminder_second_hours, request_untaken_minutes, untaken_alert_minutes, balance_chase_days, balance_chase_max, fee_notice_days, lister_weekly_on, rent_again_days, new_listings_weekly_on, code_remind_days.

Test: db/tests/99_zzzzzzzzzzzzzzzzzzzzzzzzz_carry_emails.sql

REQ-150.
