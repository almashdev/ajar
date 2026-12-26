# Nobody waits without an answer, and a job says what it did (REQ-112)

Found by repeating today's investigations of the reference platform on Ajar: gaps read in the code and tried, 289 pages at seven phone widths, the website beside the app.

Before:
- A chat that waited for a person closed by itself after 30 minutes. The visitor never got an answer.
- The To do "waited without a reply" stayed open after the reply.
- An email about today could go out tomorrow. A refusal of the email provider was seen late.
- The site and the agents could write to a customer that a person looks after.
- An ID waited with only a To do. The pickup check started blank.
- A job said "finished" with nothing done, and some hid a failed step.

Now (0228):
- A waiting chat stays open. After 3 hours (setting) Support and Admin hear it again, and a visitor who left an email gets one note, in the day.
- An email about a passed moment stops (setting, by template). A provider that refuses us is told to the Admins with its own words.
- Staff can set "Only a person writes to them" on an account. Sign-in, money, request and booking notices still go.
- Agents never promise free days, a credit, a refund or a paused charge, never say nobody is here, never say wait to sign or pay.
- Phone alerts that are not urgent wait from 22:00 to 08:00 (settings). A member's own choice goes first; messages of the other person go at once.
- An ID that waits alerts Trust and Safety and Admin at once, day and night, and again after an hour.
- The lister's pickup check offers the photos and answers of the last return (never its notes): "This is accurate", or take your own. A copied photo keeps its day.
- Photo words follow the title. A caller is the account that confirmed the number.
- Site health shows when each job last did work. IndexNow, deposit releases, refunds, texts, old pictures, exchange rates and notes report a failed step. A note subject that fails rests a day. Once a day the card page is checked for unknown scripts and missing protections.
- An account and a rental say when no email reaches a person (it bounced, or they marked us as spam), so staff call or text.
- Kit 0.104.2: a text box no longer jumps when you leave it. With "reduce motion" on, the next press missed.
- A social caption opens with the words people search for ("Rent tools near you", "Rentals in Toronto").
- A cart no longer gets the picture of a wheelbarrow.
- Phones: the listing editor, category tiles, member tables, compare, setup cards and list selects fit from 320 px. The app's Visitors words and switches match the website.

Test: `db/tests/99_zzzzzzzzzzzzzzzzzzzzzzz_no_silent_waits.sql`, `src/features/pay/page-faults.test.ts`, `src/server/jobs/did.test.ts`.
