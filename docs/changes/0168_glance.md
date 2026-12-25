# 0168: Widget, Lock Screen card, quick actions and staff phone alerts (REQ-120)

- Home Screen widget: a member sees the next pickup or return and what waits for an answer. A staff member sees the numbers of their desks (`app.glance_facts`), by role.
- Lock Screen card and Dynamic Island (iPhone): on the day of a pickup or return, from 3 hours before the time to 5 hours after it, or 9:00 to 20:00 when no time is set. None for a shipped item. The job `glance` runs each minute.
- Quick actions on the app icon, by role.
- Staff phones: a staff member who signs in to the app can allow alerts. They get the alerts of their own desks. One phone belongs to one person: alerts that wait for the earlier person are deleted when a phone changes hands. Signing out everywhere forgets the phones.
- `docs/notifications/map.json` says which page each notification opens. `scripts/check-all.sh` checks it.
- Pages work on phones from 2020 on: browser list, a few older-browser fallbacks, a `vh` line before each `dvh`.
- Small faults: the item pages count the items of rental shops and no longer say that nothing is listed; the footer and the account pages leave room for the corner buttons; the "Example picture" label wraps with large text; the prize game fits a phone held sideways.
- The agents' rules are seeded again, unchanged: the kit's generator now writes the site's address into the seed. No agent is switched on or off.
- Test: `db/tests/99_zzzzzzzzzz_glance.sql`, `src/features/mobile/glance-view.test.ts`, `apps/ajar-native/src/glance.test.ts` and the widget steps in `tests/e2e/run.mjs`.
- Needs version 1.1.0 of the app. Older versions keep working and never get a card.
- Undo: switch the job off by removing it from the tick; the tables hold no member content.
