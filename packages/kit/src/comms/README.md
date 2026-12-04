# @almash/kit/comms
The shared phone line. All Almash businesses except CarmaCars share ONE number. The line does not guess the business.
- Every call rings everyone on duty (`ringList`). The greeting is the staff member's own name and no business name (`greeting`).
- One thread per phone number. The caller is one person across ALL businesses.
- Routing is by which business database the number exists in (spec 10b): on every call and text, `lookupAll` asks each business's customer records (a slow or failing business is reported as unreachable, never blocking). One match: auto-tag that business and open its record and scripts tab. Several: show each record (`recordTabs`), default to the business with the most recent open item, staff can switch. None: a new caller, untagged; staff tag the business with one tap when a lead or job is made (`tagChoice`).
- The business is a TAG on a lead, job, booking or note (`brand` / `brand_id`). Untagged is allowed.
- `calls.ts`: the pop-up model. `LiveCall` carries the `match` (each business's record with its open leads, jobs and bookings), past call and text counts and `notes`; `itemsView` and `notesView` label each with its business. `scriptTabs` gives one script tab per business (plus a shared tab) with the matched business active; staff can switch.
- `messages.ts`: texts are signed with a person's name (`composeText`); a text a business sends adds that business's name (owner rule 2026-11-25, its own branding), a text to an unknown caller has the name only. STOP opts the number out of all marketing texts from every business (`applyKeyword`, `maySend`); transactional texts about an open job or booking still go through.
- `missedCallText`: once a day per number, no sends in quiet hours, signed with a person's name. It answers their call, so a marketing STOP does not block it.
- `quo.ts`: verifies the Quo webhook on the raw body (current `webhook-signature` and legacy `openphone-signature`, several secrets for a rotation) and reads calls, texts, recordings, transcripts, summaries and voicemails (`parseQuo`, `quoStatus`). `quo-api.ts`: Quo's API (send a text, numbers, `ensureWebhook`, contacts, call media). `quo-contacts.ts`: `syncContacts`, one polite run of the Quo contacts sync (ported from CarmaCars 0190). `quo-samples.ts`: Quo's documented sample deliveries for tests. `sms.ts`: Twilio-compatible send, E.164, fake.
Wire up:
- sql/telephony.sql.tmpl; one `app.brand` row per business (its label and scripts).
- `/api/webhooks/quo`: verify, `parseQuo`, `app.phone_thread_for(number)`, store the call or message, apply STOP and START with `app.phone_keyword`, bump the live topic `calls`.
- Give `lookupAll` one `Lookup` per business, each calling that business's internal API (find the customer by E.164 number, return its open leads, jobs and bookings); read `app.phone_note` for notes; the pop-up polls (`CALLER_POLL_MS`).
- The tag tap writes `brand_id` on the lead, job or note.
- Lead forms pass `brand` to `cleanLead` as an optional tag; visitor events may carry `brand` for `intentScoreByBrand`.
