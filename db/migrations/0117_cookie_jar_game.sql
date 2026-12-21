-- 0117: cookie jar game (almash REQ-111 = CarmaCars REQ-1250, kit 0.45). A thirteenth prize game: guess how many cookies
-- are in the jar. The prize is still drawn by the database; the jar is for show. The game_kinds setting gets the key with
-- weight 1 (an Admin can set 0 to turn it off). Backward compatible: the old image ignores a key it has no game for.
update app.setting set value = value || '{"jar": 1}'::jsonb, updated_at = now() where key = 'game_kinds' and not (value ? 'jar');

update app.schema_marker set version = 117, applied_at = now();
