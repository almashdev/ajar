# A page of the app that breaks is reported (REQ-112)

- The app gets every error as an answer in plain words, so Next.js never reported one, and self-heal and the Admin To do list saw only the website. `src/server/app-errors.ts` now keeps it as a site error, for the view pages and the older app calls. A refusal written for people is not an error.
- Test: `tests/e2e/run.mjs` breaks one page of the app and finds the site error.
- The Simulator tour waits until the demo site answers before each person's first page: four iPad pictures had been taken while it still started. A page that broke during the tour now fails the run.
- The typing test starts the app again before it looks for the lowest field, so no keyboard hides it.
