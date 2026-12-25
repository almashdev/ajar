-- 0173 platform REQ-120: a pickup or return card belongs to the sign-in of its phone. When that sign-in is over (signed out on the
-- phone or everywhere, run out, suspended, deleted), the phone is given to nobody: the next minute tick takes a running card
-- away (one the app has told the server of), and no new one starts. Before, a phone that ran out kept its cards for up to 90 days, and a card that was on the
-- screen stayed there for up to 8 hours.
-- Test: db/tests/99_zzzzzzzzzzzz_glance_sign_in.sql.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;
-- was: who had the phone before nobody did, so the same person signing in again keeps the cards the phone was already given
alter table app.glance_phone add column session_hash text check (length(session_hash) <= 128), add column was text check (length(was) <= 220);
create index glance_phone_session on app.glance_phone (session_hash) where session_hash is not null;

-- nobody: an account that does not exist, so app.glance_facts answers with nothing to show and the tick ends the card
create function app.glance_to_nobody(p_tokens text[]) returns void language sql security definer set search_path = app, pg_temp as $$
  update app.glance_phone set was = who, who = 'member:00000000-0000-0000-0000-000000000000', session_hash = null, checked_at = null where token = any (p_tokens) $$;
create or replace function app.glance_on_sign_out() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
begin
  perform app.glance_to_nobody(array(select g.token from app.glance_phone g join gone x on g.who = 'member:' || x.account_id
    where g.session_hash = x.token_hash or not exists (select 1 from app.account_session s where s.account_id = x.account_id)));
  return null;
end $$;
select pg_temp.patch_fn('app.api_glance_open(jsonb)'::regprocedure, $o$  return v || jsonb_build_object('facts'$o$,
  $n$  update app.glance_phone set session_hash = p ->> 'session' where token = p ->> 'token' and who = v_who and session_hash is distinct from p ->> 'session';
  return v || jsonb_build_object('facts'$n$);
select pg_temp.patch_fn('app.api_glance_open(jsonb)'::regprocedure, $o$(p - 'account_id' - 'staff_id')$o$, $n$(p - 'account_id' - 'staff_id' - 'session')$n$);
select pg_temp.patch_fn('app.glance_phone_put(jsonb)'::regprocedure, $o$  if v_old is distinct from v_who then$o$,
  $n$  update app.glance_phone set who = v_who, was = null where token = v_token and was = v_who and who = 'member:00000000-0000-0000-0000-000000000000' returning who into v_who;
  if found then v_old := v_who; else v_who := p ->> 'who'; end if;
  if v_old is distinct from v_who then$n$);
create or replace function app.api_glance_due(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  perform app.glance_to_nobody(array(select g.token from app.glance_phone g where g.session_hash is not null
    and not exists (select 1 from app.account_session s where s.token_hash = g.session_hash and s.expires_at > now())));
  return app.glance_due((p ->> 'limit')::integer);
end $$;
revoke all on function app.glance_to_nobody(text[]) from public, anon, authenticated;
update app.schema_marker set version = 173, applied_at = now();
