# A search without a real word answers with the list (REQ-126)

- A search made only of small words or signs ("how to", "a", ".") answered an error page on the home page and on every list, from the filters of Dec 25 on. The database answers such a search with no filter counts, and the page expected them. The page now fills in the missing parts (`src/server/feed.ts`).
- This caused the 27 errors of Dec 26 that brought the build before back. The record of 0241 called them one sender of broken requests: that was wrong. The three-minute rule of 0241 stays.
- Every page of the site and both portals was then asked about 60 address words with 10 odd values each, and each word twice: 2,364 requests. Also mended: a filter or sort named `constructor`, and the same word twice on `/unsubscribe`, gift cards, staff search and Pages, blog and FAQ.
- Test: `tests/e2e/run.mjs` asks six lists for such searches, and three addresses with the other two faults.
- Kit 0.109.3: a photo in a chat card that does not load is left out.
