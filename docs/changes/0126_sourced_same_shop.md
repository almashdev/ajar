# 0126: one listing per shop, whatever its suffix (REQ-030, Almash REQ-105)

- Seen on the live town pages after the first Overture import: one chain twice in Toronto ("Rental Centre" and "Rental Services"), and an advertising firm among the rental shops.
- `app.source_name_key` leaves out Services, Service, Svc, Centre and Center, so both names are one shop. `app.source_is_business` leaves out names with the word "ads". The entries already listed are hidden, not deleted.
- `scripts/sourcing/pick.ts`: "for rent" adverts, "Island Rentals" and "Video Rental" shops stay hidden.
- Test: db/tests/99_zz_sourcing_chase.sql, scripts/sourcing/pick.test.ts.
