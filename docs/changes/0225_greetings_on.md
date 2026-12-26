# 0225 Holiday greetings are on (almash REQ-132)

- Members who agreed to our emails get one greeting on each holiday, with a small code and points. The next one is January 1, 2027.
- Nothing goes out while our mailing address in Settings is empty. Nobody who texted STOP is greeted. An Admin stops all greetings with one switch.
- An account that is deleted leaves the list of who was greeted.
- Test: `db/tests/99_yp_promos_tips.sql`.
- Rollback: an Admin unticks Send a greeting on each holiday.
