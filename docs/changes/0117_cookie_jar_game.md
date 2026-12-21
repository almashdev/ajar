# 0117: cookie jar game (almash REQ-111, CarmaCars REQ-1250)

- A thirteenth prize game, "Guess the cookies": three guesses, the count runs up, every guess wins. The game itself is the kit's (`@almash/kit/games/Jar`, kit 0.45.1); Ajar adds its title and pitch (`GameGate.tsx`), its admin label and the key `jar` in the `game_kinds` setting (weight 1, Admin can set 0).
- The prize is still the one the database drew; the jar is for show.
- Test: db/tests/60_r1_follow_ups.sql (thirteen games on by default), tests/browser/games.spec.ts (the jar plays to a code), src/features/games/rules.test.ts. Schema marker 0117.

## For renters and listers
- A new game, "Guess the cookies", joins the prize games. Every guess still wins something off the service fee.
