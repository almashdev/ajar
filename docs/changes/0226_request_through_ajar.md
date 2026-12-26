# 0226 Renters rent through Ajar, never the business directly (REQ-051)

- No public page, app view or email gives a way to reach a business: no phone, website, outside link or exact map point. Names stay; the setting `shop_names_public` turns them off.
- The item page takes a full request (dates, times, pickup or delivery, quantity, name, email, phone, terms). No sign-in is needed; a guest gets an account with no password and no marketing.
- A business sees the item, dates, quantity, times and pickup or delivery, answers through Ajar, and never sees who asked, the address or the free text.
- A guest whose email already has a password must sign in. A passed-on request never becomes a rent request on a business's own listing. A yes gives staff a To do, and staff see the renter and finish the booking.

Rollback: restore the functions patched by 0226 from the migrations before it, then deploy the commit before.
