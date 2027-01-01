# During a rental: extra days, later returns, problems, and words that are true (REQ-150)

Seven gaps against the reference platform. Nothing is charged by itself, and no switch is turned on.

- **Extra days approve themselves.** While the days are free, not blocked and nobody else has them, the ask is agreed at once. The renter gets an email with the amount and the pay button. The days count once they are paid. Not paid within 24 hours (`extension_pay_hours`), or by the end of the last of those days when that is sooner: the days are free again and the renter is told. The lister is asked as before when they turned on **Ask me before extra days**, when they said no on this rental before, when any of the extra days is closed, when their other calendar cannot be read, or when the renter let agreed days go unpaid twice. The setting `extensions_at_once` puts the old way back for everybody. Two people who want the same days at the same second: the listing is locked, so one gets them. A last day before today is refused. An e-Transfer that was reported keeps the days for three days from the first report. Money that comes after that is given back by a person.
- **A calendar that cannot be read.** After as many failed tries as the lister is told about (`ical_fail_notice`), **Instant book** on that listing is a request until the calendar reads again. The lister's email says so. Rentals that are booked stay booked.
- **A deposit is named only when one is held.** Claim, charge and late emails read the hold when they are written. With card payments off, a receipt says that no deposit is held.
- **A later return that both sides keep to.** The lister, or our team with a reason, writes down a later time, free of charge, up to 48 hours (`later_return_max_hours`). It is refused when the item is promised to somebody else. Extra days that end before that time leave it as it is. Late reminders, the late list, the calendar, and a charge for late days count from the new time.
- **The time an item is due back.** A listing can have a return time. The rental page, the app, the calendar file and the emails say "Back by", with the time. Older rentals stay due at the end of their last day.
- **A sign-in on a new device** is emailed to the account, with a button to reset the password. The first device after this release is written down without an email. A link from the person's own inbox sends none. In the app a device is the kind of phone.
- **Help during a rental.** A renter reports what happened on the rental page or in the app. They read what to do first. Our team gets an alert and a to do, and the lister gets the message. Reporting again adds to the same to do, and a report that someone is hurt always alerts and emails our team. When the two blocked each other, only our team sees the report, and every text says so.
- **Late reminders.** They wait only for the hours the renter has to pay for agreed days. The final notice comes as many hours after the first reminder as on any other rental.
- **Failed jobs** stay on the health page until their next good run, and a job that no longer exists is forgotten (`heal_signals`, `heal_tick_report`).

An hourly rental and one paid in cash at pickup cannot be extended, as before.

Test: `db/tests/99_zzzzzzzzzzzzzzzzzzzzzzzzzzz_gaps_jan1.sql`, `emails/moments.test.mjs`, `src/lib/device.test.ts`
