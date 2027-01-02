# Staff access follows the hub's list (platform REQ-150)

- A person whom the hub gives a new authenticator signs in again and works on. Before, ending their sessions locked them out for good.
- Ending sessions now has a moment (`app.staff.sessions_from`): a session from before it is closed, one from after it opens. People who were locked out before this release can sign in again.
- The hub counts up with every change. An older message that arrives late is skipped.
- Somebody who is ended while signing in gets nothing, also when they were never here before. A role this business does not have opens nothing.
- Their phone still gets no alert once their sessions are ended, until they sign in again.
- The routes are the kit's (`internal/staff-routes`), the same in every business.
- Inbox: of two emails from the very same moment always the same one counts as the newest. Before, it was by chance.

Tests: `db/tests/50_door_hub.sql`, `db/tests/99_zzzzzzzzzz_glance.sql`, `tests/e2e/run.mjs`. Rollback: the previous image names no session start, so somebody whose sessions were ever ended stays signed out until the newer image is back; everybody else works.

Migration: 0297_staff_list
Guide: none, no screen changes
