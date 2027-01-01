# 0255 Bing hears of our pages, and ten answer pages (almash REQ-151, REQ-152)

- **Bing:** every changed page was logged as "no key" and never sent, because the server setting `INDEXNOW_KEY` was never filled in. The key now comes from the site's address and is served at `/indexnow.txt`, so nothing can leave it out. The pages of the last 60 days go out once. The owner step is done.
- **Answers:** `/answers` and ten pages, one for each question people ask ChatGPT, Gemini and Google ("Where can I rent camping gear in Toronto?"). The answer comes first, with how much shops list near the place today and our day estimates, then how renting works and the links. They are in the sitemap, first in `llms.txt` and linked from the FAQ.
- The page type and its checks are in the kit (0.117.0). The words are in `src/features/answers/list.ts`, the figures in `src/server/answers.ts`. A figure that cannot be read drops its sentence.
- Jan 1, after the release: the site stopped answering. Each answer page, `llms.txt` and the sitemap read six heavy lists of shop items for each visitor. Now they are read once an hour behind the page (`src/lib/held-read.ts`, with a test that fifty visitors make one read).
- Tests: `src/features/answers/list.test.ts`, `db/tests/99_staff_desks.sql`.
- Rollback: the previous image logs the pages as "no key" again. Nothing else changes.

Guide: none, members and staff do nothing differently.
What's new: none, no portal changed.
