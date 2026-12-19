# 0110 Reply watch (REQ-108 in almash, CarmaCars REQ-1173)

From the kit `sql/reply-watch.sql.tmpl` (kit 0.37.0): `app.reply_channel` (Live chat), `app.reply_event`, `app.reply_in` and `reply_out`, `app.reply_watch()` (one To do for a message with no reply in 10 minutes, the window is a setting), `app.reply_channel_matrix()`, and the trigger `chat_message_reply_watch` on `app.chat_message`. The door entry `reply_channels` (area settings) lets Admin read the matrix.

Code: job `reply-watch` every minute (`src/server/jobs/tick.ts`), Admin > Reply channels (`src/app/admin/reply-channels`), menu link next to Self-healing. Texts arrive on the shared line in the hub, not in this database. The native app has no Admin screens (staff open the portal in the browser), so it has no page for this.

Test: `db/tests/99_reply_watch.sql`. Pinned counts in `db/tests/02_security.sql`: door entries 175, marker 111.
