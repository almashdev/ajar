-- 0137 the reads that grew with every listing and account (REQ-031): the map cut, the lister step sweep, the risk queue, the data checks.
select test.suite('volume');
select test.mk_staff('VolAdm', 'admin') as adm \gset
set session_replication_role = replica;
insert into app.account (id, email, email_verified_at, name, lister_status, created_at)
  select md5('vol' || g)::uuid, 'vol' || g || '@example.test', now(), 'Vol' || g, 'approved', now() - g * interval '1 minute' from generate_series(1, 120) g;
-- 120 old listings in Hamilton and one newer than none of them in Toronto; one for sale only
insert into app.listing (id, account_id, status, slug, title, category_id, place_id, condition, description, price_day_cents, published_at, updated_at, sale_mode, sale_price_cents)
  select md5('voll' || g)::uuid, md5('vol' || g)::uuid, 'published', 'vol-kite-' || g, 'Volume kite ' || g, 'outdoor-camping', case when g = 120 then 'toronto' else 'hamilton' end, 'good', 'A kite.', 1500, now() - g * interval '1 hour', now() - interval '3 days',
    case when g = 1 then 'sell' else 'rent' end, case when g = 1 then 5000 end from generate_series(1, 120) g;
reset session_replication_role;
select app.api('map_search', '{"q": "Volume kite", "near": "toronto", "sort": "distance"}') -> 'rows' as near \gset
select test.eq('the nearest listing is first, however old it is', :'near'::jsonb #>> '{0,slug}', 'vol-kite-120');
select test.eq('the map answers with 100 at most', jsonb_array_length(:'near'::jsonb), 100);
select app.api('map_search', '{"q": "Volume kite"}') -> 'rows' as newest \gset
select test.eq('newest first, and nothing that is only for sale', :'newest'::jsonb #>> '{0,slug}', 'vol-kite-2');

select test.eq('search counts every match', (app.api('listing_search', '{"q": "Volume kite"}') #>> '{facts,count}')::integer, 120 - 1);
select test.eq('and reads one page', jsonb_array_length(app.api('listing_search', '{"q": "Volume kite", "page": 5}') -> 'rows'), 119 - 96);

select app.step_sweep();
select test.ok('a live listing is done and is not looked at again', not exists (select 1 from app.step_subjects('lister') x join app.step_pipeline p on p.subject_id = x where p.told_stage = '__listed'));
update app.listing set status = 'photos_needed' where slug = 'vol-kite-5';
select test.ok('until its status changes', md5('voll5')::uuid in (select app.step_subjects('lister')));

insert into app.source_business (source, source_ref, name, place_id, account_id) values ('fixture', 'vol-1', 'Sample Rentals', 'toronto', md5('vol3')::uuid);
update app.account set email_verified_at = null where id in (md5('vol3')::uuid, md5('vol4')::uuid);
select app.door(:'adm', 'aal2', 'staff_read', 'risk_queue', '{}') as rq \gset
select test.ok('a member with a warning sign is in the risk queue', :'rq'::jsonb @> jsonb_build_array(jsonb_build_object('name', 'Vol4')));
select test.ok('an imported business nobody claimed is not', not :'rq'::jsonb @> jsonb_build_array(jsonb_build_object('name', 'Vol3')));
select app.door(:'adm', 'aal2', 'staff_read', 'data_checks', '{}') -> 'accounts' as dc \gset
select test.eq('the data checks page lists the 50 newest accounts with something to fix', jsonb_array_length(:'dc'::jsonb), 50);
update app.source_business set listed = false where source_ref = 'vol-1';

-- one tick at a time sweeps the lister steps and the ledger
begin;
select app.api('lister_steps_due', '{}'); select app.api('ledger_sweep', '{}');
select test.eq('each sweep holds its own lock', (select count(*) from pg_locks where locktype = 'advisory' and pid = pg_backend_pid() and (objid::bigint) in (hashtext('lister_steps_due')::bigint & 4294967295, hashtext('ledger_sweep')::bigint & 4294967295)), 2::bigint);
commit;
