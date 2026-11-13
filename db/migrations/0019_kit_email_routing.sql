-- from @almash/kit src/sql/upgrade-email-routing.sql.tmpl (kit 0.1.2, see packages/kit/VENDORED_FROM): email is routed by
-- category. Transactional and staff mail goes through Amazon SES (Resend as its fallback); marketing through Resend only.
-- For a database made from platform.sql.tmpl BEFORE kit 0.1.2 (email routed by category). An applied migration is
-- never edited (spec section 4), so copy this as the business's NEXT migration; a database made from today's template
-- does not need it (running it there changes nothing, and it is safe to run twice).
--
-- What it does: the outbox takes the new categories (booking, payment, account, owner, order beside transactional,
-- staff and marketing), refuses a marketing row marked as sent by SES or without an unsubscribe link, suppresses
-- queued mail to an address that may not get it, and adds app.email_may_send and app.email_suppress.
-- Marketing rows still queued without an unsubscribe link are failed first (they could never be sent).
alter table app.notification_outbox add column if not exists template text;
update app.notification_outbox set status = 'failed', last_error = 'marketing mail needs an unsubscribe link' where category = 'marketing' and unsubscribe_url is null and status = 'queued';
do $$
declare c record;
begin
  -- the old category check, whatever it was named
  for c in select conname from pg_constraint where conrelid = 'app.notification_outbox'::regclass and contype = 'c'
            and pg_get_constraintdef(oid) like '%category%transactional%' and conname <> 'notification_outbox_category_check' loop
    execute format('alter table app.notification_outbox drop constraint %I', c.conname);
  end loop;
  alter table app.notification_outbox drop constraint if exists notification_outbox_category_check;
  alter table app.notification_outbox add constraint notification_outbox_category_check check (category in ('transactional', 'booking', 'payment', 'account', 'staff', 'owner', 'order', 'marketing'));
  if not exists (select 1 from pg_constraint where conrelid = 'app.notification_outbox'::regclass and conname = 'notification_outbox_provider_check') then
    alter table app.notification_outbox add constraint notification_outbox_provider_check check (provider is null or provider in ('ses', 'resend')) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'app.notification_outbox'::regclass and conname = 'notification_outbox_marketing_not_ses') then
    -- not valid: marketing sent through SES before this rule stays in the history; no new row may say so
    alter table app.notification_outbox add constraint notification_outbox_marketing_not_ses check (not (category = 'marketing' and provider = 'ses')) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'app.notification_outbox'::regclass and conname = 'notification_outbox_marketing_unsubscribe') then
    alter table app.notification_outbox add constraint notification_outbox_marketing_unsubscribe check (category <> 'marketing' or unsubscribe_url is not null) not valid;
  end if;
end $$;
create or replace function app.email_may_send(p_address text, p_category text) returns boolean
language sql stable security definer set search_path = app, pg_temp as $$
  select not exists (select 1 from app.email_suppression s where s.address = lower(btrim(p_address)) and (s.reason in ('bounce', 'complaint') or p_category = 'marketing')) $$;
create or replace function app.notification_outbox_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status = 'queued' and not app.email_may_send(new.to_address, new.category) then new.status := 'suppressed'; end if;
  return new;
end $$;
revoke all on function app.notification_outbox_guard() from public, anon, authenticated;
drop trigger if exists notification_outbox_guard on app.notification_outbox;
create trigger notification_outbox_guard before insert or update of status, to_address, category on app.notification_outbox for each row execute function app.notification_outbox_guard();
create or replace function app.email_suppress(p_address text, p_reason text default 'unsubscribe') returns integer
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_address text := lower(btrim(coalesce(p_address, ''))); v_n integer;
begin
  if v_address !~ '^[^@[:space:]]+@[^@[:space:]]+$' then raise exception 'That is not an email address.' using errcode = '22023'; end if;
  if p_reason not in ('bounce', 'complaint', 'unsubscribe') then raise exception 'Unknown reason.' using errcode = '22023'; end if;
  insert into app.email_suppression (address, reason) values (v_address, p_reason)
  on conflict (address) do update set reason = excluded.reason where app.email_suppression.reason = 'unsubscribe' and excluded.reason <> 'unsubscribe';
  with u as (
    update app.notification_outbox set status = 'suppressed'
     where status = 'queued' and lower(btrim(to_address)) = v_address and (category = 'marketing' or p_reason <> 'unsubscribe') returning 1
  ) select count(*)::integer into v_n from u;
  return v_n;
end $$;
revoke all on function app.email_may_send(text, text), app.email_suppress(text, text) from public, anon, authenticated;
grant execute on function app.email_may_send(text, text), app.email_suppress(text, text) to service_role;
-- mail already queued for an address that may not get it
update app.notification_outbox o set status = 'suppressed'
 where o.status = 'queued' and exists (select 1 from app.email_suppression s where s.address = lower(btrim(o.to_address)) and (s.reason in ('bounce', 'complaint') or o.category = 'marketing'));
-- unsubscribe goes through the kit's rule (queued marketing to the address is suppressed with it)
create or replace function app.unsubscribe(p_email text) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
declare v text := lower(btrim(p_email));
begin
  perform app.email_suppress(v, 'unsubscribe');
  insert into app.contact_consent (email, brand_id, channel, status, basis) values (v, 'ajar', 'email', 'withdrawn', 'express');
  update app.account set marketing_email = false where email = v;
end $$;
select app.posture(array[]::text[]);
update app.schema_marker set version = 19, applied_at = now();
