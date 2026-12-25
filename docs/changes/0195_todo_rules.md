# 0195 To do rules (almash REQ-112)

- From the shared kit (`todo-rules`, almash `docs/changes/kit-0.76.0.md`). `app.todo_rule` says for each kind of To do which role gets it and, for an Admin, why no other role can do it.
- One open "contact this person" To do for each person. A second reason is added after "Also:". What joined is kept whole in `app.todo.merged` and opens again when a job closes the first one. Money, missed calls and waiting chats never join.
- Work an agent handed back closes once a person answered.
- A bug report marked fixed opens again when the same fault is seen after the fix had time to reach everybody.
- `app.refund_ask`: the person who asked gets an alert with the decision.
- `db/tests/00_todo_strict.sql` makes the test database refuse a new Admin To do without a written reason.
- Test: `db/tests/99_todo_rules.sql`.
- Rollback: put the previous site version back; the table and functions may stay.
- Migration `0196` brings the guide content that goes with it.
