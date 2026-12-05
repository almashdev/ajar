# 0093: neighbourhoods need a census population to be indexed

Owner relay, Dec 5 (kit 0.4.8 data: 5,772 Canadian neighbourhoods, 1,475 with a 2021 census population). A neighbourhood page is indexable and in the sitemaps only when it has a population, on top of the listings gate (at least `seo_min_listings` live listings in range). The other neighbourhoods answer 200 with noindex and no canonical, like any page that fails its gate. Cities are unchanged. `seo_gated_pairs` filters on it, and the place payloads carry `indexable` so the page gates use the same rule.
