# 0244 A closed chat ends its To do, and a chat an agent holds ends like any other (REQ-050, platform REQ-141)

- Five Ajar chats stood on the hub's list of people who wait. All five were our own tests of Dec 25 and 26: each answered by the Support agent within 13 minutes, then left to a person because the test asked for one.
- `app._agent_handbacks_tick`: a To do about a chat also ends when the chat is closed after it. Not when the visitor left an email or a phone ("follow_up"): that person still waits for the answer there. Before, only an answer by a person ended it.
- `app.job_chat_auto_close`: a chat an agent holds closes when the visitor stayed away for seven days. With an email or a phone it closes as a follow-up, and its To do stays.
- The five test chats are closed, found by number and by the visitor's own words.
- Tests: `99_zzzzzzzzzzzzzzzzzzzzzzz_agents_always.sql`, at its end.
