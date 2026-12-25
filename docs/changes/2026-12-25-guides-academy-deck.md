# The December 25 releases in What's new, the guides, the academy and the investor deck (REQ-126)

- What's new: one note for every staff member and one for each role (`roles` in `src/features/whats-new/notes.ts`; each person reads their own).
- Staff guide: who is waiting, one marketplace, deposits, data checks, leads from unfinished forms, bugs, What's new, social plan, Lens. Admin guide: terms notices, Lens, investors, the lists of cars and Boook.ca items on Site health. Member guide: finding an item with filters, a complete listing, blocking, emails and phone alerts, bring a friend.
- Academy: 18 lessons and one more question in each of the eight sections. No section has a new address, so nobody does a passed one again.
- Investor deck: what is built now (apps, ID checks, claims, live chat, the one list), counts of the live site with their day, and the two December entries of the investor news.
- The app: List your items has a calculator with a choice of item (it was one long sentence); a category stands apart from its examples; large text puts fewer cards side by side; the words under a drawing are "Example picture".
- `docs/handoff/GO_LIVE.md` names Airwallex for cards.

The guides and lessons load with the next learn content migration. Test: `src/features/whats-new/notes.test.ts`, `src/features/mobile/page-reader.test.ts`, `apps/ajar-native/src/adapt.test.ts`, `src/content/investor-news.test.ts`, `npm run learn:check`.
