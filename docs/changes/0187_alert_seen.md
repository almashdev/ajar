# 0187 A number goes away once the thing is opened (platform REQ-112)

- Before: the menu counted every chat that waited, also after a colleague had opened it, and an alert counted until somebody pressed Mark read.
- Now: one staff member opens a live chat and it counts for nobody, and the "a chat waits" alerts of all staff are read, until the person writes again. Today still lists it under "waiting in live chat" until somebody answers.
- An alert is read for its person when they open it or the page it points at, on the website and in the app: the menu, the list and the sound use the same number on every device.
- The Alerts page always shows every unread alert, however old. To-dos count until they are done, as before.

SQL: the kit's `alert-seen` template, and patches of `d_overview` (`chats_unread`) and `d_alerts`. Needs the kit version with `@almash/kit/alerts/seen`. Test: `db/tests/99_zzzzzzzzzzz_alert_seen.sql`. Undo: put the previous site version back; the functions may stay.
