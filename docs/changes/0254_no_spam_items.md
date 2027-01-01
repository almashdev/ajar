# 0254: an advert is no item

The website of one rental shop was broken into, and an advert for medicine on it came in as an item (platform REQ-031, REQ-151).

- `app.spam_word` names the words that give such an advert away: medicine, betting, loans, adult sites, copied goods, and adverts in Japanese, Thai or Russian. Casino tables, poker chips and slot machines stay.
- The reader of the shops' websites leaves them out, and a person cannot list one.
- Those that were in are hidden, not deleted.
- Table runners, bakery mixers, podiums and easels left "Cameras and electronics". The reader sorts them right from now on and reads every website once more.

Test: db/tests/99_zzzzzzzzzzzzzzzzzzzzzzzz_no_spam_items.sql, scripts/sourcing/item-words.test.ts
