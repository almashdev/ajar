# Items as cards in the live chat (REQ-136)

Before: a visitor who asked what we have read one sentence of names.

Now (0235): the answer shows up to a few cards with View, Ask about this, **I like it** and **Not for me**. What a visitor turned down is not offered again. The team reads both beside the chat, under **Likes** and **Not for them**. Only an item this chat was shown can be kept, under the name that was shown. An empty chat opens with a few questions to press.

Guide: staff, live chat (0237). What's new: p2026-12-26-chat-cards. The app shows the same cards and questions. Needs kit 0.107.0, and 0.108.1 for the migration check (0234 was the second 0233). Undo: put the previous site version back; the new table can stay.

Test: `db/tests/99_zzzzzzzzzzzzzzzzzzzzz_chat_cards.sql`.
