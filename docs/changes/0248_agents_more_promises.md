# 0248: more promises in other words are refused (REQ-050)

An agent never promises money, days or a price. A review found wordings that still went out: a bonus, a topped up or matched price, more days on an offer, money by a named day. `app._agent_gives` now refuses them too. The agent rewrites the sentence and the customer still gets an answer. No check is weaker. After a rollback the older image still works.
