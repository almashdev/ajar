-- R1 follow-ups: games, address autofill, Search Console sync, hot-visitor alert, site health, search copy, places.
select test.suite('r1 follow-ups');
select test.mk_staff('Ana', 'admin') as ada \gset
select test.mk_staff('Mia', 'marketing') as mo \gset
select test.mk_staff('Sol', 'support') as sam \gset

-- places
select test.eq('all 444 Ontario municipalities are places', (select count(*) from app.place where region = 'ON'), 444::bigint);
select test.eq('173 single-tier, 241 lower-tier, 30 upper-tier (the official list)', (select string_agg(n::text, ',' order by tier) from (select tier, count(*) n from app.place group by tier) t), '241,173,30');
select test.ok('the places seeded first keep their ids and coordinates', exists (select 1 from app.place where id = 'sudbury' and name = 'Greater Sudbury' and lat is not null) and exists (select 1 from app.place where id = 'toronto' and gta));
select test.ok('every lower-tier place sits in its upper tier; two places with one name are apart', (select count(*) from app.place where tier = 'lower' and parent_id is null) = 0 and (select count(*) from app.place where name = 'Hamilton') = 2
  and (select parent_id from app.place where id = 'ajax') = (select id from app.place where name = 'Durham' and tier = 'upper'));
select test.ok('no coordinate is invented: a place has both or neither, and each one names its source', (select count(*) from app.place where (lat is null) <> (lng is null) or (lat is not null and coord_source is null)) = 0);
select test.ok('a place without coordinates is not in the pages search engines are given', not exists (select 1 from jsonb_array_elements(app.api('seo_pages') -> 'places') x join app.place pl on pl.id = x ->> 'id' where pl.lat is null));

-- games
select app.api('game_draw', '{"visitor": "visitor-r1f-0001"}') as g \gset
select test.ok('a draw carries the prize words, the prize table and the games that are on', :'g'::jsonb ->> 'short' <> '' and jsonb_array_length(:'g'::jsonb -> 'prizes') = 4 and (:'g'::jsonb -> 'kinds' ->> 'wheel')::integer = 1 and not :'g'::jsonb ? 'slices');
select test.eq('thirteen games are on by default', (select count(*) from jsonb_each(app.setting('game_kinds')) where value::text::integer > 0), 13::bigint);
select test.lives('an admin turns a game off', format($$select app.door(%L, 'aal2', 'admin_do', 'game_kind_set', '{"kind": "blackjack", "weight": "0"}')$$, :'ada'));
select test.eq('and it is off', (app.setting('game_kinds') ->> 'blackjack')::integer, 0);
select test.throws('an unknown game is refused', format($$select app.door(%L, 'aal2', 'admin_do', 'game_kind_set', '{"kind": "roulette", "weight": "1"}')$$, :'ada'), 'not found');
select test.throws('game settings are for administrators', format($$select app.door(%L, 'aal2', 'admin_do', 'game_kind_set', '{"kind": "wheel", "weight": "1"}')$$, :'sam'), 'administrators');

-- address autofill
insert into app.ca_address (province, num, street, unit, city, postal, lat, lng) values ('ON', '65', 'Front Street West', null, 'Toronto', 'M5J 1E6', 43.6453, -79.3806), ('ON', '650', 'Dundas Street East', '4', 'Whitby', 'L1N 2J6', 43.88, -78.93), ('ON', '12', 'Main Street', null, 'Erin', 'N0B 1T0', 43.77, -80.07);
select test.eq('a typed start finds the address', app.api('address_search', '{"q": "65 front st w"}') #>> '{items,0,label}', '65 Front Street West, Toronto, ON M5J 1E6');
select test.eq('street types and case do not matter', jsonb_array_length(app.api('address_search', '{"q": "650 DUNDAS street e"}') -> 'items'), 1);
select test.eq('a start without a number finds nothing', jsonb_array_length(app.api('address_search', '{"q": "front street"}') -> 'items'), 0);
select app.api('account_register', '{"email": "addr@example.test", "name": "Ali Lister", "password_hash": "x"}') ->> 'id' as acc \gset
select app.api('listing_start', jsonb_build_object('account_id', :'acc')) ->> 'id' as lst \gset
select app.api('address_pick', jsonb_build_object('account_id', :'acc', 'id', :'lst', 'address_id', 'ca-' || (select id from app.ca_address where city = 'Whitby'))) as pick \gset
select test.eq('picking fills the private address and postal code', :'pick'::jsonb ->> 'pickup_address' || '|' || (:'pick'::jsonb ->> 'pickup_postal'), '650 Dundas Street East, Unit 4, Whitby|L1N 2J6');
select test.eq('and the pickup area when the listing had none', :'pick'::jsonb ->> 'place_id', 'whitby');
select test.ok('the exact point is kept for distance, never in the public card', (select pickup_lat is not null from app.listing where id = :'lst') and not (select app.listing_card(l) ? 'pickup_lat' from app.listing l where id = :'lst'));
select test.throws('another account cannot set the address of this listing', format($$select app.api('address_pick', '{"account_id": "%s", "id": "%s", "address_id": "ca-1"}')$$, gen_random_uuid(), :'lst'), 'not found');
select test.throws('a made-up address id is refused', format($$select app.api('address_pick', '{"account_id": "%s", "id": "%s", "address_id": "x; drop"}')$$, :'acc', :'lst'), 'from the list');

-- per-item search copy
select app.api('listing_save', jsonb_build_object('account_id', :'acc', 'id', :'lst', 'fields', '{"title": "Cordless drill with two batteries", "category_id": "tools", "condition": "good", "price_day": "25", "description": "An 18 volt drill with two batteries, a charger and a full bit set in a hard case."}'::jsonb));
select test.ok('a listing gets its own search title from its data', (select seo_title = 'Cordless drill with two batteries: rent in Whitby' from app.listing where id = :'lst'));
select test.ok('and a description of 70 to 160 characters with the price', (select length(seo_description) between 70 and 160 and seo_description like '%$25.00 a day%' from app.listing where id = :'lst'));
select app.api('listing_save', jsonb_build_object('account_id', :'acc', 'id', :'lst', 'fields', '{"title": "Heavy duty rotary hammer drill with a full set of masonry bits and chisels in a case"}'::jsonb));
select test.ok('a long title still fits the limit', (select length(seo_title) between 20 and 53 and seo_title like '%: rent in Whitby' from app.listing where id = :'lst'));
select test.throws('search copy is for Marketing and Admin', format($$select app.door(%L, 'aal2', 'staff_do', 'listing_seo_set', '{"id": "%s", "title": "Rent a rotary hammer drill in Whitby", "description": "A heavy rotary hammer with bits and chisels, ready for a weekend of concrete work. Pick up in Whitby."}')$$, :'sam', :'lst'), 'role cannot');
select test.throws('a short title is refused', format($$select app.door(%L, 'aal2', 'staff_do', 'listing_seo_set', '{"id": "%s", "title": "Drill", "description": "A heavy rotary hammer with bits and chisels, ready for a weekend of concrete work. Pick up in Whitby."}')$$, :'mo', :'lst'), '20 to 53');
select test.lives('Marketing writes the copy', format($$select app.door(%L, 'aal2', 'staff_do', 'listing_seo_set', '{"id": "%s", "title": "Rent a rotary hammer drill in Whitby", "description": "A heavy rotary hammer with bits and chisels, ready for a weekend of concrete work. Pick up in Whitby."}')$$, :'mo', :'lst'));
select app.api('listing_save', jsonb_build_object('account_id', :'acc', 'id', :'lst', 'fields', '{"title": "Rotary hammer drill kit"}'::jsonb));
select test.eq('written copy stays when the listing changes', (select seo_title from app.listing where id = :'lst'), 'Rent a rotary hammer drill in Whitby');
select app.door(:'mo', 'aal2', 'staff_do', 'listing_seo_set', jsonb_build_object('id', :'lst'));
select test.eq('clearing it goes back to the copy written from the listing', (select seo_title from app.listing where id = :'lst'), 'Rotary hammer drill kit: rent in Whitby');

-- Search Console
select test.eq('nothing is due before it is connected', app.api('gsc_begin', '{}') ->> 'due', 'false');
select test.throws('only an admin connects it', format($$select app.api('gsc_connect', '{"staff_id": "%s", "email": "x@example.test"}')$$, :'mo'), 'administrators');
select app.api('gsc_connect', jsonb_build_object('staff_id', :'ada', 'email', 'Owner@Example.Test', 'fake', true));
select app.api('gsc_begin', '{"fake": true}') as b \gset
select test.ok('connected: the day''s sync is due, with a stand-in token for the fake adapter only', (:'b'::jsonb ->> 'due')::boolean and :'b'::jsonb ->> 'refresh_token' = 'fake-refresh-token' and jsonb_typeof(:'b'::jsonb -> 'pages') = 'array');
select test.eq('not tried twice within the hour', app.api('gsc_begin', '{"fake": true}') ->> 'due', 'false');
select test.ok('without the fake flag there is no token to hand out', app.api('gsc_begin', '{"force": true}') ->> 'refresh_token' is null);
select app.api('gsc_finish', '{"ok": true, "property": "sc-domain:ajar.rent", "window_start": "2026-10-10", "window_end": "2026-11-06", "totals": {"clicks": 12, "impressions": 340, "ctr": 0.035, "position": 9.5},
  "pages": [{"path": "/rent/tools", "clicks": 7, "impressions": 200, "ctr": 0.035, "position": 8.2}, {"path": "/", "clicks": 5, "impressions": 140, "ctr": 0.036, "position": 11}, {"path": "/earn/found-in-search", "clicks": 0, "impressions": 5, "ctr": 0, "position": 20}, {"path": "/earn/hardly-seen", "clicks": 0, "impressions": 4, "ctr": 0, "position": 3}],
  "rows": [{"path": "/rent/tools", "query": "rent a drill toronto", "clicks": 4, "impressions": 90, "ctr": 0.04, "position": 7.1}],
  "inspected": [{"path": "/rent/tools", "state": "Submitted and indexed", "bucket": "indexed", "sitemap": "sitemap.xml", "last_crawl": "2026-11-01T00:00:00Z"}], "sitemap": {"path": "https://ajar.rent/sitemap.xml", "ok": true, "error": null}, "warning": null}');
select app.door(:'mo', 'aal2', 'staff_read', 'search_console') as sc \gset
select test.ok('Marketing reads the figures', (:'sc'::jsonb ->> 'clicks')::integer = 12 and :'sc'::jsonb #>> '{pages,0,path}' = '/rent/tools' and :'sc'::jsonb #>> '{queries,0,query}' = 'rent a drill toronto' and (:'sc'::jsonb #>> '{coverage,indexed}')::integer = 1);
select test.eq('pages people found are remembered: a click, or 5 showings at place 20 or better (0207)', app.api('seo_earned_paths', '{}'), '["/rent/tools", "/", "/earn/found-in-search"]'::jsonb);
select test.eq('done for today', app.api('gsc_begin', '{"force": true}') ->> 'due', 'false');
select test.throws('Support does not read Search Console', format($$select app.door(%L, 'aal2', 'staff_read', 'search_console')$$, :'sam'), 'role cannot');
select test.ok('connecting ticked the owner step', (select done_at is not null from app.owner_step where code = 'search_console'));
select app.api('gsc_finish', '{"ok": false, "error": "Google refused the token"}');
select test.eq('a failed sync is kept as an error', (select status || ':' || last_error from app.gsc_link), 'error:Google refused the token');
select test.lives('an admin disconnects', format($$select app.door(%L, 'aal2', 'admin_do', 'gsc_disconnect')$$, :'ada'));

-- hot visitor
insert into app.visitor_signal (visitor, kind, path) select 'hot-visitor-000001', k, '/listing/x' from unnest(array['contact_click', 'contact_click', 'form_started', 'browse', 'page_view']) k;
insert into app.visitor_signal (visitor, kind, path) values ('cold-visitor-00001', 'page_view', '/');
select test.eq('the score is the kit''s: weights, at most three of a kind', app.intent_score('hot-visitor-000001'), 68);
insert into app.visitor_signal (visitor, kind, path) select 'hot-visitor-000001', 'page_view', '/' from generate_series(1, 20);
select test.eq('twenty reloads are not twenty times as keen', app.intent_score('hot-visitor-000001'), 70);
select test.eq('one alert for the visitor who turned hot', (app.api('tick_signals') ->> 'hot')::integer, 1);
select test.ok('for Admin, Support and Marketing, not for Finance', (select count(*) from app.alert where code = 'hot_visitor' and staff_id in (:'ada', :'mo', :'sam')) = 3 and not exists (select 1 from app.alert a join app.staff s on s.id = a.staff_id where a.code = 'hot_visitor' and s.role in ('finance', 'trust_safety')));
select test.eq('not again while they stay hot', (app.api('tick_signals') ->> 'hot')::integer, 0);
select test.ok('staff see the interest beside the visitor', exists (select 1 from jsonb_array_elements(app.door(:'sam', 'aal2', 'staff_read', 'visitors')) v where v ->> 'level' = 'hot' and (v ->> 'score')::integer = 70));

-- site health
select app.api('job_report', '{"jobs": [{"name": "outbox", "ok": false, "error": "TypeError"}, {"name": "upkeep", "ok": true}]}');
select app.api('job_report', '{"jobs": [{"name": "outbox", "ok": false, "error": "TypeError"}]}');
select test.eq('two failures are not yet a problem', jsonb_array_length(app.api('tick_health') -> 'notices'), 0);
select app.api('job_report', '{"jobs": [{"name": "outbox", "ok": false, "error": "TypeError"}]}');
select app.api('tick_health') as h1 \gset
select test.ok('the third in a row sends one site health email to the admins', jsonb_array_length(:'h1'::jsonb -> 'notices') = 1 and :'h1'::jsonb #>> '{notices,0,code}' = 'staff_site_health' and :'h1'::jsonb #>> '{notices,0,data,problem}' like 'The outbox job failed 3 times%');
select test.ok('and alerts the admin in the portal', exists (select 1 from app.alert where code = 'site_health' and staff_id = :'ada' and read_at is null));
select test.eq('nothing repeats while the problem lasts', jsonb_array_length(app.api('tick_health') -> 'notices'), 0);
select test.eq('the admin page shows it', jsonb_array_length(app.door(:'ada', 'aal2', 'admin_read', 'site_health') -> 'problems'), 1);
select app.api('job_report', '{"jobs": [{"name": "outbox", "ok": true}]}');
select test.eq('when the job works again one email says so', app.api('tick_health') #>> '{notices,0,code}', 'staff_site_recovered');
select test.eq('and the problem is gone', (select count(*) from app.health_problem), 0::bigint);

-- owner steps
select test.ok('the deploy annotation lists the open owner steps with the exact step', jsonb_array_length(app.api('owner_steps')) >= 10 and app.api('owner_steps') #>> '{0,step}' is not null);
select test.ok('no owner step names a host the site does not use', not exists (select 1 from app.owner_step where how ilike '%worker%' or how ilike '%vercel%'));
