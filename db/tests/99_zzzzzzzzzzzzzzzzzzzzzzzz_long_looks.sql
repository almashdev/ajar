-- 0238 REQ-051: a long look and an unsent request are leads; a claimed business hears of them, never of who.
select test.mk_account('LouLooker') as lou \gset
select i.id as item, i.business_id as biz from app.source_item i join app.shop_open_item o on o.item_id = i.id join app.source_business b on b.id = i.business_id where b.claimed_at is null and not exists (select 1 from app.biz_lead x where x.item_id = i.id) order by i.id desc limit 1 \gset
select test.eq('a shop item page is known by its path', (select item_id::text from app.biz_about('/request/' || :'item' || '?x=1')), :'item');
select test.eq('other pages are not an item', (select count(*) from app.biz_about('/rent')), 0::bigint);
select test.eq('a stranger who looks is not a lead', app.api('lead_look', jsonb_build_object('browser', gen_random_uuid(), 'about', '/request/' || :'item')) ->> 'ok', 'false');
select test.eq('a signed in person who looks is', app.api('lead_look', jsonb_build_object('browser', gen_random_uuid(), 'account_id', :'lou', 'about', '/request/' || :'item')) ->> 'ok', 'true');
select test.eq('once, however often they look', app.api('lead_look', jsonb_build_object('browser', gen_random_uuid(), 'account_id', :'lou', 'about', '/request/' || :'item')) ->> 'ok', 'false');
select test.eq('the team reads it as a lead', (select count(*) from app.lead where form = 'long_look' and account_id = :'lou'), 1::bigint);
select test.eq('a shop that has not joined is not emailed', jsonb_array_length(app.api('lead_interest_due', '{}') -> 'notices'), 0);
-- the shop claims its page: the next news is emailed, once a day, and listed, with nothing about the person
select test.mk_account('SamShop') as owner \gset
update app.source_business set account_id = :'owner', claimed_at = now() where id = :'biz';
update app.biz_lead set told_at = null, at = now() - interval '1 hour' where business_id = :'biz';
delete from app.biz_told where business_id = :'biz';
select app.api('lead_interest_due', '{}') as due \gset
select test.eq('the claimed shop is emailed', :'due'::jsonb #>> '{notices,0,code}', 'lister_interest');
select test.ok('with nothing about the person', :'due' !~* 'loulooker');
select test.eq('not again the same day', jsonb_array_length(app.api('lead_interest_due', '{}') -> 'notices'), 0);
select app.leads_mine(jsonb_build_object('account_id', :'owner')) -> 'interest' as seen \gset
select test.ok('its page lists the look', :'seen'::jsonb @> '[{"stage": "look"}]');
select test.ok('and nothing about the person', :'seen' !~* 'loulooker|@|\+1');
-- a request ends the earlier interest
select app.api('item_ask_create', jsonb_build_object('item_id', :'item', 'account_id', :'lou', 'phone', '+16135550177', 'start', current_date + 60, 'end', current_date + 61)) ->> 'id' as ask \gset
select test.eq('a sent request replaces the look', (select string_agg(stage, ',') from app.biz_lead where item_id = :'item'), 'request');
select app.account_erase(:'lou');
select test.eq('an erased account is nobody''s news', (select count(*) from app.biz_lead where item_id = :'item'), 0::bigint);
-- a request typed on the item page and not sent reaches the business the same way
select test.mk_account('UmaUnsent') as uma \gset
select app.api('lead_typed', jsonb_build_object('browser', gen_random_uuid(), 'account_id', :'uma', 'form', 'item_ask', 'about', '/request/' || :'item', 'finish', true));
select app.lead_follow(now() + interval '1 hour') is not null as followed \gset
select test.eq('an unsent request is listed as unfinished', (select string_agg(stage, ',') from app.biz_lead where item_id = :'item'), 'unfinished');
-- the owner is not their own interest; a typed address of somebody else tells a business nothing
select test.eq('an owner who looks at their own item is not counted', app.api('lead_look', jsonb_build_object('browser', gen_random_uuid(), 'account_id', :'owner', 'about', '/request/' || :'item')) ->> 'ok', 'false');
select gen_random_uuid() as b1 \gset
select app.api('lead_typed', jsonb_build_object('browser', :'b1', 'form', 'item_ask', 'about', '/contact', 'finish', false, 'email', 'umaunsent@example.test'));
select app.api('lead_look', jsonb_build_object('browser', :'b1', 'about', '/request/' || :'item'));
select test.eq('a guest''s row is new whoever''s address was typed', (select string_agg(stage, ',' order by stage) from app.biz_lead where item_id = :'item'), 'look,unfinished');
-- typed on the item's own page: the news is the same whoever's address it is, and it goes when the form is taken back
select gen_random_uuid() as b2, gen_random_uuid() as b3 \gset
select count(*) as before from app.biz_lead where item_id = :'item' and stage = 'unfinished' \gset
select app.api('lead_typed', jsonb_build_object('browser', :'b2', 'form', 'item_ask', 'about', '/request/' || :'item', 'finish', false, 'email', 'umaunsent@example.test'));
select app.api('lead_typed', jsonb_build_object('browser', :'b3', 'form', 'item_ask', 'about', '/request/' || :'item', 'finish', false, 'email', 'nobody.knows@example.test'));
select test.eq('a known and an unknown address give the business the same news', (select count(*) - :before from app.biz_lead where item_id = :'item' and stage = 'unfinished'), 2::bigint);
select app.api('lead_forget', jsonb_build_object('browser', :'b2'));
select test.eq('what was taken back is no news', (select count(*) - :before from app.biz_lead where item_id = :'item' and stage = 'unfinished'), 1::bigint);
select l.account_id as lister, l.slug as own from app.listing l where l.status = 'published' and l.slug is not null order by l.id limit 1 \gset
select test.eq('a lister who looks at their own listing is no lead', app.api('lead_look', jsonb_build_object('browser', gen_random_uuid(), 'account_id', :'lister', 'about', '/listing/' || :'own')) ->> 'ok', 'false');
