# The search pages show the whole offer and the place facts (platform REQ-012, REQ-043, REQ-070)

No migration.

- Every public page lists everything Ajar offers, linked: the categories, cars, shops, buying and listing (`src/features/site/offers.ts`, `CategoryBar`). A test fails for a page without it.
- Place facts stand on more pages: category in a town, two items compared in a place, and the Ontario page. New cards: daylight, heritage months, who could rent it. A neighbourhood shows the figures of its city.
- Fixed: places outside Ontario showed sunrise and sunset on Ontario's clock (Vancouver in January: sunrise at 11:02). They now show the length of the day.
- Pages of an item in a place link to its other pages in that place. Before, they were only in the sitemaps.
- Five new answers: boat licence, damage and insurance, what to rent out, delivery, and an alternative to Fat Llama.
- Item pages say the price of a week, and the descriptions of sister pages differ.
