# kit whatsnew

A "What's new" pop-up after a release, once per person, and a link that opens it again.

1. Keep the notes in the brand (`src/features/whats-new/notes.ts`): `{ release, date, summary, items[] }`, one list per audience (staff, client). Run `checkNotes(notes)` in a unit test.
2. The brand stores who has seen what (a table keyed by person and release) and exposes two calls: read the seen list, mark one seen.
3. In the portal header: `pickRelease(notes, seen)` on the server, then `<WhatsNew {...latest} autoOpen onSeen={markSeen} />` (a client component; `onSeen` is a server action).
4. Import `@almash/kit/whatsnew/whatsnew.css` once.

Imports: `@almash/kit/whatsnew` (notes helpers), `@almash/kit/whatsnew/widget`, `@almash/kit/whatsnew/whatsnew.css`.
