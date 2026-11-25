# Guide me coverage

Guide me (kit `guide-me`, migration `0082_bug_reports_guide_me.sql`) is in the staff header for every role and on the member's account page. Step files are `src/features/guide-me/flows/*.json`; `src/features/guide-me/flows.test.ts` checks each one with the kit's `checkFlows` (every `data-guide` name it points at is on a live screen). Runs are kept per person (`app.guide_me_run`); an Admin reads completions and drop-off with `app.guide_me_report`.

| Who | Workflow | Step file |
|---|---|---|
| Admin, Support, Trust and Safety | Review a listing (publish or send back) | `aj-review-listing.json` |
| Admin, Support, Trust and Safety | Follow a rental through pickup and return | `aj-rental-handover.json` |
| Every staff role | Report a bug | `aj-report-bug.json` |
| Admin | Triage a bug report | `aj-triage-bug.json` |
| Member (lister) | List an item | `aj-list-item.json` |
| Member (renter) | Follow your rent request | `aj-my-request.json` |

Not covered yet: ID checks and claims (Trust and Safety), Finance's money pages and the lister payouts page; they need their `data-guide` anchors next.
