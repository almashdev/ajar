# Automatic texts end with a whole sentence, and late follow-ups are told without the agents (platform REQ-150, 0286)

- An urgent text that the site writes by itself has at most 300 letters, in whole sentences. Before, a long one was cut in the middle of a word after 480 letters. The first sentence and the link always stay. When they do not fit, no text goes and the email still does.
- The To do "follow-ups to leads are late" comes from the site's own minute tick when the agents have been silent for 15 minutes. Before, only the agents' round counted them, so with the agents' server down nobody heard that leads wait. Still one To do, which closes by itself.
- Looked at and fine already: an order with delivery asks for the address before it is made (`0226`), and a text names the day, never a time that is not agreed yet.
- The chat never gives the same answer twice in a row with the next kit tag. No code of this site changes for it.

Tests: `db/tests/96_r2_rest.sql`, `db/tests/99_zzzzzzzzzzzzzzzzzzzzzzzzz_follow_ups.sql`. Rollback: the previous image works with these functions.

Migration: 0286_short_texts
Guide: none, no screen changes
