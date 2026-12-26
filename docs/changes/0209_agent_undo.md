# 0209: what every agent changed, with undo and a look at one promo code (almash REQ-112)

An Admin sees each thing an agent did, in plain words, and can put it back.

- Kit `sql/agent-undo.sql.tmpl` (0.92.1): each tool in `docs/agents/agents.json` says which record it changes and which columns can go back. The change is kept in `app.agent_undo` with the values before and after.
- **Undo** is on the Agents page of the site and the app, for an Admin only. It puts the old values back when nobody changed the record since; otherwise it says who has to look.
- A message that already went to a customer has no undo: the list says that it was sent.
- Undo never touches money, never sends anything and never deletes a record a person made.
- **A stranger cannot touch another person's lead.** Before, anyone who typed somebody else's email address in a form could change that person's unfinished lead, close it by sending the form, or delete it with "only what is needed". Now only the browser that made the lead can; another one's contact becomes a note that says it is not checked. A deleted lead no longer comes back by itself. At most ten new leads a day from one address and 300 a day in all.
- Agents can look up one code that a person typed: whether it works today and what it takes off. They never list codes.
- Tests: `db/tests/99_role_agents.sql`.
- Rollback: put the previous site version back; the table and the functions may stay.
