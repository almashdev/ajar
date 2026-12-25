# 0171: staff see and hide the questions on listings

- Request: REQ-122.
- Why: a member's question and the lister's answer are public, and staff had no screen to take one off.
- What: the Reviews page (Support, Trust and Safety, Admin), on the website and in the app, lists the questions, newest first. Trust and Safety and Admin hide one or show it again (`question_hide`, in the audit log). The lister cannot answer a hidden question back onto the page, and staff do not bring back what the lister took away.
- Test: `db/tests/99_zzzzzzzzzzz_questions_desk.sql`.
- Undo: a new migration removes the two door names.
