import type { ReleaseNote } from '@almash/kit/whatsnew';
import type { Role } from '../staff/menu.ts';

/** `roles`: the note is for these roles only; without it, for every staff member. */
export type StaffNote = ReleaseNote & { roles?: Role[] };
export const notesFor = (role: string): StaffNote[] => STAFF_NOTES.filter((n) => !n.roles || (n.roles as string[]).includes(role));

// What staff see once after a release (newest by date). Add a note when a release changes what staff do; the release name is unique.
export const STAFF_NOTES: StaffNote[] = [
  { release: 'p2027-01-02-deposit-invoice', date: '2027-01-02', summary: 'A held deposit can pay an invoice.', roles: ['admin', 'finance'],
    items: [
      'Invoices: type the number of the rental and tick Use the held deposit. We take what the invoice needs, at most what is held. It is collected when you send the invoice, after the rental is closed.',
      'While a draft uses a deposit, it does not go back and a claim cannot take it. Cancel the draft and it is as before. Cancel a sent invoice and the money goes back as a refund.'
    ] },
  { release: 'p2027-01-02-documents-chased', date: '2027-01-02', summary: 'Documents to sign are chased by themselves.',
    items: [
      'Documents to sign: who has not signed gets a reminder after 2, 5 and 10 days. Four days later you get a To do to call them.',
      'Offers by email: nobody gets two within two days. The second one waits for its turn.'
    ] },
  { release: 'p2027-01-02-money-desks', date: '2027-01-02', summary: 'Invoices, lister statements, expenses and payments by hand.', roles: ['admin', 'finance'],
    items: [
      'Invoices: write an invoice to any person or company. They get a link to read and pay it. You press Send, and you press Send a reminder.',
      'Lister statements: draft a month, check each one and send it. The lister finds it in the account. Money that came in after a payout is listed there: pay it at the bank, then press I paid it.',
      'Expenses: add what we spend with the receipt, who paid and what is paid back, and keep the subscriptions in one list. It goes to the books by itself.',
      'Money: record cash, a cheque, a bank transfer or one payment for several rentals. A payment on the wrong record is moved, also when it was cash.',
      'To do: an e-Transfer that a customer reported and that is not here after two days.'
    ] },
  { release: 'p2027-01-02-quotes-and-changes', date: '2027-01-02', summary: 'Quotes in one step, and changes that wait for a yes.', roles: ['admin', 'support', 'trust_safety', 'marketing'],
    items: [
      'Rent requests: Make a quote shows what the renter gets and what is missing before you send it. Keep a draft when you are not ready.',
      'Rent requests: Ask for a yes first sends a change to the renter or the lister. Renters and listers can ask each other too.',
      'Rent requests: Add days for the renter and Ask the renter to pay, for a renter who calls.',
      'Marketing opens Rent requests now: what is not booked yet, and the rentals they look after. Marketing can also book for a renter.',
      'Support and Trust and Safety: Put a step right changes or takes back a pickup or a return, with a reason. Nobody is told.'
    ] },
  { release: 'p2027-01-02-call-first', date: '2027-01-02', summary: 'Call first, booked calls and no more forgotten phone numbers.', roles: ['admin', 'support', 'marketing'],
    items: [
      'Leads: when a person left a number and no message, take the lead and call before you write. Who wrote to us is answered at once, as before.',
      'Leads: who left only a phone number comes back as a To do after 1, 2 and 4 days when nobody picked up. After four tries we stop.',
      'Leads: Booked calls lists the calls people booked with us. It fills once an Admin lets people book.'
    ] },
  { release: 'p2027-01-02-email-everybody', date: '2027-01-02', summary: 'One email to everybody who agreed, checked by a second person.', roles: ['admin', 'marketing'],
    items: ['Promo codes: Email everybody shows how many people agreed to news and offers. Write the email, choose the day and ask for approval. A colleague from Marketing or an Admin approves it, and you can stop it.'] },
  { release: 'p2027-01-02-lead-finders', date: '2027-01-02', summary: 'Lead finders have a page.', roles: ['admin', 'finance'],
    items: ['Lead finders: an Admin lets a member bring us businesses for a fixed fee. When one lists, Finance gets a To do with the fee. Send it the usual way, then press I paid it.'] },
  { release: 'p2027-01-02-numbers', date: '2027-01-02', summary: 'Phone numbers of customers are shortened for Finance and Marketing.', roles: ['finance', 'marketing'],
    items: ['You see the last two digits. Press Call to call on the shared line, or Show the number when you need it: that is in the log with your name.'] },
  { release: 'p2027-01-02-lister-papers', date: '2027-01-02', summary: 'Listers send documents, and you answer them.', roles: ['admin', 'support', 'trust_safety'],
    items: [
      'Lister documents: approve proof of ownership, insurance and other papers, or send them back with what to change. The lister gets an email.',
      'Accounts: you see the documents, the second sign-in address and the joined accounts of a member. A member changes their own address under Sign-in addresses.'
    ] },
  { release: 'p2027-01-02-supplier-quotes', date: '2027-01-02', summary: 'Prices of suppliers side by side.', roles: ['admin', 'support', 'marketing'],
    items: ['Supplier quotes: write down each answer and compare. Do next shows the steps that are due and the answers that are late. A lead has a link to it.'] },
  { release: 'p2027-01-02-look-and-join', date: '2027-01-02', summary: 'Look at an account, join two accounts, and program terms.', roles: ['admin'],
    items: [
      'Accounts: Look at this account shows every page as the member sees it. Every change is refused, and it ends after 15 minutes.',
      'Accounts: Join with another account puts two accounts of one person together. Say how you know that both are theirs.',
      'Program terms: a draft for listers to sign. Nobody is asked until a lawyer has read it and you turn it on in Settings.'
    ] },
  { release: 'p2027-01-02-evening-and-week', date: '2027-01-02', summary: 'An evening and a weekly summary for each role, when you switch them on.', roles: ['admin'],
    items: [
      'Settings, notices: switch on the evening email (today and tomorrow) or the Monday email (last week next to the week before). Each role gets its own lines. Both are off now.',
      'Emails about a booked rental carry a calendar invite. A change or a cancellation updates the calendar. You can switch it off in the same place.'
    ] },
  { release: 'p2027-01-02-serial-numbers', date: '2027-01-02', summary: 'Serial numbers on pickup and return checks.', roles: ['admin', 'trust_safety', 'support'],
    items: [
      'Claims: a pickup or return check can have a serial number, read by the camera or typed. It says when it is not the number the lister saved or the one read at the pickup.'
    ] },
  { release: 'p2027-01-02-one-inbox', date: '2027-01-02', summary: 'One inbox for the chat, emails, forms and missed calls.',
    items: [
      'Inbox: one conversation a person, who waits comes first. Answer there, and the reply comes back to the same conversation. You see what your role may see.',
      'Inbox: a typed address is only suggested. Press Yes, link when you are sure who it is.',
      'Accounts: History shows messages, rentals, updates and site visits of a member in one list. Email a member from there or from a rent request.',
      'Messages between renters and listers are still under Messages.'
    ] },
  { release: 'p2027-01-02-set-aside', date: '2027-01-02', summary: 'Emails that were set aside have their own list.', roles: ['admin', 'support'],
    items: [
      'Leads: Set aside lists newsletters, receipts and other emails that need no answer, with the reason. Press This is a customer when one was put there by mistake: it goes to the inbox and gets our usual answer.'
    ] },
  { release: 'p2027-01-02-slow-pages', date: '2027-01-02', summary: 'Slow staff pages and failed jobs tell you themselves.', roles: ['admin'],
    items: [
      'To do: when a staff page opened slowly yesterday, you get one to do with the three slowest pages. Change what counts as slow in Settings, under Health.'
    ] },
  { release: 'p2027-01-02-today-screen', date: '2027-01-02', summary: 'A new Today screen, and one calendar for days.',
    items: [
      'Today: the greeting shows how many things need you, with your most used pages and the figures right under it. Press a line to open it.',
      'Days on the site and in your account are picked from one calendar. You can still type a day as 2027-01-18.'
    ] },
  { release: 'p2027-01-02-hottest-leads', date: '2027-01-02', summary: 'Leads come hottest first, with the reason.', roles: ['admin', 'support', 'marketing'],
    items: ['Leads: the person to contact now is at the top, and the line under the name says why. Choose Newest first under Order for the old order. It works on the website and in the app.'] },
  { release: 'p2027-01-02-team-message', date: '2027-01-02', summary: 'Answer inside a renter and lister conversation.', roles: ['admin', 'support', 'trust_safety'],
    items: ['Rent requests: Send the message writes to the renter and the lister together. Both read it on the rental page and get it by email. Phone numbers and emails are hidden.', 'To do: a chat that waits now shows the last three things the person wrote.'] },
  { release: 'p2027-01-01-during-the-rental', date: '2027-01-01', summary: 'Later returns, extra days and problems during a rental.', roles: ['admin', 'support', 'trust_safety'],
    items: [
      'Rent requests: Later return writes down a later time that the lister agreed to. Both sides get an email, and the late reminders wait for the new time. It works on the website and in the app.',
      'Rent requests: Back by shows the day and the time an item is due.',
      'A renter can report a problem while they have the item. You get an alert and a to do: call the renter.',
      'Extra days are agreed at once while they are available, and count once the renter pays. A lister can ask to be asked first.',
      'When the calendar of another site cannot be read, instant book on that listing is paused and renters send a request.'
    ] },
  { release: 'p2027-01-01-bank-etransfers', date: '2027-01-01', summary: 'e-Transfers find their rental, and a payment can be put right.', roles: ['admin', 'finance'],
    items: [
      'Money: e-Transfers from the bank shows each one with the likely rental chosen. Press Record, or put it aside with a reason.',
      'Money: An e-Transfer did not work tells the customer why and what is still to pay.',
      'Money: Put a recorded payment right takes a payment back, moves it to the right record or corrects its bank reference. The lister is not paid on money that was taken back. When it will never come, press Let it go and decide if the lister is still paid.'
    ] },
  { release: 'p2027-01-01-follow-ups', date: '2027-01-01', summary: 'Customers and listers hear from us at the right moment, without you.',
    items: [
      'A person who sends a form or leaves an email address in the chat gets an email at once that we have it. You answer the question.',
      'A renter is asked about an offer they have not answered, and again before it runs out. A lister can take an offer back.',
      'Both sides get a second reminder on the day, with the place and the first name of the other person.',
      'A new request or lead that nobody takes alerts the team again every half an hour in the daytime.'
    ] },
  { release: 'p2027-01-01-decide-listers', date: '2027-01-01', summary: 'Tell a lister why, or ask for more, from Lister profiles.', roles: ['admin', 'support', 'trust_safety'],
    items: [
      'Lister profiles: Do not approve asks for the reason, and the lister gets it by email. Ask for more sends your question and keeps the profile open. It works on the website and in the app.'
    ] },
  { release: 'p2027-01-01-gone-quiet', date: '2027-01-01', summary: 'Ask every quiet lead at once if they still need help.', roles: ['admin', 'support', 'marketing'],
    items: [
      'Leads: Gone quiet lists people we wrote to who have been silent for two days or more. Read the list, then press Ask them all. Each person is asked once.'
    ] },
  { release: 'p2027-01-01-money-owed', date: '2027-01-01', summary: 'See who still owes us, and plan a commission change ahead.', roles: ['admin', 'finance'],
    items: [
      'Money: Money owed to us lists every late amount. Renters are reminded every few days, and Finance gets the list by email each morning.',
      'Fees: a commission change has a day it starts. Its listers get an email, and Planned changes lists it until then.'
    ] },
  { release: 'p2027-01-01-pick-a-kind', date: '2027-01-01', summary: 'Renters can pick a kind, such as a drill or a party tent, and we pick the item.', roles: ['admin', 'support'],
    items: [
      'A task that says "Any drill at that price is fine" means the renter let us pick. If the shop says no, offer another one of the same kind at that price or lower.',
      'A request without an answer now goes on only to the same kind, and a dearer item only after the renter says yes.',
      'When a kind has nothing with a price near Toronto you get one task. It closes by itself.'
    ] },
  { release: 'p2026-12-26-caller-address', date: '2026-12-26', summary: 'Add the email address of a caller to their lead.', roles: ['admin', 'support', 'marketing'],
    items: [
      'Support and Marketing: a lead who called and left no email address has a field for it now, on the website and in the app. Ask for it, type it and press Save email address.'
    ] },
  { release: 'p2026-12-27-emails', date: '2026-12-27', summary: 'Emails to our addresses show up as leads and get an answer.',
    items: [
      'An email a customer sends to hello, support, billing or privacy is a new lead that says it came by email. It gets the first answer by itself, like a form. You take over what needs a person.',
      'The note on the lead says which number of theirs they name. If the number is not theirs, tell them nothing about it.',
      'A new lead gets its first answer in one to two minutes.'
    ] },
  { release: 'p2026-12-26-request-steps', date: '2026-12-26', summary: 'A renter requests an item in two short steps: dates, then details.',
    items: [
      'The item page says only "Request this item". It no longer says who contacts the shop or how.',
      'Old /ask links open the new /request page.'
    ] },
  { release: 'p2026-12-26-phone-buttons', date: '2026-12-26', summary: 'A customer\'s account on a phone has buttons along the bottom, like the app.',
    items: [
      'The buttons are Home, Search, My Ajar, Updates and More. When you help someone on a phone, "More" opens every page of the account.'
    ] },
  { release: 'p2026-12-26-chat-cards', date: '2026-12-26', summary: 'The live chat shows items for rent as cards, and you see what a visitor liked.',
    items: [
      'A visitor who asks what we have gets cards with View, Ask about this, I like it and Not for me.',
      'Open the chat: Likes and Not for them stand beside it. Offer what they liked.'
    ] },
  { release: 'p2026-12-26-nobody-waits', date: '2026-12-26', summary: 'A waiting customer stays on your screen until a person answers.',
    items: [
      'A chat that waits for a person is no longer closed by itself. After three hours you are alerted again.',
      'An account has a new choice: "Only a person writes to them". Reminders, news and agents then stay quiet for that customer.',
      'A rental or an account says when emails to a person do not arrive, so you can call or text.',
      'At a pickup the check starts from the photos and answers of the last return.'
    ] },
  { release: 'p2026-12-26-find-choice', date: '2026-12-26', summary: 'Type to find a choice in every long drop-down list.',
    items: [
      'Open a list with more than a few choices and type part of the name. It works on the website and in the app, on a phone and on a computer.'
    ] },
  { release: 'p2026-12-26-ask-through-ajar', date: '2026-12-26', summary: 'Renters ask through Ajar, and the business never gets their details.',
    items: [
      'A renter asks for a rental shop\'s item on Ajar, with no account needed. No page shows the shop\'s phone or website.',
      'Support: Shops to phone shows the renter\'s name, phone, email and needs. Never give the shop any of them.',
      'Support: a yes puts the request under Bookings to finish, with a task. Call the renter and confirm the price and pickup.'
    ] },
  { release: 'p2026-12-26-price-check', date: '2026-12-26', summary: 'A price far below the agreed one is checked before it goes out.',
    items: [
      'Support and Trust and Safety: a rental price more than 30 percent below the agreed one needs an Admin.',
      'Support: so does a rental booked by phone at more than 30 percent below the price of the listing.',
      'A lister who offers far below their own listing is asked once whether the price is right.',
      'Admins: change the percent in Settings.'
    ] },
  { release: 'p2026-12-26-follow-up', date: '2026-12-26', summary: 'See and undo what an agent changed.',
    items: [
      'Admins: Agents setup lists each change an agent made, with what it was before and Undo.',
      'The Support agent can look up a code that a person typed and say whether it works today.'
    ] },
  { release: 'p2026-12-26-lists', date: '2026-12-26', summary: 'Find, filter and sort every list, and search everything from the menu.',
    items: [
      'A list with 8 rows or more has a box to find a row, filters such as Status, and the order. The site remembers your order on every device.',
      'The box at the top of the menu finds people and numbers too: type a name, a rental number or the end of a phone number.',
      'A long list opens with 50 rows. Press Show more for the rest.',
      'What\'s new no longer opens over an offer, a payment or a pickup check. The Guide me card is one line when you leave its page.'
    ] },
  { release: 'p2026-12-26-sign-docs', date: '2026-12-26', summary: 'Send any PDF to be signed, and get it back with its certificate.',
    items: [
      'Everyone: open Documents to sign, add a PDF and up to 10 people. Type a name to find a member or a rental business. The page finds the places to fill in and to sign.',
      'Each person gets an email with a private link and signs on a phone or a computer. Send a reminder from its page, once a day at most. When all have signed, everyone gets the signed PDF with its certificate.',
      'Write what your desk does next: it becomes a to do once the last person has signed.',
      'A rental\'s own agreement stays on the rental.'
    ] },
  { release: 'p2026-12-26-app-voice', date: '2026-12-26', summary: 'Say it instead of typing it, and members open their rentals with no signal in the app.',
    items: [
      'In the app, press Speak instead of typing under a long box, or Fill by voice on a long form. Read the words before you save. This needs the next version from the store.',
      'A member opens a rental, a listing or the calendar again with no signal. A line says when it was loaded. Money, ID and chat wait for a signal.',
      'A renter of a paid rental has Directions to the pickup area on the rental.'
    ] },
  { release: 'p2026-12-25-greetings', date: '2026-12-25', roles: ['admin', 'support', 'marketing', 'finance'], summary: 'Members get a greeting on each holiday, with a small code and points.',
    items: [
      'Promo codes has a new part, Holiday greetings: every holiday with its words, its next day and how many people the last one reached.',
      'The gift is 5% off, up to $50, for 14 days, and 100 reward points. A code works once for each person. Ajar pays the discount.',
      'Only members who agreed to marketing email get it. Not someone who owes money or has an open claim or dispute.',
      'Admins change the words, the days and the gift there. Nothing goes out until our mailing address is in Settings.'
    ] },
  { release: 'p2026-12-25-still-to-pay', date: '2026-12-25', summary: 'Renters see what is still to pay, and staff can change a rental after it is agreed.',
    items: [
      'My account, the rental and the app list everything a renter has open under Still to pay, each with its own Pay button. The older link closes when they press Pay again.',
      'Change the days or the price on a rent request. Before payment the renter pays the new total. After payment the rest goes under Still to pay, or one refund waits for approval.',
      'Untick the email to change something quietly. Email the last change sends it later. Your message to the renter is always in the email.',
      'A lister can change an offer that waits. Only the last offer can be accepted.',
      'Extra days cost the price a day the renter booked at, and each day is charged once.'
    ] },
  { release: 'p2026-12-25-app-search', date: '2026-12-25', summary: 'Search and Call are at the top of the app, and a bug report takes many pictures at once.',
    items: [
      'In the app, Accounts, Leads and Rent requests have a search field under the title. This needs the next version from the store.',
      'A lead, an account and a rent request have Call at the top in the app, over the shared line.',
      'Report a bug takes many pictures at once, on the website and in the app. Send it and carry on: it goes by itself when its pictures are in.'
    ] },
  { release: 'p2026-12-25j', date: '2026-12-25', summary: 'Good to go before a start, and deposits that wait for a person.',
    items: [
      'A request says Good to go or Not yet, with only what is missing. The pickup check of both sides says it too, without private details of the other.',
      'A rental that starts within a day and is not ready makes one To do and an alert that comes back. So does somebody who writes "I\'m here" and gets no answer. Both close by themselves.',
      'A refused deposit is tried again by itself, and the renter can use another card on their rental page. The renter gets one email, not one for each try.',
      'A deposit does not go back while a claim is open, money is owed or somebody wrote about damage. Read it on the request and press Not damage to charge, or open a claim. An Admin can release it with a reason.',
      'ID checks: choose what is wrong, and the renter is asked only for that picture. An ID that runs out before the rental ends is not enough.',
      'A pickup or return that nobody recorded is asked for by itself, first to the lister, then to Trust and Safety.'
    ] },
  { release: 'p2026-12-25-id-photos', date: '2026-12-25', summary: 'An ID photo nobody can read is asked for again at once.',
    items: [
      'The site looks at each ID photo as it arrives. One that is too dark, blurred or small is asked for again at once, and the member reads why.',
      'It asks once a day for each side. The next photo comes to you as it is, so nobody is stuck.',
      'Nothing is approved or refused by the site: a person still decides on ID checks.'
    ] },
  { release: 'p2026-12-25i', date: '2026-12-25', summary: 'One To do for each person, and To dos that close by themselves.',
    items: [
      'Two reasons to contact the same person now make one To do. The other reason shows after "Also:". Do them all in one contact.',
      'Work an agent handed back closes by itself once somebody answered the person.',
      'A To do goes to the role that can do it. An Admin only gets what no other role may do.',
      'You get an alert when an Admin says yes or no to a refund you asked for.',
      'Admins: a bug report opens again if the fault comes back after the fix.'
    ] },
  { release: 'p2026-12-25h', date: '2026-12-25', summary: 'Photos go up many at a time, while you carry on.',
    items: [
      'Members choose many photos at once from their phone for a listing, a pickup or return check, a check-in visit and a charge, on the website and in the app.',
      'Photos are sent in the background. A check that was finished while photos were on their way finishes by itself when the last one is in. Until then it does not count as finished.',
      'Trust and Safety: evidence for a charge takes many photos and PDFs at once.',
      'ID photos are never kept on the device of the renter.',
      'In the app this needs the next version from the store. Older versions work as before.'
    ] },
  { release: 'p2026-12-25g', date: '2026-12-25', summary: 'A number in the menu goes away once the thing is opened.',
    items: [
      'An alert is read when you open it or the page it is about, on every device. Your colleagues still have theirs.',
      'A live chat that one of you opened no longer counts in the menu, until the person writes again. Today lists it until somebody answers.',
      'A pay link takes the payment, also when it is opened again hours later. When the card form does not open for a renter, one task and one alert tell you.'
    ] },
  { release: 'p2026-12-25f', date: '2026-12-25', roles: ['admin', 'support', 'marketing'], summary: 'Shops claim their page by themselves, with a link to the address on their website.',
    items: [
      'Every shop page that has no owner shows Claim this business, on the website and in the app.',
      'The shop checks its details, chooses a password and signs the terms. Requests that were waiting are in its account at once.',
      'Rental businesses, part Claims, shows each claim and the proof. Needs a check means: call the number on the website of the shop, never one the person gives you. If the claim says that the website changed, take the number from another source.',
      'Only an Admin can undo a claim. The page is unclaimed again and what the wrong person entered is removed.'
    ] },
  { release: 'p2026-12-25e', date: '2026-12-25', roles: ['admin', 'support', 'trust_safety'], summary: 'Reviews also shows the questions that members ask on listings.',
    items: ['Trust and Safety and Admin can hide a question that breaks the rules. The lister cannot bring it back.'] },
  { release: 'p2026-12-25d', date: '2026-12-25', summary: 'The Ajar app sends staff alerts to your phone, and has a widget.',
    items: [
      'Sign in to the app with your staff account and allow alerts. You get the alerts of your own desks, and a press opens the page.',
      'The widget shows the numbers of your desks. Hold the app icon for shortcuts.',
      'Members see their next pickup or return in the widget, and on the Lock Screen of an iPhone on that day.',
      'These parts need version 1.1.0 of the app.'
    ] },
  { release: 'p2026-12-25c', date: '2026-12-25', summary: 'Items of rental shops now show the photos of the shop\'s own website.',
    items: [
      'Each photo loads from the shop\'s website and carries its name and a link. An example picture, with that word on it, shows where a shop has none.',
      'A shop can remove its photos at once: with the link in our email, or under Shop page.',
      'Rental businesses: a note that asks us to remove the photos has the button Take the photos off. The shop stays.',
      'Rental businesses also counts the items with a photo, and the shops that said no.'
    ] },
  { release: 'p2026-12-25b', date: '2026-12-25', summary: 'Everything to rent stands in one list, with filters, and each page tells a renter more.',
    items: [
      'The home page and every browse page show the items of members, rental shops, CarmaCars.ca and Boook.ca in one list, nearest first. Filters narrow it, on the website and in the app.',
      'The page of a member\'s listing shows the available days, all prices, what is included, the pickup area and who rents it out. Renters can ask the lister a question there. When we do not know something about a shop\'s item, the page says to ask.',
      'The items of rental shops come from their own websites, with the price the shop shows there. A drawing under an item says "Example picture": it is not the exact item.',
      'A renter now always reads the truth about a request: a shop that has not joined Ajar is contacted by a person on our team, and the page says so.',
      'The guide and the academy have new chapters and lessons. Nobody has to do a passed section again.',
      'Read these notes to the end, then press Got it.'
    ] },
  { release: 'p2026-12-25-support', date: '2026-12-25', roles: ['support'], summary: 'For Support: more leads, and renters to phone for.',
    items: [
      'A person who began a form and did not send it, or who left a number to see more photos, becomes a lead. Press Take the next lead, make contact soon and save What came of it.',
      'A request with no answer goes to the next nearest similar item by itself. Rental businesses lists the shops to phone for a renter: press what the shop said and the renter is told at once.',
      'Requests and quotes shows what people looked for and did not find.',
      'Rental businesses shows notes from shop owners: a claim, a correction or a wish to be left out.',
      'Members can block each other. Pass on what a booked rental needs, and do not say that someone was blocked.'
    ] },
  { release: 'p2026-12-25-trust', date: '2026-12-25', roles: ['trust_safety'], summary: 'For Trust and Safety: held payouts, refused items and blocking.',
    items: [
      'A payout to an account with strong warning signs is held by itself and you get a to do. Only an Admin lifts it.',
      'A listing title that names a weapon, a drug or another forbidden thing is refused at once. The same word in the description sends the listing to a person.',
      'Members can block each other on a request, a listing or a shop. The other person is not told.',
      'Data checks lists accounts with a detail to fix: an ID that expired, or a pickup address in another province.'
    ] },
  { release: 'p2026-12-25-finance', date: '2026-12-25', roles: ['finance'], summary: 'For Finance: gift cards, held payouts and cancelled rentals.',
    items: [
      'Members buy gift cards. Wallets lists them, and you can cancel one that nobody has used.',
      'A payout held by the risk check says why. Only an Admin lifts it.',
      'A cancelled rental gives back every payment made for it, and wallet credit is spent once only.',
      'Money has a form for an e-Transfer that arrived. Each bank reference works once.',
      'Bring a friend gives a friend money off and the member wallet credit. It is off until an Admin turns it on.'
    ] },
  { release: 'p2026-12-25-marketing', date: '2026-12-25', roles: ['marketing'], summary: 'For Marketing: more leads, and tools to see what visitors do.',
    items: [
      'A person who began a form and did not send it, or who left a number to see more photos, becomes a lead. Press Take the next lead, make contact soon and save What came of it.',
      'Rental businesses shows shops all over Canada, and which invitations are ready. No invitation goes out until an Admin turns them on.',
      'Lens on Visitors shows where people click and get stuck. Social plan writes next month\'s posts for you to check.',
      'Holidays ahead on Promo codes plans a code for each public holiday.',
      'Bring a friend is built and off until an Admin turns it on.'
    ] },
  { release: 'p2026-12-25-admin', date: '2026-12-25', roles: ['admin'], summary: 'For Admins: what is on, what is off and what needs you.',
    items: [
      'Off until you turn it on in Settings: invitations to rental shops and Bring a friend. The agents are switched on in Agents setup, each after its training.',
      'Unsent forms and the phone box on photos make leads. The switches and times are in Settings, Leads.',
      'The cars of CarmaCars.ca and the items of Boook.ca arrive by themselves. Site health has a line for each list, and you get an alert when one stops.',
      'A payout held by the risk check waits for you. Payout approvals lists those that did not go.',
      'Every notice to a member now has a decided phone alert, and members choose what reaches them.',
      'A member who posts a car can send it to CarmaCars.ca from the listing page, after a clear yes.'
    ] },
  { release: 'p2026-12-25', date: '2026-12-25', summary: 'Every staff role has an agent that can do ordinary work.',
    items: [
      'Agents is a new menu item: ask the agent of your role to do a piece of work, and read its answer there.',
      'An agent answers people who wait and works ordinary to-dos. It never moves money.',
      'A to-do that says it needs a person comes from an agent, with the facts and the one thing to decide.',
      'Every agent is off until an Admin switches it on.'
    ] },
  { release: 'p2026-12-24b', date: '2026-12-24', summary: 'Visitors now opens with a Live map: who is on the site, on a street map.',
    items: [
      'Visitors shows a street map of who is on the site now, today and in the last 7 days, with leads and rentals. It is for Admin, Support and Marketing, and it is in the app too.',
      'Press a pin or a line in the list to see the page a person reads and open the lead or the rental.',
      'Admin: Payout approvals lists each payout that did not go, with Release and Cancel the payout.',
      'A payout that was on hold and is released is asked for again, and closing an old e-Transfer to-do no longer marks a tried payout as sent.'
    ] },
  { release: 'p2026-12-24', date: '2026-12-24', summary: 'Your menu shows your job only, and Today starts with what is waiting.',
    items: [
      'The menu is grouped by job. Type a name in Find a page, or press the / key, to jump to it.',
      'Today starts with Needs you now: each line opens the desk where the work is.',
      'On a phone, every table shows its rows as cards with labels.',
      'A sound and a desktop message can tell you about a new alert. The switches are at the foot of the menu.',
      'Reviews has its own page, and a deposit waits while a claim on that rental is open.'
    ] },
  { release: 'p2026-12-19', date: '2026-12-19', summary: 'Renters see a tip for a cheaper weekly price, and the chat answers at once.',
    items: [
      'While a renter prices a rental, a tip says how many more days reach the weekly price, with an Add days button.',
      'A chat question about insurance, damage or a payment gets a fixed answer at once, and a person still replies.',
      'A form that takes an email warns when it is an Apple Hide My Email address, which may not get our messages.'
    ] },
  { release: 'p2026-12-07', date: '2026-12-07', summary: 'The staff portal now has a What\'s new note.',
    items: [
      'What\'s new is in the menu bar: open it any time to read the latest changes.',
      'Report a bug is next to it: describe what happened and a screenshot goes with the report.',
      'The prize game and the chat sit in their own corners and no longer cover each other.',
      'Payouts to lister banks run through Airwallex once an Admin approves them.'
    ] }
];
