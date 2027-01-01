-- 0260, 0262: a photo that is gone from a shop's website is forgotten, and stays out
select test.suite('photo gone');
select i.id as item from app.source_item i where i.ref is not null and i.gone_at is null order by i.id limit 1 \gset
update app.source_item set photos = '{https://p.example.test/1.jpg,https://p.example.test/2.jpg}', photo_url = 'https://p.example.test/' where id = :'item';
create function pg_temp.say(p_url text, p_answer text) returns text language sql as $$ select app.api('source_photo_answer', jsonb_build_object('url', p_url, 'answer', p_answer)) ->> 'dropped' $$;
create function pg_temp.later(p interval) returns void language sql as $$ update app.photo_bad set last_at = last_at - p, first_at = first_at - p where dropped_at is null $$;
select test.eq('one "gone" is not enough', pg_temp.say('https://p.example.test/1.jpg', 'gone'), '0');
select pg_temp.later('7 hours');
select test.eq('the same day counts once', pg_temp.say('https://p.example.test/1.jpg', 'gone'), '0');
select test.eq('so the count stands at one', (select gone::int from app.photo_bad where url = 'https://p.example.test/1.jpg'), 1);
select pg_temp.later('21 hours');
select test.eq('a good answer starts again', pg_temp.say('https://p.example.test/1.jpg', 'ok'), '0');
select test.eq('so this is the first day', pg_temp.say('https://p.example.test/1.jpg', 'gone'), '0');
select pg_temp.later('21 hours');
select test.eq('two days of gone keep the photo', pg_temp.say('https://p.example.test/1.jpg', 'gone'), '0');
select pg_temp.later('21 hours');
select test.eq('gone on a third day: forgotten', pg_temp.say('https://p.example.test/1.jpg', 'gone'), '1');
select test.eq('the other photo moves up', (select photos::text from app.source_item where id = :'item'), '{https://p.example.test/2.jpg}');
select pg_temp.say('https://p.example.test/2.jpg', 'refused'), pg_temp.later('21 hours') from generate_series(1, 5);
select test.eq('a website down for four days keeps its photo', (select photos::text from app.source_item where id = :'item'), '{https://p.example.test/2.jpg}');
select pg_temp.later('1 day');
select test.eq('down for longer: forgotten', pg_temp.say('https://p.example.test/2.jpg', 'refused'), '1');
select test.ok('the item has no photo now and says so', (select photos = '{}' and not has_photo and photo_url is null from app.source_item where id = :'item'));
update app.source_item set photos = '{https://p.example.test/1.jpg,https://p.example.test/3.jpg}' where id = :'item';
select test.eq('a later read does not bring it back', (select photos::text from app.source_item where id = :'item'), '{https://p.example.test/3.jpg}');
update app.photo_bad set dropped_at = now() - interval '61 days';
select pg_temp.say('https://p.example.test/3.jpg', 'ok');
select test.eq('after 60 days an address may try again', (select count(*) from app.photo_bad), 0::bigint);
