# An agent always answers, and never promises money (0228, REQ-050, 2026-12-26)

An agent could end a conversation without an answer, or hand it to a person while the customer heard nothing. A refund, a credit or free days in other words ("we take care of the fee") were not stopped.

Now:

- Nobody who writes is left without an answer. When the agent cannot answer, code sends one fixed text at once: we have your message and a person on our team will reply. It goes in the chat, by email, or on the rental. Once in 12 hours.
- That opens a To do for the role. It closes when a person answers, and it is told again after 4 hours, by day, three times at most.
- Somebody who writes again is answered at once, at most 8 times a day for one conversation.
- Staff, on Agents: "Decide, and let the agent answer" and "Only a person writes to them".
- No message gives money, days or a credit in any words, says that nobody is here, or tells anybody to wait with paying, booking or signing. The agent writes it again without that. Our own published rules may still be said. The checks on amounts are as they were.
- The monthly limit on what the agents may cost is as it was.
- When the other side of a rental answers, the To do closes too.

Shared part: `@almash/kit` 0.104.0, `sql/agents-always-answer`. No guide page changes: the Agents page explains itself.

Test: `db/tests/99_zzzzzzzzzzzzzzzzzzzzzzz_agents_always.sql`.
