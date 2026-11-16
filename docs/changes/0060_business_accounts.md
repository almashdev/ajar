# 0060_business_accounts: companies rent on one monthly invoice

Migration `db/migrations/0060_business_accounts.sql`, DB test `db/tests/99_yp_business.sql`. New build YP-42 (YORENT_PARITY row 122). Written here: no source row covers it.

| Part | What changed |
| --- | --- |
| Company | `app.company` (name, legal name, tax number, address, billing email, net days, credit limit, pending, approved, on hold or closed). Starting one makes the member its owner and gives Finance a to do. |
| Team | `app.company_member` (owner, booker, viewer; one company per account), `app.company_invite` (emailed link, token hash only, 14 days, for that email only). Owners invite, change roles and remove; the last owner cannot leave. |
| Shared list | `app.company_listing`: bookers and owners add listings with a note from the listing page; the whole team sees the list. |
| Checkout | `api_pay_begin` takes plan `invoice` for owners and bookers of an approved company inside its credit limit; the card is saved for the deposit (setup, nothing charged) and the rental is booked with `payment_mode` and `payment_plan` `invoice`. `api_rental_money` offers it. |
| Invoice | `app.company_invoice` (AJB- numbers): the money tick issues one invoice per company and currency on the 1st for last month's rentals on terms, due after the net days, and emails the billing address; reminders 3 days before, an overdue notice and a Finance to do, and a hold after 15 days overdue. |
| Payment | Staff `company_paid` records the company's payment (bank, e-transfer, cheque): one payment for the invoice, every rental on it paid, the company reopened if held. Listers are paid when each rental closes, as with card rentals. The ledger splits the payment over the rentals (`ledger_parts`, AJB-). |
| Staff | `/staff/companies` (Admin, Finance, Support read; Admin and Finance act): approve with terms, change terms, hold, reopen, close, issue now, record a payment. |
| Members | `/account/company` (profile, team, invites, shared list, next invoice, invoices), `/account/company/join`, `/account/company/invoices/[id]`; "Bill my company" on the pay choice; "Add to my team's list" on listings. |
| Emails | `company_invite`, `company_approved`, `company_rental_booked`, `lister_booked_company`, `company_invoice_issued`, `company_invoice_soon`, `company_invoice_overdue`, `company_on_hold`, `company_invoice_paid`. |
| Settings | `business_on` true, `business_net_days` 30, `business_credit_cents` 500000, `business_remind_days` 3, `business_hold_days` 15. |
