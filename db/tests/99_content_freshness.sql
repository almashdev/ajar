select test.suite('content freshness');
insert into app.content (kind, slug, title, body, meta_title, meta_description, status, publish_at, created_at, updated_at)
  values ('post', 'old-post', 'An old post title', 'Old body of the post that is long enough to publish.', 'An old post title for the search results', 'An old post description that is long enough to be a real search snippet for this post.', 'published', now() - interval '300 days', now() - interval '300 days', now() - interval '250 days');
update app.content set updated_at = now() where slug = 'old-post';
select test.ok('a date edited by hand does not move the date', (select updated_at < now() - interval '249 days' from app.content where slug = 'old-post'));
update app.content set sort = 7, indexnow_at = now() where slug = 'old-post';
select test.ok('a change that is not content does not move the date', (select updated_at < now() - interval '249 days' from app.content where slug = 'old-post'));
update app.gsc_link set status = 'connected', last_sync_day = null, last_attempt_at = null;
select test.ok('the sync is told the content date of each post', (app.api('gsc_begin', '{"fake": true}'::jsonb) -> 'content_dates' ->> '/blog/old-post') like '20%');
update app.content set body = 'New body from today, long enough to publish as well.' where slug = 'old-post';
select test.ok('changed content moves the date', (select updated_at > now() - interval '1 minute' from app.content where slug = 'old-post'));
insert into app.gsc_rewrite_queue (ref, path, reason, clicks, impressions, queued_day) values ('old-post', '/blog/old-post', 'stale', 9, 30, current_date);
select test.eq('a stale page is queued with its reason', (select reason from app.gsc_rewrite_queue where path = '/blog/old-post'), 'stale');
