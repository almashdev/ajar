# The rental terms are signed inside the app (platform REQ-120, REQ-122)

- An accepted rental has "Sign and pay" in the app. The terms are read and signed there. Only the payment page opens in the browser, and it needs no second sign-in. Before, the app sent the renter to the website to sign in again.
- The ways to pay, wallet credit and a missing ID are the same as on the website (src/server/rental-terms.ts is shared).
- An empty last day opens the calendar at the month of the first day.
- The five forms of a listing in the app no longer all say "Save": each says what it saves.
- Kit 0.120.6 in the site and the app: the chat's first line never lies over a field.
- Films of the app at work, one job for each role: `simulator-look.yml` with `films`, steps in `apps/ajar-native/scripts/sim/films`.
- Kit 0.121.2 in the site and the app: the chat's first line never stands under the cookie chip, and the test tool reaches every field and photo on an opened Duo.
