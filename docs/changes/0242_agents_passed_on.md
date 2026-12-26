# 0242: "we have passed your question on" opens a To do (REQ-050)

A live answer said "we have passed your question on" and the work was called done, so no person was told. `app._agent_says_person` now knows these words too: passed on, handed over, asked or told our team. The message itself goes out as before. After a rollback the older image still works.
