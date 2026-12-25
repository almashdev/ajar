-- 0146 REQ-114: the account a proven email address opens. The hub proved the address, so an account nobody ever confirmed
-- goes to its owner: the password, the sessions and the open links set on it before end in the same transaction.
create function app.api_almash_signin(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare a app.account;
begin
  select * into a from app.account where email = lower(btrim(p ->> 'email')) for update;
  if a.id is null then return jsonb_build_object('id', null, 'closed', false); end if;
  if a.suspended_at is not null then return jsonb_build_object('id', null, 'closed', true); end if;
  if a.email_verified_at is null then
    delete from app.account_session where account_id = a.id;
    delete from app.account_token where account_id = a.id and used_at is null;
    update app.account set password_hash = null, email_verified_at = now() where id = a.id;
  end if;
  return jsonb_build_object('id', a.id, 'closed', false);
end $$;
revoke all on function app.api_almash_signin(jsonb) from public, anon, authenticated;
grant execute on function app.api_almash_signin(jsonb) to service_role;
insert into app.api_allow (name) values ('almash_signin');

update app.schema_marker set version = 146, applied_at = now();
