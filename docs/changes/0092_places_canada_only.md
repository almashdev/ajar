# 0092: places are Canada only below the region level

Owner, Dec 5: neighbourhoods and cities only in Canada; every other country has its states or provinces only. `app.geo_place` gets a check so only a country or a region may be outside Canada, and any finer row already loaded outside Canada is removed. `scripts/seo/import.mjs world` skips cities and neighbourhoods outside Canada, so the shared data's other countries load as regions only.
