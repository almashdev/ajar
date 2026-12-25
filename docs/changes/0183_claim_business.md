# A business claims its page (REQ-112)

- **Claim this business** on every shop page without an owner, on the website and in the app, opens `/claim?shop=`. The rules are in the kit (`claim`); this migration is its SQL template with Ajar's hooks.
- Proof: a one-time link to the address the shop shows on its own website, or to an address at the same domain. Anything else waits for a person, who calls the number on the shop's website or reads a document. Free mail, internet provider and hosting domains never count as the same domain, and an address at a website inside another one (a path) does not either. The answer to the visitor is always the same.
- The link opens three saved steps: details, a password, the terms. No account is signed in before the last one. Requests that waited are then on the leads page.
- An unfinished claim gets a reminder on day 2, 5 and 10, at most one email a day, then a task for a person. It stops on a claim, on "I did not ask for this" and when the shop is removed.
- Staff see each claim and its proof under Rental businesses. An Admin undoes a wrong claim: the page is free again, the sessions end and what was entered is removed.
- The link in the invitation email keeps working and opens the same steps. A press no longer opens the account by itself.
- Only the website a shop came in with proves anything (`source_business.site_first`). When the map later names another website, no link goes out by itself and no invitation is sent: a person checks, by a number from another source. Whoever changed the website also controls what it shows, so an old phone number or address on it is no second sign.
- History before this release was not written down. A shop keeps the automatic link when the map release that was read last was already out when it came in, and no run of the live map in its province came after it; the others go to a person. The migration prints both numbers. To count again: `select site_first, count(*) from app.source_business where listed and website is not null group by 1;`
- After an undo every later claim of that page goes to a person. After a person refuses or ends a claim, the same address waits for a person for 30 days.
- An undo also closes the account that took the shop, holds what is not paid out yet and moves the rentals of that time to an account of Ajar support, so the wrong person sees no renter and draws no money. The To do says how much is held and what was sent already.
- A website address that hides another host (a name before an @, a backslash) proves nothing and is refused at the import.
- The email greets by name only after the inbox is proven. A link is checked again when it is opened. An address the website no longer shows stops being a proof at the next read.
- A deleted account gives the page back as it was, and the claim can still be undone.
- `source_claim` stays for the image before this one only; remove it in a later release.
- There is no code by phone: the shared line sends texts signed by a person, and most published numbers are landlines.

## For Support
- Rental businesses has a new part, Claims: who asks for a shop page, and the proof.
