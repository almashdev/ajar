# Definition of done (owner, Nov 20). Applies to EVERY feature in every brand.
A feature is not done until all of these are true:
1. Notifications: every event the feature creates has
   - a branded email (in that business's own branding)
   - an in-app/push alert
   - a text where it fits
   - an entry in the user's notification preferences (locked if it's legal/money/security)
   This covers every portal type it touches: renter, owner, staff roles, investor, partner, Admin.
2. Design:
   - uses the existing design system/style kit only (tokens, components, motion tokens); no one-off styles
   - coherent with the rest of the portal
   - micro-interactions on every button (press, busy, success)
   - loading skeleton
   - empty and error states written in plain words
3. Layout: no squished/overflowing/clipped text at 320, 375, 768, 1280 and 1440 px, checked with Playwright screenshots on every new or changed screen (and on the native app screens where it applies). Long names, long numbers and French-length strings are tested too.
4. Works end to end:
   - unit + DB tests
   - an e2e test of the main path, including the notification being queued
   - Admin/staff mirror views where relevant (Admin upgrades go to the matching staff portals)
5. Guides and the academy are updated for the new screens; the release note / "What's new" line is written.
6. Evidence and audit: any money or fee carries evidence; every change is logged.
7. Design rules: design-rules-reels.md (from the owner's reels) applies to every UI.
