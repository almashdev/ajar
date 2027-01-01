# A held email opens a To do (platform REQ-142, REQ-145)

Before (0268): an email from somebody a colleague already talks to waited an hour for that colleague, and nothing told them. After the hour the lead was freed, also when somebody else had taken it.

Now (0270):

- The colleague gets a To do on their own list. It closes when the email is answered or given to an agent.
- The lead is freed only while it is still theirs. It stays when somebody took it, and when the colleague answered this person on an older lead.

Test: `db/tests/99_zzzzzzzzzzzzzzzzzzzzzzzzzzz_mail_holder.sql`.
