-- 0255 (almash REQ-151): Bing hears of new and changed pages. Until now every changed page was written down as "no key" and never sent,
-- because INDEXNOW_KEY was never filled in on the server. The key now comes from the site's address (src/app/indexnow.txt/route.ts).
-- Those pages of the last 60 days go out once, and so do the new answer pages.
insert into app.indexnow_queue (path)
select distinct path from (
  select path from app.indexnow_queue where outcome = 'no key' and queued_at > now() - interval '60 days'
  union all select unnest(array['/', '/rent', '/list-your-items', '/how-it-works', '/faq', '/answers',
    '/answers/rent-camera-lens-toronto',
    '/answers/rent-pressure-washer-mississauga',
    '/answers/rent-almost-anything-ontario',
    '/answers/rent-party-tent-folding-tables-brampton',
    '/answers/rent-camping-gear-toronto',
    '/answers/rent-out-tools-make-money-toronto',
    '/answers/peer-to-peer-rental-marketplace-canada',
    '/answers/rent-projector-weekend-toronto',
    '/answers/rent-paddle-board-gta',
    '/answers/rent-carpet-cleaner-scarborough'])) q
where not exists (select 1 from app.indexnow_queue w where w.path = q.path and w.sent_at is null);

update app.owner_step set done_at = coalesce(done_at, now()), title = 'Search engines are told about changed pages', how = 'Nothing to do: the key comes from the site''s address.' where code = 'indexnow';

update app.schema_marker set version = 255, applied_at = now();
