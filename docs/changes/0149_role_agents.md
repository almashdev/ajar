# 0149: One agent for every staff role (REQ-050)

Admin, Support, Trust and Safety, Finance and Marketing each get an agent, on the kit's role agents (kit 0.56.0). Every agent starts switched off.

- **What it is.** `docs/agents/` holds the rules, one brief for each role and the tools (`agents.json`). `agents-sql.mjs --check` in `scripts/check-all.sh` fails when that folder and the last seed differ.
- **What waits** (`app._agent_work`): Support gets live chats, messages before payment, requests nobody answered and new questions from forms. Trust and Safety gets messages on paid rentals, late returns and charges with evidence missing. Marketing gets item types a lister asked for and social drafts. Finance and Admin get a daily check only. A daily check exists only between 8 and 12 in the morning and only when it has something in it.
- **What it can do.** Its own door calls, plus a few of Ajar's own (`app._agent_own`): answer a live chat, write on a rental as the team, answer a lead by email, and open a To do that asks a person. A write is previewed first. No tool moves money, changes access or settings, or decides a charge, an ID or a listing.
- **To dos.** An agent closes or snoozes only the kinds that are its own, and only when the record shows that the work is done (`app._agent_todo_check`). A To do for a manual payout, whose closing records the payout as sent, is out of reach.
- **An agent is not a person.** No email, alert, lead, To do, staff count, team list or academy progress includes an agent's account: one trigger on the outbox and one on alerts hold for every function that lists staff. A visitor reads "Ajar team". A person takes a chat over from an agent by answering.
- **The website.** `POST /api/agent` is the runner's address: it sends the emails of a confirmed change and never shows an address to the agent. Admin > Agents and Staff > Agents (website and phone app). New emails `rental_team_message` and `customer_lead_reply`.
- **Who gets a message.** Only a person whose record was read in the same run. A read that finds nothing is no record. A To do about a payout, refund or deposit is closed by a person.
- **Portal header.** Report a bug keeps its words whole and the logo stays clear of the top edge on a phone (`src/app/ajar.css`).
- 0150 holds the guide text.

Test: `db/tests/99_role_agents.sql`, `src/lib/agent-notices.test.ts`, `tests/e2e/run.mjs`. Rollback: switch the agents off in Admin > Agents.
