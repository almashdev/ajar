# Alerts open the right page and read clearly (platform REQ-156, 0274)

- Dates and times in alerts, To dos and emails have no zero in front and no 24 hour clock: "January 2, 2:05 pm" (or "Jan 2"). Some read "Jan 02 14:05".
- Check: the release stops when the database links to a page that does not exist, or writes a date with a zero in front (the kit's `bin/alert-links.mjs`, run by the notification registry check).
