-- REQ-132: a text STOP also stops marketing email. Kit 0.95.0. The shared line's STOP list is in the staff hub, which posts
-- it here (POST /internal/v1/comms/stops). First the one function of Ajar: every number held for an address (members,
-- enquiries, forms left alone, consents, chats, and the businesses we write to before they have an account), then the kit's
-- sql/text-stop.sql.tmpl as it is, then what Ajar adds: the gateway call, and no invitation to a business on STOP.
create index text_stop_account_email on app.account (lower(btrim(email)));
create index text_stop_lead_email on app.lead (lower(btrim(email)));
create index text_stop_lead_capture_email on app.lead_capture (lower(btrim(email)));
create index text_stop_consent_email on app.contact_consent (lower(btrim(email)));
create index text_stop_chat_email on app.chat_conversation (lower(btrim(email)));
create index text_stop_source_email on app.source_business (lower(btrim(email)));
create index text_stop_source_mail_email on app.source_claim_mail (lower(btrim(to_email)));
create index text_stop_biz_claim_email on app.biz_claim (lower(btrim(email)));

create function app.text_stop_phones(p_email text) returns setof text
language sql stable security definer set search_path = app, pg_temp as $$
  with a(e) as (select lower(btrim(p_email)))
  select x.phone from (
    select u.phone from app.account u, a where lower(btrim(u.email)) = a.e
    union select l.phone from app.lead l, a where lower(btrim(l.email)) = a.e
    union select l.phone from app.lead_capture l, a where lower(btrim(l.email)) = a.e
    union select c.phone from app.contact_consent c, a where lower(btrim(c.email)) = a.e
    union select c.phone from app.chat_conversation c, a where lower(btrim(c.email)) = a.e
    union select b.phone from app.source_business b, a where lower(btrim(b.email)) = a.e
    union select b.phone from app.source_claim_mail m join app.source_business b on b.id = m.business_id, a where lower(btrim(m.to_email)) = a.e
    union select c.details ->> 'phone' from app.biz_claim c, a where lower(btrim(c.email)) = a.e
  ) x where nullif(btrim(x.phone), '') is not null $$;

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

-- A text STOP also stops marketing email (kit 0.95.0, REQ-132). The shared line and its STOP and START live in the hub; the hub
-- sends every business the whole list of numbers on STOP within a minute of a change and again every hour
-- (POST /internal/v1/comms/stops, textStopsRoute in @almash/kit/comms). After platform.sql.tmpl and
-- upgrade-email-routing.sql.tmpl (which writes app.email_may_send whole). Put patch-fn.sql.tmpl above this
-- text. No placeholders. A business with the holiday greetings takes them first: this text changes three of their functions.
-- THE BUSINESS WRITES ONE FUNCTION FIRST, in the same migration, above this text:
--   app.text_stop_phones(p_email text) returns setof text
--       every phone number it holds for that address (customers, leads), as stored; read by lower(btrim(p_email)), on an index.
create table app.text_stop (
  phone_key text primary key check (phone_key ~ '^[0-9]{7,10}$'),
  added_at  timestamptz not null default now()
);
create table app.text_stop_sync (
  singleton boolean primary key default true check (singleton),
  synced_at timestamptz not null
);
alter table app.text_stop enable row level security;
alter table app.text_stop_sync enable row level security;
revoke all on app.text_stop, app.text_stop_sync from public, anon, authenticated, service_role;
grant select on app.text_stop, app.text_stop_sync to service_role;

-- a number however it was typed: without its extension, its last ten digits (a shorter one whole, from seven)
create function app.text_stop_key(p_phone text) returns text language sql immutable set search_path = pg_catalog, pg_temp as $$
  select case when length(d) >= 7 then right(d, 10) end from (select regexp_replace(regexp_replace(coalesce(p_phone, ''), '(x|#|poste).*$', '', 'i'), '[^0-9]', '', 'g') as d) x $$;

create function app.email_texted_stop(p_email text) returns boolean
language sql stable security definer set search_path = app, pg_temp as $$
  select exists (select 1 from app.text_stop_phones(p_email) p(phone) cross join lateral regexp_split_to_table(p.phone, '[,;/]') n(one) join app.text_stop s on s.phone_key = app.text_stop_key(n.one)) $$;

-- did the hub tell us lately who is on STOP? The greetings wait until it did.
create function app.text_stops_known() returns boolean
language sql stable security definer set search_path = app, pg_temp as $$
  select exists (select 1 from app.text_stop_sync where synced_at > now() - interval '1 day') $$;

-- the whole list each time: a number that is no longer on it sent START. Marketing email already waiting for a new one is held.
create function app.text_stops_set(p_numbers jsonb) returns integer
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_keys text[]; v_new integer;
begin
  if jsonb_typeof(p_numbers) is distinct from 'array' then raise exception 'The list of numbers is missing.' using errcode = '22023'; end if;
  select coalesce(array_agg(distinct k), '{}') into v_keys from (select app.text_stop_key(x) as k from jsonb_array_elements_text(p_numbers) x) y where k is not null;
  if (select count(*) from jsonb_array_elements_text(p_numbers) x where app.text_stop_key(x) is null) > 0 then
    raise exception 'That is not a phone number.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('app.text_stops_set'));
  delete from app.text_stop where phone_key <> all (v_keys);
  insert into app.text_stop (phone_key) select unnest(v_keys) on conflict do nothing;
  get diagnostics v_new = row_count;
  insert into app.text_stop_sync (synced_at) values (now()) on conflict (singleton) do update set synced_at = excluded.synced_at;
  if v_new > 0 then
    update app.notification_outbox set status = 'suppressed', last_error = 'texted STOP'
     where status = 'queued' and category = 'marketing' and app.email_texted_stop(to_address);
  end if;
  return cardinality(v_keys);
end $$;
revoke all on function app.text_stop_phones(text), app.text_stop_key(text), app.email_texted_stop(text), app.text_stops_known(), app.text_stops_set(jsonb) from public, anon, authenticated;
grant execute on function app.text_stop_phones(text), app.text_stop_key(text), app.email_texted_stop(text), app.text_stops_known(), app.text_stops_set(jsonb) to service_role;

-- the one question every marketing email asks, and the guard of the outbox with it
select pg_temp.patch_fn('app.email_may_send(text,text)'::regprocedure, $o$(s.reason in ('bounce', 'complaint') or p_category = 'marketing'))$o$,
  $n$(s.reason in ('bounce', 'complaint') or p_category = 'marketing')) and not (p_category = 'marketing' and app.email_texted_stop(p_address))$n$);

-- the holiday greetings, where the business has them
do $$
begin
  if to_regprocedure('app.greeting_may(text)') is null then return; end if;
  perform pg_temp.patch_fn('app.greeting_may(text)'::regprocedure, $o$and not exists (select 1 from app.email_suppression s where s.address = lower(btrim(p_email)))$o$,
    $n$and not exists (select 1 from app.email_suppression s where s.address = lower(btrim(p_email))) and not app.email_texted_stop(p_email)$n$);
  perform pg_temp.patch_fn('app.greeting_open(timestamptz)'::regprocedure, $o$if not s.enabled then return 'off'; end if;$o$,
    $n$if not s.enabled then return 'off'; end if;
  if not app.text_stops_known() then return 'waiting for the STOP list'; end if;$n$);
  perform pg_temp.patch_fn('app.greeting_next(integer,timestamptz)'::regprocedure, $o$and h.enabled and s.enabled$o$, $n$and h.enabled and s.enabled and app.text_stops_known()$n$);
end $$;

-- the server reads and writes it through the gateway only
revoke all on app.text_stop, app.text_stop_sync from service_role;
create function app.api_text_stops_set(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('kept', app.text_stops_set(p -> 'numbers')) $$;
revoke all on function app.api_text_stops_set(jsonb) from public, anon, authenticated;
insert into app.api_allow (name) values ('text_stops_set');

-- a business on STOP is not invited either: the invitation stays held instead of being written and then stopped in the outbox
select pg_temp.patch_fn('app.invite_block(app.source_claim_mail)'::regprocedure, $o$then 'the address asked for no email'$o$,
  $n$then 'the address asked for no email'
    when app.email_texted_stop(m.to_email) then 'it texted STOP'$n$);

-- The birthday credit is an offer filed as an account email. It follows the rule of marketing email: none after an unsubscribe or a
-- text STOP. The credit itself stays in the account.
select pg_temp.patch_fn('app.notification_outbox_guard()'::regprocedure, $o$not app.email_may_send(new.to_address, new.category)$o$,
  $n$not app.email_may_send(new.to_address, case when new.template = 'account_birthday_credit' then 'marketing' else new.category end)$n$);
update app.schema_marker set version = 218, applied_at = now();
