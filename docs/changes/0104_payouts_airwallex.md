# 0104 Lister payouts through Airwallex (REQ-088)

Ported from carmacars 6060 through @almash/kit 0.16.1 (sql/airwallex-payout.sql.tmpl, payments/airwallex-payout.ts).

- A lister adds a Canadian bank account on My payouts. The server encrypts the number (kit field-crypto, FIELD_KEY_1); the database keeps the last four digits in the clear.
- An Admin verifies the account, then approves each payout on /admin/payouts. Only an approved payout for a verified account is sent; the job claims it under a row lock with its own request id, so a retry never pays twice.
- A lister with no verified account, or with sending switched off, keeps the manual e-Transfer To do (0080).
- Door names: payout_approvals, payout_bank_verify, payout_approve, payout_switch (area payments). Gateway names: bank, bank_save.
- Needs on the server: AIRWALLEX_CLIENT_ID, AIRWALLEX_API_KEY with Payouts permission, funds in the CAD wallet. Without the keys nothing changes.
- 0105 is the regenerated guide content (new Payouts chapter).
