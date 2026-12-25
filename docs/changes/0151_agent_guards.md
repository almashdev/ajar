# 0151: Stricter rules for the agents (REQ-050)

The agents of 0149 get stricter rules in the database, before any of them is switched on. No agent is switched on by this change.

- **Shared engine.** A message goes only to the person the item is about, or to one whose own record was opened in the run: a list opens nobody. It links only to ajar.rent or to a site that the facts name. An agent never sees a private key. A write needs the record itself, with its id as shown. One item allows three people and ten changes at most.
- **Prices.** The site works out every amount. A message may only repeat an amount that stands on the record of this customer, on the listing or in the facts. Search copy has no price.
- **Opt-out.** A message that is not an answer to somebody who waits is refused when the address is on the opt-out list or the person switched our emails off.
- **Whose records.** A live chat opens no rental and no account: a name or an email typed there proves nobody. A question from a form opens only records of its own address. A message on a rental opens only records of its two people. Lists leave the others out (`app._agent_theirs`, `app._agent_after`).
- **To dos.** Only an open one of the agent's own kinds, with no person on it, and closed only when the record shows that the work is done. A cancelled rental, with its refund, now goes to a person. Put off three times at most, a late item for 24 hours at most. Handing out a To do is for a person.
- **Limits** (`app._agent_before`). Days on hold: 14 at most, 20 units at most, one hold for each item, only on the item it opened. A lead moves forward only, and a lead that a person has stays with that person. One follow-up a day for each rental. A renter is asked once. A check-in with a time is not moved. Only drafts of social posts are decided. Only live items are suggested.
- **Words that others read.** Search copy, a catalog name and a caption are checked like a message. The note on held days is written by the site. A name typed by a visitor opens an email only when it looks like a name.
- **Tools.** New `social_draft` opens one post; `catalog` opens one item type by its id.

Test: `db/tests/99_role_agents.sql` (each rule, with the normal path beside it). Rollback: switch the agents off in Admin > Agents.
