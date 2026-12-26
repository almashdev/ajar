-- 0209 support REQ-105: a business that Ajar and Boook both list never gets both invitations close together.
-- Test: db/tests/99_zzzzzzzzzzzzzzzzzzzzz_invite_turn.sql.
-- From here to the next numbered part: @almash/kit sql/invite-who.sql.tmpl (kit 0.91.0). The text stays the same in both brands.
-- whose turn it is to write first to an address, for two brands with overlapping lists. Each domain has its own 120 days:
-- days 0 to 29 belong to the first brand (Ajar), 60 to 89 to the second (Boook), so 30 days or more lie between them. No list is shared.
create function app.invite_turn(p_email text, p_second boolean, p_day date) returns boolean language sql immutable set search_path = app, pg_temp as $$
  select coalesce((d.n / 60 = 1) = p_second and d.n % 60 < 30, false)
    from (select ((p_day - date '2026-01-01') % 120 + 120 + ('x' || substr(md5(split_part(lower(btrim(p_email)), '@', 2)), 1, 7))::bit(28)::integer % 120) % 120 as n) d $$;
revoke all on function app.invite_turn(text, boolean, date) from public, anon, authenticated;
grant execute on function app.invite_turn(text, boolean, date) to service_role;

-- ------------------------------------------------------------------ 1. Ajar is the first brand
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;
-- on the day it goes out, not the day it was found. Two shops with one address have one turn, so the rule beside it stays as it is.
select pg_temp.patch_fn('app.source_claim_release(jsonb)'::regprocedure, $o$x.status = 'held' and app.invite_block(x) is null$o$,
  $n$x.status = 'held' and app.invite_block(x) is null and app.invite_turn(x.to_email, false, (now() at time zone 'America/Toronto')::date)$n$);
select pg_temp.patch_fn('app.invite_counts()'::regprocedure, $o$'ready', count(*) filter (where status = 'held' and why is null),$o$,
  $n$'ready', count(*) filter (where status = 'held' and why is null), 'turn', count(*) filter (where status = 'held' and why is null and app.invite_turn(to_email, false, (now() at time zone 'America/Toronto')::date)),$n$);

update app.schema_marker set version = 209, applied_at = now();
