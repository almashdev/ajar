# An agent is silent in a text conversation when a colleague just wrote to that person (platform REQ-142, REQ-145)

Before: an agent did not write to a lead for two hours after a colleague wrote to them. In a text conversation it still could, because the conversation was not matched to the lead.

Now (0271):

- A text conversation leads to the leads with that number, and back. A rental stays as it was: a message about it counts, an email to one of its two people does not silence an answer to the other.
- A note for the team is no message, so it stays possible.
- A follow-up goes only while our last message is less than a week old. Switching the agents off and on sends nobody a late one.

Test: `db/tests/*_follow_ups.sql` and `db/tests/*_agents_learn.sql`.
