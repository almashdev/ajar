# @almash/kit/world-places

The shared world place set for every Almash brand: countries, regions, cities and neighbourhoods, from GeoNames (CC BY 4.0), so no brand builds its own. `import { loadWorldPlaces } from '@almash/kit/world-places'`.

## Data

`packages/kit/data/world-places/{countries,regions,cities,neighbourhoods}.tsv.gz`, tab separated, no header, columns (see `COLUMNS`):
`slug, country, admin1, feature, name, lat, lng, population, geoname_id`. These are the columns of Ajar's `app.geo_place`.

Built by the `world-places` workflow (workflow_dispatch; the cloud build machines cannot reach GeoNames) with `scripts/build-world-places.mjs`. Cities are GeoNames `cities500` (places of 500 or more people); neighbourhoods are feature code PPLX from the full country dumps named in the workflow input (default CA, US, GB, AU).

## Slug rule

`country-region-name`, each part lower case ASCII words joined by one hyphen (`canada-ontario-toronto`; a country is just `canada`; a region `canada-ontario`). One slug set across all four files: in geoname id order the first row keeps the plain slug, a repeat gets `-<geoname_id>`.

## API

`loadWorldPlaces()` reads the files; `createWorldPlaces(rows)` builds a set from rows (tests). Lookups: `bySlug`, `byFeature`, `inCountry(cc, feature?)`, `inRegion(cc, admin1, feature?)`, `near(lat, lng, { radiusKm, limit, feature })`, `hasFacts(slug)` (position and population both present: the gate for an indexable page). A place a brand does not serve is "coming soon": render it with no invented facts and keep it out of the sitemap until the long-tail gate passes.

## Licence

GeoNames data CC BY 4.0: credit "GeoNames" with a link on pages that show these places.

## OpenStreetMap neighbourhoods

Canadian neighbourhoods also come from OpenStreetMap (place=neighbourhood, suburb, quarter) through the Geofabrik province extracts, ODbL: credit "OpenStreetMap contributors" with a link on pages that show them. Their `geoname_id` is 9000000000 plus the OSM id. A GeoNames place of the same name in the same region wins.

## Population

An OSM neighbourhood with a polygon gets a census population: the sum of the 2021 dissemination-area populations (Statistics Canada, Open Government Licence - Canada, Geographic Attribute File) whose representative point lies inside it. A point-only neighbourhood, or one with no census area inside, has no population and stays out of the index. The step is optional in the workflow: when the census file cannot be read the data is built without populations.
