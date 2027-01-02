# Ajar: notification registry (generated Dec 5 2026)

Source: this repo's email catalogue plus the kit investor emails. Reference: the CarmaCars alert matrix. Email goes through the notification outbox (Amazon SES).

- Portals: public site, renter and lister account, staff, admin, st/sp portals, investor, native app
- Push: FCM (src/features/push, jobs/tick.ts)
- SMS: text_outbox through the hub gateway (jobs/tick.ts; api_notify, dispute notices)
- In-app: account notifications page; no rule table

## Emails

| Code | Goes to | Category | Moment | Wired in code |
| --- | --- | --- | --- | --- |
| `renter_finish_request` | person | marketing | A form was started and not sent, 60 minutes later; one in all for a person, never to someone who unsubscribed or to a shop that has not joined | yes |
| `lead_received` | person | transactional | At once after the contact form, the lister form or a chat that left an email address; once a day for one address | yes |
| `lead_follow_up` | person | marketing | Staff press Ask them all on Leads: a lead we wrote to who has been quiet for two days or more; once for a lead | yes |
| `renter_offer_waiting` | renter | transactional | 4 hours after an offer that has no answer, in the daytime; once for an offer (setting offer_follow_hours) | yes |
| `renter_offer_expiring` | renter | transactional | 6 hours before an offer runs out, or the evening before when it ends at night; once for an offer (setting offer_remind_hours) | yes |
| `renter_offer_withdrawn` | renter | transactional | The lister took back the offer | yes |
| `rental_pickup_today` | person | transactional | To both sides 3 hours before the start, or on the morning of a rental by the day; once for a start day (setting reminder_second_hours) | yes |
| `renter_balance_reminder` | renter | transactional | Every 3 days while money is owed on a rental, five times at most; stops when it is paid or an e-Transfer is reported (settings balance_chase_days, balance_chase_max) | yes |
| `staff_balances_digest` | staff | staff | Each morning to Finance, when a rental has money owed | yes |
| `lister_declined` | lister | transactional | A lister profile was not approved, with the reason staff wrote | yes |
| `lister_needs_info` | lister | transactional | Staff ask a waiting lister for more; the profile stays open | yes |
| `lister_payout_bank_needed` | lister | transactional | Once, as a choice, when a payout goes by e-Transfer and payouts to banks are on; weekly, eight weeks at most, when a payout that was tried at the bank has no account to go to | yes |
| `lister_terms_fee_change` | lister | transactional | Ten minutes after a commission change is saved or planned, to the listers who pay by it; again when a planned change is taken back | yes |
| `lister_terms_change` | lister | transactional | A terms notice for members is published | yes |
| `lister_weekly_digest` | lister | transactional | Monday from 9:00, only to a lister with a rental or a request in that week; a member can switch it off (setting lister_weekly_on) | yes |
| `game_code_ending` | person | marketing | 3 days before a won code runs out, when it is not used (setting code_remind_days; follows the switch of Greetings) | yes |
| `renter_rent_again` | renter | marketing | 7 days after a rental closed, when nothing else is booked; once in 30 days (setting rent_again_days; follows the switch of Greetings) | yes |
| `member_new_listings` | member | marketing | Thursday from 10:00, when two or more new listings are within 50 km (setting new_listings_weekly_on; follows the switch of Greetings) | yes |
| `call_booked` | person | transactional | At once after somebody books a call with us (only while the setting meetings_on is on) | yes |
| `call_reminder` | person | transactional | The day before a booked call (setting meeting_remind_hours); once, and not when it was booked later than that | yes |
| `call_cancelled` | person | transactional | At once when the person or the team cancels a booked call | yes |
| `promo_mail` | person | marketing | An email written by Marketing and approved by a second person or an Admin, on its day between 10:00 and 20:00: once for each person who agreed, asked again at the moment of sending | yes |
| `holiday_greeting` | member | marketing | On each holiday, between 10:00 and 18:00: once for a person and a holiday, never late, never to someone who unsubscribed, owes money or has an open claim | yes |
| `account_created` | person | transactional |  | yes |
| `account_password_reset` | person | transactional |  | yes |
| `account_sign_in_link` | person | transactional |  | yes |
| `account_security_notice` | person | transactional | The password was changed, or somebody signed in on a device that is new on the account (REQ-150, 0279) | yes |
| `account_fix_details` | member | transactional | Staff email a member the details to fix (data checks, once a day at most) | yes |
| `account_email_confirm` | person | transactional | A member asks to use another address: the link goes to that address, lasts an hour and works once (0293) | yes |
| `account_email_changed` | member | transactional | To both addresses when a member changes or adds a sign-in address (0293) | yes |
| `account_joined` | member | transactional | To both addresses when two accounts are joined, by the member or by an Admin (0293) | yes |
| `lister_document_approved` | lister | transactional | Staff approved a document of a lister (0293) | yes |
| `lister_document_returned` | lister | transactional | Staff sent a document back, with what to change (0293) | yes |
| `lister_document_expiring` | lister | transactional | Once before an approved document runs out and once after (settings lister_document_reminders, off, and lister_document_days) | yes |
| `lister_terms_reminder` | lister | transactional | While an approved lister has not signed the program terms in use (settings lister_terms_reminders, off, and lister_terms_remind_days) | yes |
| `lister_welcome` | lister | transactional |  | yes |
| `lister_approved` | lister | transactional |  | yes |
| `listing_published` | lister | transactional |  | yes |
| `listing_in_review` | lister | transactional |  | yes |
| `listing_not_approved` | lister | transactional |  | yes |
| `rent_request_received` | renter | transactional |  | yes |
| `lister_rent_request_new` | lister | transactional |  | yes |
| `lister_request_reply` | lister | transactional |  | yes |
| `renter_request_needs_info` | renter | transactional |  | yes |
| `rent_request_accepted` | renter | transactional |  | yes |
| `rent_request_declined` | renter | transactional |  | yes |
| `rent_request_confirmed` | renter | transactional |  | yes |
| `game_code` | person | transactional |  | yes |
| `staff_rent_request_new` | staff | staff |  | yes |
| `staff_request_waiting` | staff | staff |  | yes |
| `staff_request_accepted` | staff | staff |  | yes |
| `staff_listing_ready_for_review` | staff | staff |  | yes |
| `staff_lister_ready_for_review` | staff | staff |  | yes |
| `staff_lead_new` | staff | staff |  | yes |
| `staff_site_health` | staff | staff |  | yes |
| `staff_site_recovered` | staff | staff |  | yes |
| `account_deletion_received` | customer | transactional |  | yes |
| `lister_booking_new` | lister | transactional |  | yes |
| `lister_low_units` | lister | transactional |  | yes |
| `renter_request_message` | renter | transactional |  | yes |
| `rent_offer_ready` | renter | transactional |  | yes |
| `rent_offer_accepted` | lister | transactional |  | yes |
| `rent_offer_declined` | lister | transactional |  | yes |
| `rent_offer_expired` | renter | transactional |  | yes |
| `renter_review_request` | renter | transactional |  | yes |
| `lister_review_received` | lister | transactional |  | yes |
| `lister_rental_completed` | lister | transactional |  | yes |
| `rental_pickup_soon` | person | transactional |  | yes |
| `rental_return_due` | person | transactional |  | yes |
| `renter_payment_receipt` | renter | transactional |  | yes |
| `lister_booking_confirmed` | lister | transactional |  | yes |
| `renter_deposit_declined` | renter | transactional | The first refusal of a deposit hold; the later tries are silent (REQ-112, 0200) | yes |
| `renter_deposit_released` | renter | transactional |  | yes |
| `lister_payout_sent` | lister | transactional |  | yes |
| `renter_agreement_signed` | renter and lister | transactional |  | yes |
| `renter_booked_by_team` | renter | transactional |  | yes |
| `lister_booked_by_team` | lister | transactional |  | yes |
| `renter_booking_cancelled` | renter | transactional |  | yes |
| `renter_booking_cancelled_by_us` | renter | transactional |  | yes |
| `lister_booking_cancelled` | lister | transactional |  | yes |
| `staff_cancellation_received` | staff | staff |  | yes |
| `staff_refund_approval` | staff | staff |  | yes |
| `renter_refund_issued` | renter | transactional |  | yes |
| `renter_balance_overdue` | renter | transactional |  | yes |
| `renter_payment_failed` | renter | transactional |  | yes |
| `staff_payment_failed` | staff | staff |  | yes |
| `card_payment_refused` | staff | staff |  | yes |
| `staff_dispute_opened` | staff | staff |  | yes |
| `staff_digest` | staff | staff |  | yes |
| `staff_evening_digest` | staff | staff | In the evening to every staff role, its own lines: what happened today and what tomorrow brings (off; settings staff_evening_digest_on, staff_evening_digest_hour) | yes |
| `staff_weekly_digest` | staff | staff | Monday morning to every staff role, its own lines: last week next to the week before (off; setting staff_weekly_digest_on) | yes |
| `admin_digest` | staff | staff |  | yes |
| `lister_ad_topup_receipt` | lister | transactional |  | yes |
| `gift_card_receipt` | renter | transactional |  | yes |
| `gift_card_received` | person | transactional |  | yes |
| `lister_featured_receipt` | lister | transactional |  | yes |
| `lister_feature_ended` | lister | transactional |  | yes |
| `lister_promo_stopped` | lister | transactional |  | yes |
| `lister_plan_receipt` | lister | transactional |  | yes |
| `lister_plan_renewed` | lister | transactional |  | yes |
| `lister_plan_payment_failed` | lister | transactional |  | yes |
| `lister_plan_ended` | lister | transactional |  | yes |
| `lister_store_domain_ready` | lister | transactional |  | yes |
| `staff_access_changed` | staff | staff |  | yes |
| `account_privacy_received` | member | transactional |  | yes |
| `account_privacy_export_ready` | member | transactional |  | yes |
| `account_privacy_deleted` | member | transactional |  | yes |
| `account_privacy_declined` | member | transactional |  | yes |
| `staff_privacy_request` | staff | staff |  | yes |
| `staff_privacy_due` | staff | staff |  | yes |
| `renter_saved_price_drop` | renter | transactional |  | yes |
| `renter_saved_back` | renter | transactional |  | yes |
| `rental_handover_done` | renter and lister | transactional |  | yes |
| `staff_return_findings` | staff | staff |  | yes |
| `renter_damage_found` | renter | transactional |  | yes |
| `staff_claim_opened` | staff | staff |  | yes |
| `lister_claim_decided` | lister | transactional |  | yes |
| `renter_claim_closed` | renter | transactional |  | yes |
| `renter_extra_charge` | renter | transactional |  | yes |
| `renter_price_changed` | renter | transactional |  | yes |
| `lister_price_changed` | lister | transactional |  | yes |
| `renter_change_asked` | renter | transactional | The lister or our team asks for other days or another price on a booked rental; one reminder when `change_remind_hours` is set (0291) | yes |
| `lister_change_asked` | lister | transactional | The renter or our team asks for other days on a booked rental; the same reminder (0291) | yes |
| `renter_change_ended` | renter | transactional | That change was not agreed, was taken back or ran out of time (0291) | yes |
| `lister_change_ended` | lister | transactional | The same, to the lister (0291) | yes |
| `renter_balance_due` | renter | transactional |  | yes |
| `renter_balance_paid` | renter | transactional |  | yes |
| `renter_etransfer_declined` | renter | transactional | Finance says an e-Transfer did not work, with the reason and what is still to pay; once in ten minutes for one record | yes |
| `renter_etransfer_not_found` | renter | transactional | A reported e-Transfer is not in our account after the days in Settings; once for each report. Off until etransfer_chase_on is on | yes |
| `invoice_sent` | member | transactional | Finance sends an invoice, or presses Send a reminder | yes |
| `invoice_paid` | member | transactional | An invoice is paid | yes |
| `lister_statement` | lister | transactional | Finance approves and sends a monthly statement | yes |
| `renter_payment_corrected` | renter | transactional | Finance took back or moved a recorded payment: what is open again | yes |
| `renter_late_return_first` | renter | transactional |  | yes |
| `renter_late_return_final` | renter | transactional |  | yes |
| `lister_late_return` | lister | transactional |  | yes |
| `staff_late_return_alert` | staff | staff |  | yes |
| `lister_review_renter` | lister | transactional |  | yes |
| `staff_catalog_request` | staff | staff |  | yes |
| `lister_catalog_decided` | lister | transactional |  | yes |
| `renter_rfq_sent` | renter | transactional |  | yes |
| `lister_rfq_new` | lister | transactional |  | yes |
| `renter_rfq_reply` | renter | transactional |  | yes |
| `lister_rfq_accepted` | lister | transactional |  | yes |
| `lister_rfq_closed` | lister | transactional |  | yes |
| `renter_rfq_expired` | renter | transactional |  | yes |
| `renter_wanted_saved` | renter | transactional |  | yes |
| `renter_wanted_match` | renter | transactional |  | yes |
| `lister_price_rule_team` | lister | transactional |  | yes |
| `lister_in_collection` | lister | transactional |  | yes |
| `renter_wallet_credit` | renter | transactional |  | yes |
| `renter_instalment_soon` | renter | transactional |  | yes |
| `renter_instalment_paid` | renter | transactional |  | yes |
| `renter_instalment_failed` | renter | transactional |  | yes |
| `staff_instalment_failed` | staff | staff |  | yes |
| `renter_booked_pay_pickup` | renter | transactional |  | yes |
| `lister_booked_pay_pickup` | lister | transactional |  | yes |
| `renter_cash_receipt` | renter | transactional |  | yes |
| `lister_cash_fee` | lister | transactional |  | yes |
| `lister_currency_set` | lister | transactional |  | yes |
| `staff_ledger_statement` | staff | staff |  | yes |
| `lister_tip_received` | lister | transactional |  | yes |
| `lister_ical_failed` | lister | transactional |  | yes |
| `renter_rental_shipped` | renter | transactional |  | yes |
| `staff_fx_stale` | staff | staff |  | yes |
| `buyer_sale_paid` | renter | transactional |  | yes |
| `lister_sale_new` | lister | transactional |  | yes |
| `buyer_sale_handed` | renter | transactional |  | yes |
| `lister_sale_return_asked` | lister | transactional |  | yes |
| `buyer_sale_return_asked` | renter | transactional |  | yes |
| `buyer_sale_returned` | renter | transactional |  | yes |
| `buyer_sale_refunded` | renter | transactional |  | yes |
| `buyer_sale_cancelled` | renter | transactional |  | yes |
| `lister_sale_cancelled` | lister | transactional |  | yes |
| `lister_sale_handover_due` | lister | transactional |  | yes |
| `buyer_sale_may_cancel` | renter | transactional |  | yes |
| `lister_sale_final` | lister | transactional |  | yes |
| `lister_sale_message` | lister | transactional |  | yes |
| `buyer_sale_message` | renter | transactional |  | yes |
| `staff_sale_stuck` | staff | staff |  | yes |
| `staff_sale_return_stuck` | staff | staff |  | yes |
| `renter_cart_paid` | renter | transactional |  | yes |
| `company_invite` | renter | transactional |  | yes |
| `company_approved` | renter | transactional |  | yes |
| `company_rental_booked` | renter | transactional |  | yes |
| `lister_booked_company` | lister | transactional |  | yes |
| `company_invoice_issued` | renter | transactional |  | yes |
| `company_invoice_soon` | renter | transactional |  | yes |
| `company_invoice_overdue` | renter | transactional |  | yes |
| `company_on_hold` | renter | transactional |  | yes |
| `company_invoice_paid` | renter | transactional |  | yes |
| `id_check_approved` | renter | transactional | The ID is approved; the button opens the rental that waited for it | yes |
| `id_check_rejected` | renter | transactional | The ID needs one fix, named exactly; again a day later, three times at most, while a rental waits for it (REQ-112, 0200) | yes |
| `lister_start_waiting` | lister | transactional | A rental starts within 12 hours and the renter still has a step to finish; once, without saying which (REQ-112, 0200) | yes |
| `rental_waiting_for_you` | person | transactional | The other side says they are at the pickup or the return and nobody answers; once by email and text, then every ten minutes on the phone (REQ-112, 0200) | yes |
| `lister_check_missing` | lister | transactional | A pickup or return with no check: once a day for two days, then Trust and Safety (REQ-112, 0200) | yes |
| `renter_charge_approved` | renter | transactional |  | yes |
| `lister_charge_collected` | lister | transactional |  | yes |
| `lister_extension_asked` | lister | transactional |  | yes |
| `lister_extension_booked` | lister | transactional |  | yes |
| `renter_extension_confirmed` | renter | transactional |  | yes |
| `renter_extension_declined` | renter | transactional |  | yes |
| `staff_rental_incident` | staff | staff | The renter reported a problem during the rental; once while it is open (REQ-150, 0279) | yes |
| `lister_rental_incident` | lister | transactional | The renter reported a problem during the rental; once while it is open (REQ-150, 0279). The phone alert is the message on the rental | yes |
| `lister_return_agreed` | lister | transactional | Our team wrote down a later return for the lister (REQ-150, 0279) | yes |
| `renter_return_agreed` | renter | transactional | The lister or our team agreed on a later return, free of charge (REQ-150, 0279) | yes |
| `renter_extension_payment` | renter | transactional | Extra days were agreed and wait for the payment: the amount, the day to pay by and the pay button (REQ-150, 0279) | yes |
| `renter_extension_failed` | renter | transactional |  | yes |
| `account_digest` | person | transactional |  | yes |
| `account_birthday_credit` | person | transactional |  | yes |
| `staff_social_plan_ready` | staff | staff |  | yes |
| `renter_checkin_due` | renter | transactional |  | yes |
| `renter_checkin_followup` | renter | transactional |  | yes |
| `renter_checkin_booked` | renter | transactional |  | yes |
| `lister_checkin_booked` | lister | transactional |  | yes |
| `lister_checkin_today` | lister | transactional |  | yes |
| `lister_step_your_turn` | lister | transactional |  | yes |
| `lister_step_nudge` | lister | transactional |  | yes |
| `lister_lead_new` | lister | transactional | A renter asks a claimed rental business for an item, or the lead chase asks it (REQ-105) | yes |
| `lister_interest` | lister | transactional | Somebody looked at a claimed business's item for a while or left a request unsent; at most once a day (REQ-051, 0233) | yes |
| `lister_question_new` | lister | transactional | A member asks a question on a listing (REQ-122, 0159) | yes |
| `renter_question_answered` | renter | transactional | The lister answers a question for the first time (REQ-122, 0159) | yes |
| `renter_ask_team` | renter | transactional | A renter requested an item of a shop that has not joined (REQ-031, 0156, REQ-052) | yes |
| `renter_request_passed` | renter | transactional | No answer within the wait, so a similar item nearby was also requested (REQ-105) | yes |
| `renter_lead_answered` | renter | transactional | A rental business said yes to the renter's request (REQ-105) | yes |
| `renter_lead_offer` | renter | transactional | A rental business answered with another price or other days (REQ-031, 0142) | yes |
| `renter_price_question` | renter | transactional | Only dearer items are left to ask: the renter says yes or no first (REQ-031, 0142) | yes |
| `renter_none_left` | renter | transactional | Somebody on Ajar was asked, nobody said yes and nobody is left; Support contacts shops (never sent when nobody was asked) (REQ-031, 0142) | yes |
| `lister_request_taken` | lister | transactional | Another lister said yes first (REQ-031, 0142) | yes |
| `lister_offer_decided` | lister | transactional | The renter answered a claimed business's price or days (REQ-031, 0142) | yes |
| `shop_claim_link` | person | transactional | The link a business asked for to claim its page (REQ-112); only to an address that proves the business | yes |
| `shop_claim_reminder` | person | transactional | An unfinished claim, day 2, 5 and 10 (settings, group sourcing); stops on claim, stop or remove (REQ-112) | yes |
| `shop_claim_refused` | person | transactional | Staff could not confirm a claim (REQ-112) | yes |
| `shop_claim_told` | person | transactional | To the address on the website when another address of the same domain claimed the page (REQ-112) | yes |
| `document_to_sign` | person | transactional | Staff send a document to be signed: each signer gets a private link (REQ-112) | yes |
| `document_reminder` | person | transactional | Staff remind a signer, once a day at most (REQ-112) | yes |
| `document_signed` | person | transactional | Everyone has signed and the signed PDF is ready: to each signer (REQ-112) | yes |
| `document_withdrawn` | person | transactional | Staff withdraw a document somebody had signed: to those who signed (REQ-112) | yes |
| `staff_document_signed` | staff | staff | Everyone has signed: to the staff member who made it (REQ-112) | yes |
| `business_claim_invite` | person | marketing | Free account email to a sourced business; held until an Admin turns sourced_claim_email_on on (REQ-105) | yes |
| `business_request_new` | person | marketing | A renter asks for an item of a business that has not joined and whose own website shows a shared address (switch `request_mail_on`) | yes |
| `customer_chat_waiting` | customer | transactional | A question in the live chat waited 3 hours (setting) with no answer: once for that wait, in the day | yes |
| `customer_chat_reply` | customer | transactional | Staff answer a live chat after the visitor left the page and left an email (once per ten minutes) | yes |
| `rental_team_message` | renter | transactional | The Ajar team (an agent) writes on a rental; goes to the renter, the lister or both (REQ-050) | yes |
| `customer_lead_reply` | customer | transactional | The Ajar team (an agent) answers a question from a site form (REQ-050) | yes |
| `investor_sign_in` | investor | account | An investor asks to sign in | yes (kit investor/email.ts) |
| `investor_invite` | investor | account | Staff invite an investor | yes (kit investor/email.ts) |
| `investor_document_updated` | investor | transactional | An investor document is updated | yes (kit investor/email.ts) |

## Gaps against the CarmaCars standard

- Done Dec 5: account_security_notice (sent after a password change, src/server/actions/auth.ts updatePassword).
- Done Dec 23: messages on a request email the other side (lister_request_reply, renter_request_message), and a staff answer in the live chat is emailed to a visitor who has left (customer_chat_reply, kit 0.49.0).
- Verified: Every brand vendors kit 0.2.1 (cleanguys 0.1.7). Kit 0.3.0 (almash packages/kit, SES for every category, no Resend) is not in any brand. PiggyBank still sends marketing through Resend only (piggybank/src/integrations/mail/index.ts:17). Fix: re-vendor 0.3.0 and apply sql/upgrade-email-ses-only.sql.tmpl per brand.
- Verified: Texts leave through the hub gateway on the shared line in six brands (AdRunners, BuyBack, CleanGuys, Boook, Ajar, Zillions). TokenRocket and PiggyBank have no text queue. The shared Quo/Twilio line itself is REQ-065, not started: it needs the Quo key and a Twilio account from the owner, so texts cannot reach phones yet.
- Verified: No brand has the CarmaCars staff alert rule table (who, tier, topic, enabled) or per-role routing; staff mail goes to a generic staff list.
- Verified: Investor portal emails (sign_in, invite, document_updated, kit investor/email.ts) are sent in every brand but are in no brand catalogue, so no registry lists them.
- Done Dec 20: CI runs almash-check-notification-registry (REQ-030): an email in the catalogue with no row here fails the build. DB test 99_notification_matrix (REQ-035) fails when a catalogued email has no recipient or channel, a staff email is not in the staff category (staff_social_plan_ready was transactional, fixed), or the database sends a notice that is not catalogued.
