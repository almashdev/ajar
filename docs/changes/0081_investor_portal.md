# 0081: the investor portal (Documents library, What's new, sign-in)

Ported from the reference platform release 50 (`4300_r50_investor_library.sql`, `4301_r50_investor_library_notices.sql`) through the kit: `packages/kit/src/investor/` and `sql/investor-portal.sql.tmpl` (vendored, `packages/kit/VENDORED_FROM`). New here: the reference platform's investors sign in on its customer accounts; this build had no investor portal, so the kit adds a minimal one (a one-time sign-in link by email, a 14-day session).

## What it does

- **Sign-in**: `/investor/sign-in` emails a one-time link (30 minutes; the same answer for any address; 5 an hour per address). The link starts a 14-day session. The browser keeps a random token; the database keeps its SHA-256 only. Pausing or ending an investor signs them out at once.
- **Dashboard** (`/investor`): the latest documents and the latest three releases of What's new.
- **Documents** (`/investor/documents`): business plan, financial forecast, pitch deck, feature decks and any section an Admin adds, each at its latest version with its date. A PDF opens through `/investor/documents/<id>` (the database checks the session), then a 5-minute signed link `/investor/file/<version>` (`no-store`, `no-referrer`, `noindex`); a deck may be an https link.
- **Updates** (`/investor/updates`): document notices (marked read when seen) and What's new from the release notes (`src/content/deck-updates.json`, built from `docs/releases`), with the deny list: no other business, vendor, tool, cost or build talk.
- **Admin > Investors** (`/admin/investors`): add an investor (emailed the portal link, valid 3 days), send a new link, pause or let in again; add a document (PDF under 20 MB, read from its bytes, or an https link), replace it with a new version (every version kept, each openable), hide or show it. Admins only: no staff role reads investor records, so no staff portal gets a copy.
- **Emails**: sign-in link, invitation and "New document" / "New version" to every active investor once per version, in this business's branding (name, colour, logo, footer), through the outbox. A portal notice per investor per version.

## Security

Seven tables in `app` with row-level security, no browser grants; one entry `app.investor(p_name, p)` for the server role only, every name on its allow-list; Admin checks in the database (`app.investor_assert_admin`); audit rows for every Admin change and sign-in; rate limits on the visitor call. The ready documents are never committed (the repo is public): an Admin uploads them after deploy from the owner's investor documents folder.

## Tests

`db/tests/99_investor_portal.sql` (the kit's `sql/tests/13_investor_portal.sql`), `packages/kit/src/investor/investor.test.ts` (hashes only, cookie flags, signed links refused when changed or for another version, feed deny list, branded emails).
