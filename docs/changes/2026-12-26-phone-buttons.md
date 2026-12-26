# The account on a phone has the app's buttons at the bottom (REQ-112)

Before: on the phone website the account had only a menu under the header. The app has five buttons along the bottom.

Now: Home, Search, My Ajar, Updates (with its count) and More, on every account page up to 959 px wide. A page with its own bar of buttons (the listing editor) keeps that one alone. Chat, the cookie line and the end of the page make room.

Test: `tests/browser/tabs.spec.ts`, at 375 and 1440.
