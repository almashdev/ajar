# @almash/kit/places

The 444 municipalities of Ontario as one typed set every business can share (city and area pages, service areas, sitemaps). `import { places } from '@almash/kit/places'`.

## Source

Ontario Ministry of Municipal Affairs and Housing, "Municipalities" (the data behind the "List of Ontario municipalities" page), Open Government Licence - Ontario.

- Page: https://www.ontario.ca/page/list-ontario-municipalities (last updated 2025-07-10)
- Dataset: https://data.ontario.ca/en/dataset/municipalities (last validated 2026-06-03)
- File read: https://data.ontario.ca/dataset/62e83cbc-0731-4d66-abdc-2f2b31bcd76c/resource/6783a586-6b05-4a73-9663-e60a6963c91e/download/municipalities_-_en_2026-0526.csv
- Read on 2026-11-13. Columns in the file: municipality, municipal status, geographic area. 444 rows: 30 upper tier, 241 lower tier, 173 single tier.

## What is in it

| Field | Where it comes from |
|---|---|
| `officialName`, `tier` (single/upper/lower), `area` | Straight from the file (area = the county, region or district the province lists) |
| `name`, `csdType` | Split from the official name: "Ajax, Town of" gives `Ajax` and `Town`. The type is the designation in the name, not a Statistics Canada code |
| `parent` | Slug of the upper-tier municipality whose name equals the lower tier's `area`. Lower tier only. Single-tier places have no parent (their `area` is only where they sit) |
| `slug` | From `name`. When two names collide the single-tier then lower-tier place keeps the plain slug and the other gets its type: `hamilton` (city) and `hamilton-township`, `peterborough` and `peterborough-county`, `waterloo` and `waterloo-region`, `essex` (town) and `essex-county`, `perth`, `renfrew` likewise |
| `population`, `lat`, `lng` | **Null.** The source has none of them and nothing was invented. Fill them only from a source you can name (2021 census profile, Statistics Canada boundary file) with `createPlaces({ ajax: { population, lat, lng } })` |

## API

`places.bySlug(slug)`, `places.byTier(tier)`, `places.children(upperSlug)` (its lower-tier municipalities), `places.parent(slug)`, `places.near(lat, lng, { radiusKm, limit, tier })` (nearest first; places without coordinates are never returned, so it is empty until facts are supplied), `places.hasFacts(slug)` (population and coordinates both present: the gate for indexing a page), `places.all()`. `createPlaces(facts)` builds a set with your facts layered on.

## What a business must wire up

1. Pages for a place are `noindex` until `places.hasFacts(slug)` is true (plus the business's own content gate).
2. To store places in the database, copy `sql/places.sql.tmpl` into the next migration (no placeholders; creates `app.place`, seeds 444 rows, readable by the service role only). Re-running the seed refreshes names and tiers and keeps any population or coordinates you added.
3. To refresh from the province: re-read the dataset above, regenerate `data.ts` and the seed together, keep the count and parent tests green.
