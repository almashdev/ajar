# A business claims its page (REQ-112)

- **Claim this business** on every shop page without an owner, on the website and in the app, opens `/claim?shop=`. The rules are in the kit (`claim`); this migration is its SQL template with Ajar's hooks.
- Proof: a one-time link to the address the shop shows on its own website, or to an address at the same domain. Anything else waits for a person, who calls the number on the shop's website or reads a document. Free mail domains never count as the same domain. The answer to the visitor is always the same.
- The link opens three saved steps: details, a password, the terms. No account is signed in before the last one. Requests that waited are then on the leads page.
- An unfinished claim gets a reminder on day 2, 5 and 10, at most one email a day, then a task for a person. It stops on a claim, on "I did not ask for this" and when the shop is removed.
- Staff see each claim and its proof under Rental businesses. An Admin undoes a wrong claim: the page is free again, the sessions end and what was entered is removed.
- The link in the invitation email keeps working and opens the same steps. A press no longer opens the account by itself.
- `source_claim` stays for the image before this one only; remove it in a later release.
- There is no code by phone: the shared line sends texts signed by a person, and most published numbers are landlines.

## For Support
- Rental businesses has a new part, Claims: who asks for a shop page, and the proof.
