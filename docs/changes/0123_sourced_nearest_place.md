# 0123: an imported business is filed under its nearest town (REQ-030, Almash REQ-105)

- The import searches 25 km around each place, and filed every business it found under that place. A Mississauga shop found from Toronto showed on the Toronto page only. New `app.nearest_place(lat, lng)`; the import uses it, and unclaimed businesses imported earlier move to their nearest place.
- The first run (Toronto, Dec 22 22:00Z) got `502` from the main OpenStreetMap server and would have waited a day. The import now asks a second public server when the first does not answer, tries a failed place again after an hour, and does one place every 10 minutes.
- Follow-up, no migration: both servers failed on the first three places. The query now uses one box instead of five circles, a North America server is asked first, and the outcome line carries the server's own error.
- The place page and the leads page no longer promise that a similar item is asked: that step is off (`chase_on`).
- Backward compatible: `source_import` keeps its signature; the previous image runs on this schema.
- Test: db/tests/99_zz_sourcing_chase.sql.

## For staff and listers
- A rental business now shows on the page of its own town.
