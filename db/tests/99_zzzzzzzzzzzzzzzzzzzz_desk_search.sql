-- 0210 (platform REQ-112): one search over the desks a person may open, and each person's sort of a list.
select test.suite('desk_search');
select test.mk_staff('FindSup', 'support') as sup, test.mk_staff('FindFin', 'finance') as fin, test.mk_staff('FindMkt', 'marketing') as mkt, test.mk_staff('FindAdm', 'admin') as adm \gset
select test.mk_account('zebra-lookup') as who \gset
update app.account set name = 'Zebra Lookup_1', phone = '+15555550188' where id = :'who';
insert into app.lead (name, email, message, status) values ('Zebra Lead', 'zebra-lead@example.test', 'Hello', 'new');
create function pg_temp.kinds(p_who uuid, p_q text) returns text language sql as $$ select string_agg(distinct x ->> 'kind', ' ' order by x ->> 'kind') from jsonb_array_elements(app.door(p_who, 'aal2', 'staff_read', 'desk_search', jsonb_build_object('q', p_q))) x $$;
select test.eq('an Admin finds the account and the lead', pg_temp.kinds(:'adm', 'zebra'), 'account lead');
select test.eq('the end of a phone number is enough', pg_temp.kinds(:'adm', '555-0188'), 'account');
select test.eq('an underscore is an underscore', pg_temp.kinds(:'adm', 'Lookup_1'), 'account');
select test.eq('a percent sign finds nobody', pg_temp.kinds(:'adm', '%%'), null);
select test.eq('one letter finds nothing', pg_temp.kinds(:'adm', 'z'), null);
-- a kind is found by a role only when the role opens that desk
select test.eq('each role finds only on the desks it opens', (select string_agg(r.id || ':' || k.kind, ' ') from (values (:'sup'::uuid), (:'fin'), (:'mkt')) r(id), (values ('account', 'accounts'), ('lead', 'leads')) k(kind, desk)
  where exists (select 1 from jsonb_array_elements(app.door(r.id, 'aal2', 'staff_read', 'desk_search', '{"q": "zebra"}')) x where x ->> 'kind' = k.kind)
    and not exists (select 1 from app.door_role d join app.staff s on s.id = r.id where d.name = k.desk and s.role = any (d.roles)) and exists (select 1 from app.door_role d where d.name = k.desk)), null);
-- the sort
select app.list_sort_save(:'sup', 'accounts', 'az'), app.list_sort_save(:'sup', 'accounts', 'oldest');
select test.eq('one sort for each list, the last one', app.list_sorts(:'sup'), '{"accounts": "oldest"}'::jsonb);
select test.eq('and it is only this person''s', coalesce(app.list_sorts(:'fin'), '{}'), '{}'::jsonb);
