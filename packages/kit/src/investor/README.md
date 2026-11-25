# @almash/kit/investor
The investor portal (reference platform release 50, 4300 and 4301): investors sign in with a one-time emailed link, read the business's **Documents library** (business plan, financial forecast, pitch deck, feature decks and any section an Admin adds; latest version with its date; PDFs through 5-minute signed links, decks as https links) and **What's new** (from the release notes, deny-listed). Admins add investors, documents and new versions (history kept), hide and show them; every active investor is emailed once per version in the business's branding, with a portal notice.

Wire up:
- Migration from `sql/investor-portal.sql.tmpl` (replace `{{STAFF_TABLE}}`, `{{STAFF_ACTIVE}}`, `{{STAFF_ADMIN}}`; a business whose outbox is not `app.notification_outbox` replaces `app.investor_mail_put`), SQL test `sql/tests/13_investor_portal.sql`. Add `app.investor(text, jsonb)` to the pinned callable list (service role only).
- A server module building `InvestorDeps`: `call` = `select app.investor(p_name => $1, p => $2::text::jsonb)`, the brand (name, origin, colour, logo, footer), `fileSecret` (`FILE_LINK_SECRET`, at least 32 characters), `slug`.
- Pages `/investor/sign-in` (`InvestorSignIn`), `/investor` (`InvestorDashboard`), `/investor/documents` (`InvestorDocuments`), `/investor/updates` (`InvestorUpdates`, then `investorNoticesRead`) inside `InvestorFrame`; routes `/investor/send-link` POST (`signInPost`), `/investor/in/[token]` GET (`linkGet`), `/investor/sign-out` POST (`signOutPost`), `/investor/documents/[id]` GET (`documentGet`), `/investor/file/[version]` GET (`fileGet`). The pages are `noindex`, closed in robots.txt, and gate before any `loading.tsx`.
- Admin page `/admin/investors` (`AdminInvestors` with server actions calling `adminSaveInvestor`, `adminSendLink`, `adminSaveDocument`, `adminArchive` with the verified staff id) and `/admin/investors/version/[id]` (`adminVersionGet`). Investors only: no staff role reads investor records, so there is no staff portal copy.
- The feed: `investorFeed(deckUpdates, { brands })` with the sister businesses' names, so no portal names another business.
- Styles: `@almash/kit/learn/learn.css` and `@almash/kit/investor/investor.css`.

The ready documents are never committed (the repos are public): an Admin uploads them after deploy.
