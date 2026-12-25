# 0174: a person approves social posts (REQ-050, platform REQ-008)

The Marketing agent could approve a social post draft or set it aside. The owner rule is that staff approve every post, so both tools are gone, and the database refuses the same decision from any agent (`app._agent_before`). The agent still corrects a caption or has a weak draft written again, then hands back with its advice for each draft.

Posts that an agent decided and that nobody posted are drafts again and wait for a person in Social and in the hub's approvals.

Test: `db/tests/99_role_agents.sql`. Rollback: none needed; a person approves the posts as before.
