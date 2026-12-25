-- 0130, 0131: only things a person can rent are shown (REQ-029, REQ-031), the staff item catalogue, pages to refresh (platform REQ-110).
select test.suite('seo_rentable');
create temp table names (expected text, name text, grp text, kind text);
insert into names values
  ('ok', 'hammer drill', 'drill', 'type'), ('ok', 'theodolite', 'measuring instrument', 'type'), ('ok', 'oud', 'lute', 'type'), ('ok', 'djembe', 'drum', 'type'), ('ok', 'sextant', 'optical instrument', 'type'),
  ('ok', 'spokeshave', 'hand tool', 'type'), ('ok', 'nail gun', 'power tool', 'type'), ('ok', 'heat gun', 'power tool', 'type'), ('ok', 'French horn', 'brass instrument', 'type'), ('ok', 'Allen wrench', 'wrench', 'type'),
  ('ok', 'DSLR camera', 'camera', 'type'), ('ok', 'Dutch oven', 'cookware', 'type'), ('ok', 'BMX bike', 'bicycle', 'type'), ('unsure', 'T-shirt cannon', 'device', 'type'), ('ok', 'folding chair', 'chair', 'type'),
  ('ok', 'rocking chair', 'chair', 'type'), ('ok', 'rice cooker', 'kitchen appliance', 'type'), ('ok', 'chainsaw', 'saw', 'type'), ('ok', 'table saw', 'saw', 'type'), ('ok', 'snowblower', 'machine', 'type'),
  ('ok', 'inflatable boat', 'boat', 'type'), ('ok', 'folding kayak', 'kayak', 'type'), ('ok', 'chess', 'board game', 'type'), ('ok', 'backgammon', 'board game', 'type'), ('ok', 'cocktail dress', 'dress', 'type'),
  ('ok', 'kimono', 'clothing', 'type'), ('ok', 'wheelchair', 'mobility aid', 'type'), ('ok', 'metal detector', 'detector', 'type'), ('ok', 'torpedo level', 'level', 'type'), ('ok', 'sabre saw', 'power saw', 'type'),
  ('ok', 'bouncy castle', 'inflatable', 'type'), ('ok', 'karaoke machine', 'machine', 'type'), ('ok', 'hockey stick', 'sports equipment', 'type'), ('ok', 'fog machine', 'machine', 'type'), ('ok', 'sewing machine', 'machine', 'type'),
  ('ok', 'dining room table', 'table', 'type'), ('ok', 'motorhome', 'recreational vehicle', 'type'), ('ok', 'tent', 'shelter', 'type'), ('ok', 'tennis racket', 'racket', 'type'), ('ok', 'mortar mixer', 'machine', 'type'),
  ('weapon', 'rifle', 'firearm', 'type'), ('weapon', 'cartridge', 'ammunition', 'type'), ('weapon', 'crossbow', 'bow', 'type'), ('weapon', 'longsword', 'sword', 'type'), ('weapon', 'flintlock mechanism', 'firearm action', 'type'),
  ('weapon', 'hand grenade', 'explosive weapon', 'type'), ('weapon', 'machine gun', 'automatic firearm', 'type'), ('weapon', 'air gun', 'gun', 'type'), ('weapon', 'katana', 'Japanese sword', 'type'), ('named', 'Boeing 747', 'wide-body aircraft', 'type'),
  ('named', 'Toyota Corolla', 'compact car', 'type'), ('named', 'Stradivarius', 'violin', 'type'), ('named', 'PlayStation 4', 'home video game console', 'type'), ('named', 'Leopard 2', 'main battle tank', 'type'), ('named', 'ancient Greek lyre', 'lyre', 'type'),
  ('historical', 'death mask relic', 'mask', 'type'), ('historical', 'sarcophagus', 'coffin', 'type'), ('historical', 'stone age hand axe', 'axe', 'type'), ('historical', 'coffin', 'funerary box', 'type'), ('not_rentable', 'aircraft carrier', 'warship', 'type'),
  ('not_rentable', 'steam locomotive', 'locomotive', 'type'), ('not_rentable', 'oil tanker', 'tanker', 'type'), ('not_rentable', 'texas hold ''em', 'poker', 'type'), ('not_rentable', 'solitaire', 'card game', 'type'), ('not_rentable', 'operating system', 'software', 'type'),
  ('not_rentable', 'supercomputer', 'computer', 'type'), ('not_rentable', 'toilet', 'plumbing fixture', 'type'), ('not_rentable', 'bulk carrier', 'cargo ship', 'type'), ('not_rentable', 'escalator', 'conveyor', 'type'), ('unsure', 'questionnaire', 'research instrument', 'type'),
  ('unsure', 'abacus', 'tool', 'type'), ('unsure', 'widget', 'object', 'type'), ('unsure', 'key', 'device', 'type'), ('single', 'Canon EOS 5D', 'camera', 'model'), ('single', 'HMS Victory', 'ship of the line', 'model'),
  ('weapon', '.360 bore', null, 'model'), ('weapon', '.44 AMP', null, 'model');
select test.eq('the rule reads each name as expected (' || (select count(*) from names) || ' names)',
  (select coalesce(string_agg(name || ' = ' || got, '; '), 'all as expected') from (select name, expected, coalesce(app.seo_hide_reason('Wikidata', kind, name, jsonb_build_object('group', grp)), 'ok') got from names) x where got <> expected), 'all as expected');
select test.ok('every seed item stays shown', not exists (select 1 from app.seo_item where source = 'ajar_seed' and hidden_reason is not null) and exists (select 1 from app.seo_item where slug = 'pressure-washer' and hidden_reason is null));

select test.eq('taxonomy names: tools stay, used-up things go', (select string_agg(n || '=' || coalesce(app.seo_hide_reason('Shopify Product Taxonomy', 'type', n, '{"group": "Hardware > Tools"}'), 'shown'), ', ' order by o) from unnest(array['Tile Saw', 'Flameless Candle', 'Wine Rack', 'Candle', 'Live Worm', 'Bleach', 'Fly Fishing Reel', 'Fly Tying Feather', 'Airsoft Rifle']) with ordinality x(n, o)),
  'Tile Saw=shown, Flameless Candle=shown, Wine Rack=shown, Candle=not_rentable, Live Worm=not_rentable, Bleach=not_rentable, Fly Fishing Reel=shown, Fly Tying Feather=not_rentable, Airsoft Rifle=weapon');
-- a new import follows the same rule, on insert and when a name changes
insert into app.seo_item (slug, category_id, kind, name, source, facts) values
  ('t-360-bore', 'tools', 'model', '.360 bore', 'Wikidata', '{"group": "ammunition"}'), ('t-hms-victory', 'tools', 'model', 'HMS Victory', 'Wikidata', '{"group": "ship of the line"}'),
  ('t-drill', 'tools', 'type', 'hammer drill test', 'Wikidata', '{"group": "drill"}'), ('t-abacus', 'tools', 'type', 'abacus', 'Wikidata', '{"group": "tool"}'),
  ('t-tax', 'tools', 'type', 'Tile Saws test', 'Shopify product taxonomy', '{}'), ('t-tax-ammo', 'tools', 'type', 'Ammunition reloading presses', 'Shopify product taxonomy', '{}');
select test.eq('an import is judged as it lands', (select string_agg(slug || '=' || coalesce(hidden_reason, 'shown'), ' ' order by slug) from app.seo_item where slug like 't-%'),
  't-360-bore=weapon t-abacus=unsure t-drill=shown t-hms-victory=single t-tax=shown t-tax-ammo=weapon');
select test.ok('nothing is deleted: hidden items are still rows', (select count(*) from app.seo_item where slug like 't-%') = 6);
select app.seo_refresh_vs_rank();
select test.ok('a hidden item is in no comparison pool', not exists (select 1 from app.seo_item where hidden_reason is not null and vs_rank is not null));
select test.ok('the pool still has no gaps', (select count(*) = max(vs_rank) from app.seo_item where category_id = 'tools' and vs_rank is not null));
select test.eq('the catalogue count is what a visitor can open', (app.api('seo_catalogue', '{"category": "tools"}') ->> 'total')::bigint, (select count(*) from app.seo_item where category_id = 'tools' and hidden_reason is null));
select test.ok('the list carries no hidden name', app.api('seo_catalogue', '{"category": "tools", "limit": 500}')::text !~ '360 bore|Victory|abacus' and app.api('seo_catalogue', '{"category": "tools", "limit": 500}')::text ~ 'Hammer drill test');
select test.eq('a hidden item answers only where to go', app.api('seo_item', '{"slug": "t-360-bore"}'), '{"hidden": true, "category_id": "tools"}'::jsonb);
select test.ok('a hidden item is in no sitemap file', app.api('seo_sitemap', '{"kind": "items", "limit": 50000}')::text !~ 't-360-bore|t-hms-victory|t-abacus|t-tax-ammo' and app.api('seo_sitemap', '{"kind": "lend", "limit": 50000}')::text !~ 't-360-bore|t-hms-victory');
select test.ok('a hidden item is related to nothing', app.api('seo_item', '{"slug": "pressure-washer"}') -> 'related' @> '[{"slug": "t-360-bore"}]' is not true);

-- ---- the staff screen
select test.mk_staff('RenAdm', 'admin') as adm \gset
select test.mk_staff('RenMkt', 'marketing') as mkt \gset
select test.mk_staff('RenSup', 'support') as sup \gset
select test.throws('support does not edit the item catalogue', format($$select app.door(%L, 'aal2', 'staff_do', 'item_page_set', '{"id": "t-drill", "do": "hide"}')$$, :'sup'), '');
select test.throws('support does not read it', format($$select app.door(%L, 'aal2', 'staff_read', 'item_pages', '{}')$$, :'sup'), '');
select app.door(:'mkt', 'aal2', 'staff_read', 'item_pages', '{"q": "abacus", "state": "hidden"}') as r \gset
select test.ok('a hidden item is found with its reason', :'r'::jsonb #>> '{rows,0,slug}' = 't-abacus' and :'r'::jsonb #>> '{rows,0,hidden_reason}' = 'unsure' and (:'r'::jsonb ->> 'total')::integer = 1);
select test.ok('the counts by category are honest', (select (c ->> 'shown')::bigint = (select count(*) from app.seo_item where category_id = 'tools' and hidden_reason is null) and (c ->> 'hidden')::bigint = (select count(*) from app.seo_item where category_id = 'tools' and hidden_reason is not null)
  from jsonb_array_elements(:'r'::jsonb -> 'categories') c where c ->> 'id' = 'tools'));
select app.door(:'mkt', 'aal2', 'staff_do', 'item_page_set', '{"id": "t-abacus", "do": "show"}');
select test.ok('a person switches one item back', (select hidden_reason is null and vs_rank is not null from app.seo_item where slug = 't-abacus') and app.api('seo_item', '{"slug": "t-abacus"}') #>> '{item,slug}' = 't-abacus');
update app.seo_item set facts = facts || '{"new": 1}' where slug = 't-abacus';
select test.ok('the next import keeps the choice', (select hidden_reason is null from app.seo_item where slug = 't-abacus'));
select test.throws('a weapon is never switched on', format($$select app.door(%L, 'aal2', 'staff_do', 'item_page_set', '{"id": "t-360-bore", "do": "show"}')$$, :'adm'), 'never shown');
update app.seo_item set staff_choice = 'show' where slug = 't-360-bore';
select test.eq('not even by a direct write', (select hidden_reason from app.seo_item where slug = 't-360-bore'), 'weapon');
select app.door(:'mkt', 'aal2', 'staff_do', 'item_page_set', '{"id": "t-drill", "do": "hide"}');
select test.ok('a person hides one item', (select hidden_reason = 'staff' and vs_rank is null from app.seo_item where slug = 't-drill'));
select app.door(:'mkt', 'aal2', 'staff_do', 'item_page_set', '{"id": "t-drill", "do": "rule"}');
select test.ok('and gives it back to the rule', (select hidden_reason is null and staff_choice is null from app.seo_item where slug = 't-drill'));
select app.door(:'mkt', 'aal2', 'staff_do', 'item_page_set', '{"id": "t-drill", "do": "price", "price": "349.99"}');
select test.eq('the estimated new price is saved in cents', (select buy_cents::bigint from app.seo_item where slug = 't-drill'), 34999::bigint);
select test.throws('a price has a form', format($$select app.door(%L, 'aal2', 'staff_do', 'item_page_set', '{"id": "t-drill", "do": "price", "price": "about 300"}')$$, :'mkt'), 'as dollars');
select app.door(:'mkt', 'aal2', 'staff_do', 'item_page_set', '{"id": "t-drill", "do": "popular", "popular": true, "sort": "1"}');
select test.eq('popular number 1 leads its category', app.api('seo_catalogue', '{"category": "tools"}') #>> '{items,0,slug}', 't-drill');
select app.door(:'mkt', 'aal2', 'staff_do', 'item_model_set', '{"id": "tools", "pct": "7.5", "min_day": "12"}');
select test.ok('the category percent feeds the estimate', (app.api('seo_item', '{"slug": "t-drill"}') #>> '{model,rent_day_pct}')::numeric = 7.5);
select test.throws('a percent has limits', format($$select app.door(%L, 'aal2', 'staff_do', 'item_model_set', '{"id": "tools", "pct": "80", "min_day": "12"}')$$, :'mkt'), 'between 0.1 and 50');
select test.ok('every change is in the audit log with before and after', (select count(*) from app.audit_log where actor = :'mkt' and action = 'item_page_set' and detail ? 'from' and detail ? 'to') = 5 and exists (select 1 from app.audit_log where actor = :'mkt' and action = 'item_model_set'));

-- ---- the six posts
select test.eq('six posts are live, each with its search title and description', (select count(*) from app.content c where kind = 'post' and app.content_live(c) and length(meta_title) between 20 and 60 and length(meta_description) between 70 and 160
  and slug in ('check-a-rented-tool-at-pickup', 'set-a-fair-day-price', 'rent-or-buy-a-simple-test', 'backyard-party-rental-checklist', 'first-camping-trip-with-rented-gear', 'listing-photos-that-answer-questions')), 6::bigint);

-- ---- pages to refresh
select id as post from app.content where slug = 'set-a-fair-day-price' \gset
select test.throws('support does not open the refresh list', format($$select app.door(%L, 'aal2', 'staff_read', 'page_refresh', '{}')$$, :'sup'), '');
delete from app.gsc_rewrite_queue; update app.gsc_link set status = 'connected' where id;
select app.api('gsc_finish', '{"ok": true, "property": "sc-domain:ajar.rent", "window_start": "2026-10-10", "window_end": "2026-11-06", "totals": {}, "candidates": [{"path": "/blog/set-a-fair-day-price", "reason": "stale", "clicks": 9, "impressions": 300, "ctr": 0.03, "position": 7.2, "queries": [{"query": "rental price"}]}, {"path": "/rent-a/pressure-washer", "reason": "stale"}]}');
select app.door(:'mkt', 'aal2', 'staff_read', 'page_refresh', '{}') as f \gset
select test.ok('the sync lists a stale written page with its reason, and only written pages', jsonb_array_length(:'f'::jsonb -> 'queue') = 1 and :'f'::jsonb #>> '{queue,0,reason}' = 'stale');
select :'f'::jsonb #>> '{queue,0,id}' as q \gset
select body as oldbody from app.content where slug = 'set-a-fair-day-price' \gset
select app.door(:'mkt', 'aal2', 'staff_do', 'page_refresh_do', jsonb_build_object('id', :'q', 'do', 'draft', 'by', 'ai', 'title', 'How to set a fair day price', 'body', :'oldbody' || ' Checked again.', 'meta_title', 'How to set a fair day price for your item', 'meta_description', 'A simple way to price a rental: start from what it costs new, look at what neighbours ask, then adjust.'));
select test.ok('a draft changes nothing on the site', (select body = :'oldbody' from app.content where id = :'post') and (select status = 'drafted' and draft_by = 'ai' from app.gsc_rewrite_queue where id::text = :'q'));
select test.throws('an unchanged text is not a refresh', format($$select app.door(%L, 'aal2', 'staff_do', 'page_refresh_do', (select jsonb_build_object('id', %L, 'do', 'approve', 'title', title, 'body', body, 'meta_title', meta_title, 'meta_description', meta_description) from app.content where id = %L))$$, :'mkt', :'q', :'post'), 'Nothing changed');
select app.door(:'mkt', 'aal2', 'staff_do', 'page_refresh_do', jsonb_build_object('id', :'q', 'do', 'approve') || (select draft from app.gsc_rewrite_queue where id::text = :'q'));
select test.ok('a person approves and the page changes, with the old text in the log', (select body like '%Checked again.' from app.content where id = :'post') and (select status = 'written' and decided_by = :'mkt' from app.gsc_rewrite_queue where id::text = :'q')
  and exists (select 1 from app.audit_log where action = 'page_refresh' and detail #>> '{from,body}' = :'oldbody'));
select test.ok('a page just written waits before it is listed again', (select count(*) from app.gsc_rewrite_queue where status = 'queued') = 0);
