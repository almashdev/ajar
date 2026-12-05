-- 0092 Places: cities and neighbourhoods exist only in Canada (owner, Dec 5). Everywhere else the catalogue holds the
-- country and its states or provinces, shown as coming soon. A table check keeps a loader from adding anything finer.
delete from app.geo_place where feature in ('city', 'neighbourhood') and country <> 'CA';
alter table app.geo_place add constraint geo_place_canada_only check (feature in ('country', 'region') or country = 'CA');
update app.schema_marker set version = 92, applied_at = now();
