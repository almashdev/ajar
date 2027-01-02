# Jan 2: "+ 1 Day" on a shop page is the price of an extra day

- After every shop website was read, the price count looked at 15,934 day prices. 14 ask more for a week than seven days cost. Most are what the shop asks. One kind was misread: "1 Day $30 + 1 Day $15" gave a day at $15.
- `scripts/sourcing/items.ts` reads "+ 1 Day" as an extra day now. The weekly run corrects the items; no reading of every website again (platform REQ-105).
- No migration. Guide: none, no step changed. The server's copy of the reader changes in the platform repo.
