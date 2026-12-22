-- The leads dashboard (REQ-112): every lead, request and win of the range counted once, with its money; a role that does not work leads or money is refused; a hot visitor alert says why the visitor is hot.
select test.suite('lead dashboard');
select test.mk_staff('ld_a', 'marketing');
select test.mk_staff('ld_b', 'support');
select test.mk_staff('ld_adm', 'admin');
select test.mk_staff('ld_ts', 'trust_safety');
create temp table ld_before as select app.door(test.id('staff:ld_a'), 'aal2', 'staff_read', 'lead_dashboard', '{"range":"today"}') as sales, app.door(test.id('staff:ld_adm'), 'aal2', 'staff_read', 'lead_dashboard', '{"range":"today"}') as adm;
insert into app.lead (form, source, name, email) values ('contact', 'website', 'Dana Dash', 'ld-dana@example.test'), ('contact', 'website', 'Hal Held', 'ld-hal@example.test');
insert into app.account (id, email, name) values (test.id('ld:renter'), 'ld-dana@example.test', 'Dana Dash'), (test.id('ld:lister'), 'ld-lister@example.test', 'Lil Lister');
insert into app.listing (id, account_id, status, slug, title, category_id, place_id, condition, description, price_day_cents, published_at)
  values (test.id('ld:item'), test.id('ld:lister'), 'published', 'ld-test-drill', 'Drill for the dashboard test', 'tools', 'toronto', 'good', 'A drill for the dashboard test, ready to go.', 5000, now());
insert into app.rent_request (listing_id, renter_id, lister_id, start_date, end_date, status, price_day_cents, subtotal_cents, total_cents, paid_at)
  values (test.id('ld:item'), test.id('ld:renter'), test.id('ld:lister'), current_date + 5, current_date + 5, 'confirmed', 5000, 5000, 5650, now());
create temp table ld_after as select app.door(test.id('staff:ld_a'), 'aal2', 'staff_read', 'lead_dashboard', '{"range":"today"}') as sales, app.door(test.id('staff:ld_adm'), 'aal2', 'staff_read', 'lead_dashboard', '{"range":"today"}') as adm;
create function pg_temp.up(p_who text, p_key text) returns bigint language sql as $$
  select case p_who when 'sales' then (a.sales #>> array['totals', p_key])::bigint - (b.sales #>> array['totals', p_key])::bigint else (a.adm #>> array['totals', p_key])::bigint - (b.adm #>> array['totals', p_key])::bigint end from ld_after a, ld_before b $$;
select test.eq('an Admin counts both leads', pg_temp.up('adm', 'captured'), 2::bigint);
select test.eq('the rental counts as one request', pg_temp.up('adm', 'requested'), 1::bigint);
select test.eq('and as one rental', pg_temp.up('adm', 'booked'), 1::bigint);
select test.eq('with its money', pg_temp.up('adm', 'revenue_cents'), 5650::bigint);
select test.ok('the source is named in words', exists (select 1 from ld_after, jsonb_array_elements(adm -> 'sources') x where x ->> 'label' = 'Contact form'));
select test.eq('30 days has a bar a day', jsonb_array_length(app.door(test.id('staff:ld_adm'), 'aal2', 'staff_read', 'lead_dashboard', '{"range":"30"}') -> 'series'), 30);
select test.ok('all time adds up to at least today', (app.door(test.id('staff:ld_adm'), 'aal2', 'staff_read', 'lead_dashboard', '{"range":"all"}') #>> '{totals,captured}')::bigint >= (select (adm #>> '{totals,captured}')::bigint from ld_after));
select test.throws('Trust and safety cannot open it', $$select app.door(test.id('staff:ld_ts'), 'aal2', 'staff_read', 'lead_dashboard', '{"range":"today"}')$$, 'This is for');
select test.eq('the server role cannot read it around the door', has_function_privilege('service_role', 'app.lead_dashboard(jsonb)', 'execute'), false);
-- a hot visitor alert says why
insert into app.visitor_signal (visitor, kind, path) values ('ld-visitor-0001', 'contact_click', '/'), ('ld-visitor-0001', 'page_view', '/'), ('ld-visitor-0001', 'page_view', '/contact');
select test.eq('the reasons, strongest first', app.hot_reasons('ld-visitor-0001', 82), 'Score 82: Tapped to call or write; Looked at 2 pages');
-- mark read takes every alert of a card at once
insert into app.alert (id, staff_id, code, tier, title, url) select test.id('ld:al' || i), test.id('staff:ld_a'), 'test', 'normal', 'Alert ' || i, '/staff/leads' from generate_series(1, 3) i;
select app.door(test.id('staff:ld_a'), 'aal2', 'staff_do', 'alert_read', jsonb_build_object('ids', test.id('ld:al1') || ',' || test.id('ld:al2')));
select test.eq('two of the three are read', (select count(*) from app.alert where id in (test.id('ld:al1'), test.id('ld:al2'), test.id('ld:al3')) and read_at is not null), 2::bigint);
