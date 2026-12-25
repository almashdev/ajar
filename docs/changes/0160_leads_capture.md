# Unfinished forms and the phone box become leads (almash REQ-123)

- Migration 0160 adds the kit's lead part (kit leads 0.61.0): a contact typed into a form and not sent, and a number given to the phone box, become leads. Tables `app.lead_capture` and `app.lead_box_day`, closed to the browser and to the service role; the site calls them through the gateway.
- Forms: contact, list your items, rent request, question to a shop, wanted request, account, shop claim, on the website and in the phone app. Nothing is kept for a visitor who chose "essential" or whose browser sends Global Privacy Control, and nothing on a store of a lister. No account is opened for a typed address and no marketing consent is written for it.
- The phone box: after the free photos of a listing (4), with Skip for now, sign in, and a box for offers by text that is not ticked. The box for a full calendar has its switch and is ready for the calendar to call.
- Follow-up: the team gets a new lead alert; a claim without contact ends after 15 minutes; a lead nobody contacted becomes one To do after 30 minutes; a call, text, email or visit is written down with its result; a booking closes the lead as won. One email with a link to finish the form goes out after 60 minutes, one in all for a person, with a one-click unsubscribe, and never to someone who unsubscribed, switched news off, or to a shop that has not joined.
- Staff > Leads: filters (how they came in, whose, age, order, search), Take the next lead, outcomes, and how the phone box does on the dashboard. Admin, Support and Marketing (Sales in the hub) have them. Marketing still sees only its own leads and takes the next one without choosing.
- Every switch and time is in Admin > Settings > Leads. Kept contacts are deleted after 180 days; deleting an account deletes them at once, and a copy of a member's data names them.

Test: `db/tests/99_z160_leads.sql`, `src/features/leads/names.test.ts`, `tests/e2e/run.mjs`.
