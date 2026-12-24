# 0136 risk_referrals_holidays: payouts held for risk, bring a friend, planned holiday codes

- **REQ-017.** A payout to an account that was removed as fraud, is suspended or has strong risk signs (score `payout_hold_risk_score`, 6) is put on hold, with a to do for Trust and Safety. Only an Admin lifts it, never while the account is suspended, and nothing starts to send behind the check. Finance could press Hold but the function behind it refused: fixed.
- **Bring a friend.** A member's link gives a friend money off a first rental; the member gets wallet credit when that rental has finished. Limits: once per friend, ten a year, and the same card or phone on both accounts goes to Trust and Safety. **Off until the owner turns on `referral_on`, because it gives money away.**
- **Holidays ahead.** Promo codes for Ontario's public holidays are planned in one press, start and stop by themselves and can show on the home page.

Test: `db/tests/99_z136_risk_referrals.sql`, `src/lib/holidays-ahead.test.ts`.
