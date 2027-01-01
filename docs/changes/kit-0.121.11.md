# Change record: a chat message with two questions gets two answers (kit 0.121.11, no migration)

- A visitor who asks two things in one message gets an answer to each. Before, the first ready answer that fitted was sent and the rest was dropped. What the site can't answer itself goes on to the team and the visitor is told so (platform REQ-142, REQ-145).
- No code of this site changes: the shared chat does it.
- Test: the kit's `src/chat/parts.test.ts` holds the real messages this was found with.
