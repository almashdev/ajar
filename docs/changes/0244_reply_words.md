# 0244: a waiting chat's To do says what the person wrote (REQ-141)

Before: the To do said only that a chat waited, and opened the list of everybody who waits. The hub could not say what the person asked, and could count one person twice.

Now: it holds the person's last message, cut at 300 characters, and opens that chat. It follows a newer message within a minute.

Guide: none, the To do is where it was. What's new: none. Undo: a new migration with the text of app.reply_watch put back.

Test: `db/tests/99_zz_reply_words.sql`.
