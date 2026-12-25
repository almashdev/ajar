# 0191 Agents answer a live chat after about 2 minutes (REQ-050)

- An agent used to answer a live chat after 10 to 16 minutes. It now answers a chat nobody has after about 2 minutes. A chat a person has keeps its 10 minutes, and an agent stays out while a person writes or after a person answered, so staff can take a chat over at any time.
- The two waits are settings in `app.agent_setting`: `chat_wait_minutes` (2) and `taken_chat_wait_minutes` (10). The list of work is made once a minute.
- Unchanged: the To do that opens after 10 minutes with no answer, and every other kind of agent work.
- Database only (kit 0.73.5 has the same).
