# 0073_rental_charges: charges by category, evidence, the dispute kit, deposits, extensions

Migration `db/migrations/0073_rental_charges.sql`, DB test `db/tests/99_r48_charges.sql` (59 checks). Owner port list (2026-11-20), the rental set. Written here: no source row covers it.

| Part | What changed |
| --- | --- |
| Categories | `category.traits` (vehicle, enclosed, device, late_charges). Vehicles and trailers: vehicle, enclosed, late charges. Boats: enclosed, late charges. Outdoor and camping: enclosed. Cameras and electronics: device. |
| Charge types | `app.charge_type` (data, not code): damage, missing, late, not returned or stolen, returned the wrong way, cleaning for every category; smoking where an item is enclosed; speeding, tires and roadside for vehicles only. `app.category_charge` sets a category's own amount or switches a type off. `charge_types_for(listing)`. |
| A claim is a charge | `claim.kind` references `charge_type`; each claim has a number (AJX-), `collected_cents`, `answer_by`. One open charge of a kind per rental. Types marked `late_ok` (ticket, roadside, not returned) can be opened for `deposit_hold_days` after the return. |
| Evidence | `app.claim_evidence` (added, never changed). The timeline and every pickup and return check photo are gathered automatically when a charge opens. Each type lists what it needs; what is missing becomes a Trust and Safety task (`claim_evidence`) and blocks approval. The lister and the renter add photos, PDFs and notes (`api_claim_evidence_add`); staff can stand in for a missing kind (`d_claim_evidence_add`, audited). Files live under `evidence/`, open only to the two sides and staff. |
| Collecting | Approval is no longer capped by the deposit. `d_claim_capture` returns the hold part and the card part; the server captures the hold, charges the card on file under the charge number, and `api_claim_captured` records what was collected. A failed card leaves the charge approved with the reason, or a Finance task for the rest. A charge collected after the payout becomes a Finance task to pay the lister. |
| Dispute kit | `api_claim_kit` (renter or lister, contact details masked) and `d_claim_kit` (staff, with payment facts). PDF routes `/account/requests/[id]/claim/[claim]/kit` and `/staff/claims/[id]/kit`: both statements, the decision, the timeline, each file with its SHA-256, photos printed. |
| Deposits | A hold on a debit or prepaid card is `deposit_debit_percent` (200) of the deposit; the rental records what was held. Holds on categories with late charges stay for `deposit_hold_days` (30) after the return; no hold is released while a charge is open or approved. |
| Extensions | `app.rental_extension` (AJE-): the renter asks for a later last day, priced by the normal quote; instant-book listings agree at once, otherwise the lister answers within `extension_answer_hours`; the minute job charges the card on file and moves the last day and the totals. |
| Ledger | `ledger_parts`: AJX- to the lister in full; AJE- split into renter fee, commission, tax and the lister's share. |
| Search | `app.norm_key`: "iPhone 15 Pro" and "iphone15pro" match. |
| Devices | A Device checklist for electronics (screen, cameras, serial or IMEI, accounts signed out, activation lock off). `listing.tracker_ref` for items with a tracker. |
| Emails | `renter_charge_approved`, `lister_charge_collected`, `lister_extension_asked`, `lister_extension_booked`, `renter_extension_confirmed`, `renter_extension_declined`, `renter_extension_failed`. |

Defaults to confirm: 30 days, double on debit, 3 days to answer, 12 hours to answer an extension. Not built: a live tracker feed (the field exists; no tracker service is connected), a processing fee added to a debit deposit.
