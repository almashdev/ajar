-- 0225 Holiday greetings are on (almash REQ-132). The hub has sent the list of people who texted STOP, so nobody on it is greeted.
--   * Nothing goes out while our mailing address in Settings is empty, or before the list has arrived. An Admin stops all greetings with one switch.
--   * A greeting row holds a name and an email address. An account that is deleted leaves the greetings too.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.account_erase(uuid)'::regprocedure, $o$  update app.review set body = '', status = 'hidden' where renter_id = p_account;$o$,
  $n$  delete from app.greeting_send w using app.account a where a.id = p_account and w.email = lower(btrim(a.email));
  update app.review set body = '', status = 'hidden' where renter_id = p_account;$n$);

update app.greeting_settings set enabled = true where id;

update app.schema_marker set version = 225, applied_at = now();
