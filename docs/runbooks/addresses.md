# Loading the Canadian address database

The pickup address field suggests addresses from our own table (`app.ca_address`), filled from Statistics Canada's Open Database of Addresses (Open Government Licence, Canada). Until it is loaded, listers type the address by hand; nothing else changes.

On the Almash server, with the database owner's connection for `ajar` (the deploy key cannot do this; it runs only the deploy commands):

1. Download and unzip the province files into a folder, Ontario first: `https://www150.statcan.gc.ca/n1/en/pub/46-26-0001/2021001/ODA_ON_v1.zip`.
2. `DATABASE_URL=... node --experimental-strip-types scripts/addresses/load.mjs --in <folder> --provinces ON`
3. The script prints the rows loaded, skips a province that would pass the `address_db_cap_mb` setting, and ticks the owner step. A re-run replaces a province.

Admin, Site health shows how many addresses are loaded.
