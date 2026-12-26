# 0218 A text STOP also stops marketing email (REQ-132)

Done when: someone who texts STOP on the shared line gets no marketing email of Ajar either.

- From the shared kit (`comms`, sql `text-stop`, kit 0.95.0): the hub posts the whole list of numbers on STOP to `POST /internal/v1/comms/stops` (gateway call `text_stops_set`). START ends it. Email about a rental, a payment or the account still goes.
- `app.text_stop_phones` finds every number held for an address: members, enquiries, forms left alone, consents, chats, and invited businesses (their own address, an address we wrote to, a claim).
- Marketing email here is the holiday greeting, "finish your request" and the invitation to a business. All go through the outbox, whose guard asks `app.email_may_send`. A business on STOP also stays held and is not invited.
- The birthday credit email was filed as an account email. It now follows the marketing rule: none after an unsubscribe or a text STOP. The credit stays in the account.
- The holiday greetings wait until the hub has sent the list, and wait again when it was silent for a day. They stay switched off.
- After the release: `select app.text_stops_known()` is true within ten minutes.
- Tests: `db/tests/99_yp_promos_tips.sql`, `db/tests/99_zzzzzzzzzzzzzzzzzzzzz_invite_turn.sql`, `tests/e2e/run.mjs`.
- Rollback: put the previous site version back; the tables and functions may stay.
