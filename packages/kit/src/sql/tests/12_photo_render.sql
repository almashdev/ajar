-- kit photos (photo-render.sql.tmpl): the real photo stays until a render passes; three tries; timeouts count; spend cap.
select test.suite('kit photo render');
set role service_role;
select app.photo_render_queue('listing_photo', '00000000-0000-4000-8000-0000000000f1', 'listing/a.jpg', 'image/jpeg');
select app.photo_render_queue('listing_photo', '00000000-0000-4000-8000-0000000000f2', 'handover/b.jpg', 'image/jpeg', true);
select test.eq('the real photo shows before any render', app.photo_render_shown('listing_photo', '00000000-0000-4000-8000-0000000000f1', 'listing/a.jpg'), 'listing/a.jpg');
select test.eq('a sensitive photo is never claimed', jsonb_array_length(app.photo_render_claim(10)), 1);
reset role;
update app.photo_render set locked_until = now() - interval '1 minute' where status = 'rendering';
set role service_role;
select test.eq('a timed-out claim is a try, and it is claimed again', (app.photo_render_claim(10) -> 0 ->> 'tries')::int, 2);
reset role;
select id as pr_id from app.photo_render where status = 'rendering' \gset
set role service_role;
select app.photo_render_result(:'pr_id', '{"ok": false, "refused": true, "reason": "wrong_shape"}');
reset role;
select test.eq('refused: redo, tries kept', (select status || ' ' || tries from app.photo_render where source_id = '00000000-0000-4000-8000-0000000000f1'), 'redo 2');
set role service_role;
select test.eq('still the real photo', app.photo_render_shown('listing_photo', '00000000-0000-4000-8000-0000000000f1', 'listing/a.jpg'), 'listing/a.jpg');
select app.photo_render_claim(10);
reset role;
select id as pr_id from app.photo_render where status = 'rendering' \gset
set role service_role;
select app.photo_render_result(:'pr_id', '{"ok": false, "reason": "error"}');
reset role;
select test.eq('flagged after the third try, with the reason', (select status || ' ' || reason from app.photo_render where source_id = '00000000-0000-4000-8000-0000000000f1'), 'flagged error');
set role service_role;
select test.eq('a flagged photo is not claimed', jsonb_array_length(app.photo_render_claim(10)), 0);
reset role;
select id as pr_id from app.photo_render where source_id = '00000000-0000-4000-8000-0000000000f1' \gset
set role service_role;
select app.photo_render_set(:'pr_id', 'again');
select app.photo_render_claim(10);
reset role;
select id as pr_id from app.photo_render where status = 'rendering' \gset
set role service_role;
select app.photo_render_result(:'pr_id', '{"ok": true, "key": "renders/a.png", "content_type": "image/png", "bytes": 5000, "provider": "fake"}');
select test.eq('passed: the render shows', app.photo_render_shown('listing_photo', '00000000-0000-4000-8000-0000000000f1', 'listing/a.jpg'), 'renders/a.png');
select app.photo_render_set(:'pr_id', 'off');
select test.eq('taken off: the real photo again', app.photo_render_shown('listing_photo', '00000000-0000-4000-8000-0000000000f1', 'listing/a.jpg'), 'listing/a.jpg');
reset role;
update app.photo_render_setting set daily = 0;
select app.photo_render_queue('listing_photo', '00000000-0000-4000-8000-0000000000f3', 'listing/c.jpg', 'image/jpeg');
set role service_role;
select test.eq('no spend left: nothing claimed', jsonb_array_length(app.photo_render_claim(10)), 0);
reset role;
set role anon;
select test.throws('a browser role cannot claim', $$select app.photo_render_claim(1)$$, 'permission denied');
reset role;
