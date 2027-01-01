# 0273: one inbox for staff

- Before: a person who wrote in the chat, sent a form and then an email was three records on three pages, and an answer to our email came in as a new lead.
- Now: **Inbox** has one conversation for each person: website chat, emails to our desks, contact forms and missed calls. Who waits comes first. Staff answer there by chat or email, and the reply comes back to the same conversation (kit 0.121.5, `sql/inbox.sql.tmpl`, `@almash/kit/inbox`). It is a view over what we had: nothing is stored twice.
- An account shows a **History** of messages, rentals, updates, texts we sent and site visits. Staff email a member from the account or from a rent request.
- A typed address never opens an account. It is suggested, a person presses Yes, link, it is in the audit log and can be undone. Linking sends nothing. An email counts as theirs by itself only when the mail server vouches for it, or when it answers our email from the address we wrote to.
- Who sees what, decided in the database: Admin and Support all; Trust and Safety the conversations of members, answers by email, no chat and no leads; Finance members with money in a rental or a sale, reads only; Marketing its own leads, with the name of a linked member and no more. The switches for people and rentals in Team access count here too. Agents do not use it.
- What renters and listers write to each other stays on their rental. That page is still called Messages, now at `/staff/messages` (door `messages`, in the hub list too). The history of a member has their own words on a rental and ours, never those of the other side, and no staff note.
- The mail door calls `app.inbox_mail_in`. Every email still becomes a lead, and the agents and the hold for a colleague (0270) work as before. An answer to our email is in the conversation we wrote in, and who answers it reaches that lead too, so nobody answers twice.
- Emails are kept as long as before (180 days), longer only when they are part of a conversation of ours. A deleted account takes its emails, our answers to them and the words of the leads they became with it.
- First day: what waits for more than a week is done. Nothing is sent, and no To do is made.
- No new setting. Texts that customers send to the shared line stay in the hub: they never reach this site.

Test: db/tests/99_zzzzzzzzzzzzzzzzzzzzzzzzzzz_inbox.sql, tests/e2e/run.mjs

REQ-150.
