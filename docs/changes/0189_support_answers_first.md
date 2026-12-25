# 0189: Support answers first, then hands the rest to a person (REQ-050)

A test chat on the live site asked how pickup works and what happens after damage. The Support agent only said that a person would take it, because its brief said never to answer about damage. Now it answers every part that the facts and the rules cover, and names the part a person takes. It still never judges damage, fault or what somebody owes.

Changed: `docs/agents/support.md`, `docs/agents/rules.md`, seeded again by the migration. Which agents are on does not change.

Test: `db/tests/99_role_agents.sql`, then the same chat on the live site. Undo: a new migration with the old briefs.
