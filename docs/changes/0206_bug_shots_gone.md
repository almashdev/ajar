# Pictures of a bug report that was never sent are removed (REQ-112)

- The pictures go out ahead of the report. One that no report names after 8 days is deleted from the storage, then its row goes (`app.api_bug_shots_due`, `app.api_bug_shots_gone`, called by the tick beside the ID images). A device keeps a picture for 7 days, so no report can still need it.
- The app: **Call the lister** on a rent request follows the same rule as **Call the renter**: it shows only where the site has a phone line, second in the menu.
- Undo: drop the two functions and their two lines in `app.api_allow` in a new migration, and the three lines in `trust()`.
- Tests: `db/tests/99_zzzzzzzzzzzzzzzzzzzz_bug_shots.sql`, `apps/ajar-native/src/bar-map.test.ts`.
