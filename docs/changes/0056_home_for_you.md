# 0056_home_for_you: the home page for each visitor

Migration `db/migrations/0056_home_for_you.sql`, DB test `db/tests/99_yp_home.sql`. New build YP-41. Written here: no source row covers it.

| Part | What changed |
| --- | --- |
| Rails | `home_for_you` returns up to four rails, each only when it has listings: Pick up where you left off (the ids the browser remembers, newest first), More like what you looked at (the listers' suggestions for those, then the same categories), Your saved listings (signed in), New near the visitor's area (the area remembered in the browser, else the member's own). A lister's own listings never show. |
| Privacy | The browser keeps the last 20 listings opened and the area (`localStorage`, this device only); the server keeps nothing about the visitor and no outside tracker is used. **Forget what I looked at** clears it. |
| Pages | The home page adds the rails under the highlights after it loads (`ForYou`); a listing page remembers itself (`RememberView`). The page served to search engines and new visitors is unchanged. `ListingCard` moved to `src/features/site/CardView.tsx` so it renders on either side. |
| Settings | `home_personal_on` (true), `home_rail_size` (8). |
