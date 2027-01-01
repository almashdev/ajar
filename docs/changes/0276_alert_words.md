# Every alert and To do reads as a person would write it (platform REQ-156, 0276)

- Refunds, cash promos and claims are written with their comma.
- "The agents need a person", "1 lead waits over a day for its next message", "$2,000.00". They said "Agents needs a person", "1 leads wait", "$2000.00".
- Merged To dos no longer hold the same line twice.
- Emails say "1 day" and "$2,000.00" by themselves (kit 0.121.24).
- Check: the last database test reads every alert, To do and notice that the tests made and fails on wording no person would write.
