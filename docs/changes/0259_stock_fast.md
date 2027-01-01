# 0259: one heavy page can no longer stop the site

On Jan 1 2027 the site did not answer for a quarter of an hour after a release. Repeated here with 130,000 items of 3,500 shops, as on the live site (platform REQ-031, REQ-151).

- **Cause:** each new answer page, `llms.txt` and the sitemap asked six questions about what shops list near a place, and each question took 1.8 seconds. Twelve visits at once held all eight database lines for 30 seconds, and every other page waited.
- **The question is fast:** the database guessed 5 shops near Toronto where 2,500 stand, and read its word index once for each. It knows better now: 1,800 ms became 30 ms, with the same answer.
- **Asked once:** the same question of many visitors is one read, and one kind of question holds at most three of the eight lines (`src/lib/last-good.ts`).
- **Answer pages:** their figures are read once an hour behind the page (`src/server/answers.ts`).

Test: db/tests/99_zzz_shop_inventory.sql, src/lib/last-good.test.ts, src/lib/held-read.test.ts
