# A business claims its page (REQ-112)

- **Claim this business** on every shop page without an owner, on the website and in the app, opens `/claim?shop=`. The rules are in the kit (`claim`); this migration is its SQL template with Ajar's hooks.
- Proof: a one-time link to the address the shop itself wrote on its own website, or to an address at the same domain. Anything else waits for a person, who calls the number on the shop's website or reads a document. Free mail, internet provider and hosting domains never count as the same domain, and an address at a website inside another one (a path) does not either. The answer to the visitor is always the same.
- The link opens three saved steps: details, a password, the terms. No account is signed in before the last one. Requests that waited are then on the leads page.
- Visitors write on websites too. An address at a mail provider counts only when it is the only address on the pages that were read, and it stands in the shop's own data for machines, or as a link or in the foot of a page with no sign of comments, reviews or a guest book. Otherwise a person checks. The reader (version 5) reads every website once more to know this, so until then such an address waits for a person.
- Shops with different pages on one host (a booking portal) share no address: what the reader found on one page is not written down for the others, and what was written down that way before is removed. A page on somebody else's host proves only what stands on it or below it. A shop that is hidden or removed still counts as another one with the same website.
- The map import keeps the whole website address. Before, one with a question mark or a long path was cut to its front page, which made it look like a whole domain. Rows cut before cannot be recognised in the database. The next import reads the same map release once more, puts the whole address back, and because that is another address, a person checks the claims of those shops. Until that import has run they still look like a whole domain.
- Each person who asks for a page gets a key of their own, and a document replaces only one sent with the same key. Staff see all of them, ten at most for a claim.
- An older note that asks for a shop: staff call the shop, write who answered, and the link goes out by email. Staff no longer see it, because whoever has it signs in as that person. Links that were shown before this release stop, and their notes are open again.
- A link nobody opened gets no second email, because a stranger may have typed the address: it becomes a task for a person on day 2.
- A claim whose link was opened gets a reminder on day 2, 5 and 10, at most one email a day, then a task for a person. It stops on a claim, on "I did not ask for this" and when the shop is removed.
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
- Before the deploy: a kit version that holds `claim` (0.72.0 and 0.72.1 do not), and the website reader of the server's sourcing job at version 5 (`infra/jobs/ajar` in the platform repository). This migration sets `sourcing_reader` to 5: an older job would read every website again on each run.

## For Support
- Rental businesses has a new part, Claims: who asks for a shop page, and the proof.
- Notes about shops: Send the claim link asks who answered, and emails the link.
