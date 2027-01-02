# 0298 Five agents in place of one for every staff role (platform REQ-162, REQ-145, REQ-046, REQ-050)

Before: five agents, one for each staff role. Support had every customer and every lead, and the Admin agent could only preview.

Now: Olivia (customer service), Felix (sales, new), Gordon (operations), Victoria (finance) and Skye (growth). The Admin agent is a desk of Gordon: same account, tools, limits and history, no key and no switch of its own. Felix works as a colleague of Support. He is off until an Admin switches him on after his training, and until then Olivia keeps his work. The names are for the staff only.

## Who took what

| Work of today's agent | Before | Now |
|---|---|---|
| Live chats; rental messages before payment; requests the lister did not answer | Support | Olivia |
| Accepted and not paid (daily); terms not signed; a lister who stopped halfway | Support | Olivia |
| Questions from a form; the three follow-ups of a lead | Support | Felix, and Olivia while he is off |
| Who wants to list (the lister form, a shop's claim form) | Support | Felix, told that they are no customer |
| Messages on a paid rental; late returns; missing evidence; unsigned terms or a failed hold before pickup; visits past their day; charges open for over two days | Trust and Safety | Gordon |
| A site check that fails; a fault the site could not repair | Admin | Gordon, at the Admin desk |
| Questions of an Admin; answer, note, give a lead, close or put off a To do | Admin, preview only | Gordon, at the Admin desk, and he finishes them |
| Approvals, refunds, payouts, access | a person | a person |
| Failed or held payouts; refunds that wait; failed holds; overdue invoices; unmatched payments | Finance | Victoria |
| Search copy of a new listing; posts due; item types; social drafts | Marketing | Skye |
| Where the leads come from, once a week; a finished rental whose renter was never asked for a review | nobody | Skye: a hand back or a To do for Support, never a message |
| The steps our person agreed in a phone call | nobody | the agent who serves that person: Gordon for a paid rental, Olivia before payment, Felix for a lead |

An item that belongs to another agent goes there with one line why, twice at most, then to a person. `db/tests/99_zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz_five_agents.sql` walks this list, before and after Felix is on.

## What else comes with it
- Words: never "free", no "your rental is confirmed" without the record, no promise of a call, nobody is told to wait with paying, and not the same message twice.
- One open item for each person. A message that an agent closed without an answer gets one more look after three hours.
- A follow-up that no agent sent by the evening waits for the morning, of Felix as of Olivia.
- What our people tell customers becomes a short list for the agents. The website's assistant says a line only after an Admin pressed Yes. Prices in it are settings (`app._agent_tokens`), so they stay right.
- `POST /internal/v1/calls/steps` takes the steps of a call from the hub.

The templates are the kit's (src/agents/FIVE.md). Ajar's own: `_agent_supply`, `_agent_tokens`, `_agent_site_said`, `_agent_call_who`, `_agent_weekly`.

On the server: `agents.sh install`, deploy, `agents.sh install` again, `agents.sh academy`, then switch Felix on. Way back for the Admin desk: a migration that sets its `gone_to` to null.
