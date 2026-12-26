# 0243 A text that is held back tells nobody their number is wrong (REQ-136)

- The shared line keeps a text back at night, after STOP, or when it is too late. The site tried it five times, then told the customer "We could not text you. Check the number on your profile".
- Now such a text is dropped at once and nothing is said: the email of the same notice has gone. A number the line refuses is still told.

Guide: none, no screen changes. Rollback: patch `app.api_text_result` back with the old text.
