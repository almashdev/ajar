-- 0281 A renter's request reaches the business (almash REQ-157; owner, Jan 2 2027: "Email now, hire a caller later"). Until now a
-- business that had not joined was never written to, so a real request stayed a To do that nobody could finish. It now gets one
-- email about that request, with no renter details, and claims its page to say yes or no. Who may be written to is the invitation
-- rule (app.invite_block), except that an address invited before still hears about a real request. Capped for each business and
-- for the whole site each day. The bulk invitations keep their own switch.
-- Test: db/tests/99_zzzzzzzzzzzzzzzzzzzzzzzzzzzz_request_mail.sql
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare
  d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then
    raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120);
  end if;
  execute replace(d, p_old, p_new);
end $$;

insert into app.setting (key, value, label, grp, is_public) values
  ('request_mail_on',    'true', 'Renter requests: email a business that has not joined when a renter asks for its item', 'sourcing', false),
  ('request_mail_daily', '50',   'Renter requests: most of those emails a day, for all businesses together', 'sourcing', false);

-- one link for one business: a second request keeps the first email's link working
-- locks-ok: a new column without a default
alter table app.source_claim_mail add column ask_token text;

-- one live claim link for one business, whoever sends it: a second request or a later invitation keeps the first one working
create function app.claim_link_token(p_business uuid) returns text language plpgsql security definer set search_path = app, pg_temp as $$
declare v text;
begin
  select m.ask_token into v from app.source_claim_mail m join app.source_business b on b.id = m.business_id
   where m.business_id = p_business and b.claim_token_hash = app.token_hash(m.ask_token) for update of m;
  v := coalesce(v, replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''));
  update app.source_claim_mail set ask_token = v where business_id = p_business;
  update app.source_business set claim_token_hash = app.token_hash(v), claim_token_expires_at = now() + interval '30 days' where id = p_business;
  return v;
end $$;
revoke all on function app.claim_link_token(uuid) from public, anon, authenticated, service_role;

-- the link was sent to one address: when the address on record changes, the old link stops
create function app.claim_link_drop() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
begin
  update app.source_business set claim_token_hash = null, claim_token_expires_at = null where id = new.business_id and claimed_at is null and claim_token_hash = app.token_hash(old.ask_token);
  new.ask_token := null;
  return new;
end $$;
revoke all on function app.claim_link_drop() from public, anon, authenticated, service_role;
create trigger claim_link_drop before update of to_email on app.source_claim_mail for each row
  when (lower(old.to_email) is distinct from lower(new.to_email)) execute function app.claim_link_drop();

select pg_temp.patch_fn('app.source_claim_release(jsonb)'::regprocedure, $o$v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');$o$, $n$v_token := app.claim_link_token(m.business_id);$n$);
select pg_temp.patch_fn('app.source_claim_release(jsonb)'::regprocedure, $o$update app.source_business set claim_token_hash = app.token_hash(v_token), claim_token_expires_at = now() + interval '30 days' where id = m.business_id;$o$, '');

create function app.ask_business_mail(p_ask uuid) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare a app.item_ask; i app.source_item; b app.source_business; m app.source_claim_mail; v_token text; v_address text;
begin
  select * into a from app.item_ask where id = p_ask; select * into i from app.source_item where id = a.item_id;
  select * into b from app.source_business where id = i.business_id;
  select * into m from app.source_claim_mail where business_id = b.id for update;
  v_address := btrim(coalesce(app.setting('invite_mail_address') #>> '{}', ''));
  if m.business_id is null or not coalesce(app.setting_bool('request_mail_on'), false) or length(v_address) < 15
     or coalesce(app.invite_block(m), 'the address was invited already') <> 'the address was invited already' then return '[]'::jsonb; end if;
  if not app.rate_limit('ask-business:' || b.id, 5, interval '1 day')
     or not app.rate_limit('ask-business-all', greatest(app.setting_int('request_mail_daily'), 1), interval '1 day') then return '[]'::jsonb; end if;
  v_token := app.claim_link_token(b.id);
  return jsonb_build_array(jsonb_build_object('code', 'business_request_new', 'to', jsonb_build_array(m.to_email),
    'data', jsonb_build_object('business', b.name, 'title', app.mask_contact(i.title), 'start_date', a.start_date, 'end_date', a.end_date, 'message', app.ask_brief(a.id),
      'token', v_token, 'remove', m.remove_key, 'found_url', m.found_url, 'address', v_address)));
end $$;
revoke all on function app.ask_business_mail(uuid) from public, anon, authenticated, service_role;

select pg_temp.patch_fn('app.item_ask_notify(uuid)'::regprocedure, $o$if b.claimed_at is null or b.opted_out_at is not null or app.is_placeholder_email(o.email) then return '[]'::jsonb; end if;$o$,
  $n$if b.claimed_at is null and b.opted_out_at is null then return app.ask_business_mail(a.id); end if;
  if b.claimed_at is null or b.opted_out_at is not null or app.is_placeholder_email(o.email) then return '[]'::jsonb; end if;$n$);
-- it leaves from the same address as the invitation, and an answer comes to our desk
select pg_temp.patch_fn('app.outbox_sender()'::regprocedure, $o$new.template = 'business_claim_invite'$o$, $n$new.template in ('business_claim_invite', 'business_request_new')$n$);

update app.schema_marker set version = 281, applied_at = now();
