# 0287: what they wrote, and who to answer first

- **The hub reads the person's words** (platform REQ-141). `/internal/v1/leads` carries `message` (one line, at most 500 characters) and `heat` (a whole number). `/internal/v1/orders` carries `message`, the note of the renter. A lead that wrote nothing says the item it came from. Both are null when there is nothing to say.
- **One rule for the heat of a lead** (platform REQ-046), in the database: `app.lead_heat_of`. The leads page, the app, **Take the next lead** and the hub read it. The rule that was computed in TypeScript is gone. The list is ordered before it is cut at 200, so an old lead whose contact is due stays at the top. Take the next lead gives the hottest lead, then the one who waited longest.
- **A chat that waits** shows the last three messages of that day in its To do, so "hello?" no longer hides the question.
- **Staff answer inside a conversation** between a renter and a lister: `request_message`, for Admin, Support and Trust and Safety, on the website and in the app. Both read it from the team and both get the email **A message from Ajar**. Phone numbers and emails are hidden. A closed request takes no message.
- **The pay page of a tip** reads the tip itself (`tip_view`). Before, it took the currency from the card payment and fell back to Canadian dollars, and it did not show that an e-Transfer was already reported, so a renter could send the money twice. The renter now gets a receipt by email, as the page says.
- **Cards off and another currency**: an Interac e-Transfer is in Canadian dollars only, and Finance cannot record another one. Every pay page and the list of open amounts now say to write to us for an amount in another currency.
- An agent's hand-back To do already opened the lead or the request itself (0149). A test now keeps it so.

Test: `db/tests/99_zzzzzzzzzzzzzzzzzzzzzzzzzzzzzz_staff_tools.sql`, `db/tests/99_zz_reply_words.sql`, `tests/browser/staff-tools.spec.ts`
