# 0207: what every agent changed, with undo and a look at one promo code (almash REQ-112)

An Admin sees each thing an agent did, in plain words, and can put it back.

- Kit `sql/agent-undo.sql.tmpl` (0.88.2): each tool in `docs/agents/agents.json` says which record it changes and which columns can go back. The change is kept in `app.agent_undo` with the values before and after.
- **Undo** is on the Agents page of the site and the app, for an Admin only. It puts the old values back when nobody changed the record since; otherwise it says who has to look.
- A message that already went to a customer has no undo: the list says that it was sent.
- Undo never touches money, never sends anything and never deletes a record a person made.
- Agents can look up one code that a person typed: whether it works today and what it takes off. They never list codes.
- Tests: `db/tests/99_role_agents.sql`.
- Rollback: put the previous site version back; the table and the functions may stay.
