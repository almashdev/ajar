-- 0291 People (almash REQ-150): phone numbers hidden by role, looking at a member's account without changing anything, one account
-- instead of several and another sign-in address, documents a lister sends us, the program terms a lister signs, and prices of suppliers
-- side by side (kit supplier-quotes). Nothing is switched on here: the program terms, their reminders and the reminders of documents are off.
-- The one thing that starts at once is the hiding of phone numbers for Finance and Marketing (setting phone_full_roles).
-- Test: db/tests/99_zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz_people_gaps.sql
-- locks-ok: new columns without a rewrite and one row of text, the whole file takes under a second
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

-- A new function that must be callable by the same roles as the one it replaces.
create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

insert into app.setting (key, value, label, grp, is_public) values
  ('phone_full_roles', '"support, trust_safety"', 'Roles that see the full phone number of a customer, separated by commas (support, trust_safety, finance, marketing). Admin always sees it. The others see the last two digits, call through the site, and can open one number at a time', 'phone', false),
  ('phone_show_daily', '40', 'Phone numbers one person may open in a day when their role sees them hidden', 'phone', false),
  ('view_as_minutes', '15', 'Looking at a member''s account: minutes until it ends by itself', 'security', false),
  ('lister_document_reminders', 'false', 'Lister documents: email the lister before an approved document runs out', 'documents', false),
  ('lister_document_days', '30', 'Lister documents: days before the last day that the lister is reminded (once then, and once when it ran out)', 'documents', false),
  ('lister_terms_on', 'false', 'Lister program terms: ask listers to sign them (have a lawyer read the text first)', 'documents', false),
  ('lister_terms_reminders', 'false', 'Lister program terms: email a lister who has not signed, three times at most', 'documents', false),
  ('lister_terms_remind_days', '7', 'Lister program terms: days between two reminders', 'documents', false),
  ('lister_exit_days', '30', 'Lister program terms: days of notice when Ajar ends the program for a lister', 'documents', false),
  ('lister_change_days', '30', 'Lister program terms: days of notice before changed terms apply', 'documents', false),
  ('quote_reply_days', '2', 'Supplier quotes: days a supplier has to answer before it is on the To do list', 'sourcing', false);

-- ======== 1. Phone numbers by role
-- A text with a phone number in it: +1 and ten digits in the usual spellings, or + and a number of another country. Part of an id, a key or a
-- longer number is not one. Up to three signs stand between its parts (416 - 555 - 0123, 416/555/0123, long dashes). The last two digits stay, so a person can tell two numbers apart. The number of a shop on its public page and our own line stay.
create function app.mask_phone_text(p text) returns text language plpgsql stable set search_path = app, pg_temp as $$
declare m text; v text := p; v_re constant text := '(?:(?<![0-9A-Za-z_/+.-])|(?<=[A-Za-z][.])|(?<=wa\.me/))(?:(?:\+?1[ .\-/()\u00a0\u2010-\u2015\u2212]{0,3})?\(?[2-9][0-9]{2}\)?[ .\-/()\u00a0\u2010-\u2015\u2212]{0,3}[2-9][0-9]{2}[ .\-/()\u00a0\u2010-\u2015\u2212]{0,3}[0-9]{4}|\+[1-9][0-9](?:[ .\-/()\u00a0\u2010-\u2015\u2212]{0,3}[0-9]){6,13})(?![0-9A-Za-z_]|-[0-9a-f]{4})'; k text; v_own text;
begin
  if p !~ v_re then return p; end if;
  v_own := right(regexp_replace(coalesce(app.setting('shared_line_e164') #>> '{}', ''), '\D', '', 'g'), 10);
  for m in select distinct x[1] from regexp_matches(p, '(' || v_re || ')', 'g') x loop
    k := right(regexp_replace(m, '\D', '', 'g'), 10);
    continue when k = v_own or exists (select 1 from app.source_business b where b.phone_key = k and b.listed);
    v := replace(v, m, '•••-•••-••' || right(k, 2));
  end loop;
  return v;
end $$;
create function app.mask_phones(p jsonb) returns jsonb language plpgsql stable set search_path = app, pg_temp as $$
begin
  if p is null or p::text !~ '[0-9]{3}\)?[ .\-/()\u00a0\u2010-\u2015\u2212]{0,3}[0-9]{3}[ .\-/()\u00a0\u2010-\u2015\u2212]{0,3}[0-9]{4}|\+[1-9][0-9]' then return p; end if;
  case jsonb_typeof(p)
    when 'string' then return to_jsonb(app.mask_phone_text(p #>> '{}'));
    when 'array' then return (select coalesce(jsonb_agg(app.mask_phones(x) order by n), '[]') from jsonb_array_elements(p) with ordinality y(x, n));
    when 'object' then return (select coalesce(jsonb_object_agg(k, case when k in ('id', 'key', 'slug', 'sku', 'number', 'ref', 'reference', 'rev', 'storage_key', 'transfer_id', 'tracking') then x else app.mask_phones(x) end), '{}') from jsonb_each(p) y(k, x));
    else return p;
  end case;
end $$;
create function app.phone_full(p_role text) returns boolean language sql stable set search_path = app, pg_temp as $$
  select p_role = 'admin' or coalesce(p_role = any (regexp_split_to_array(lower(btrim(app.setting('phone_full_roles') #>> '{}')), '\s*,\s*')), false) $$;
-- what this person may see of an answer that does not come through app.door
create function app.phones_seen(p_staff uuid, p jsonb) returns jsonb language sql stable set search_path = app, pg_temp as $$
  select case when app.phone_full((select case when s.owner then 'admin' else s.role end from app.staff s where s.id = p_staff)) then p else app.mask_phones(p) end $$;
-- every answer of the staff door, whatever the page, the app or the file it is for. call_target is read by our server to place the call and
-- never shown; drafts are a person's own words; quotes_board has the contacts of suppliers, not of customers.
select pg_temp.patch_fn('app.door(uuid, text, text, text, jsonb)'::regprocedure, $o$using coalesce(p, '{}'::jsonb) into v;
  return v;$o$, $n$using coalesce(p, '{}'::jsonb) into v;
  if not v_write and not app.phone_full(v_role) and v_name not in ('call_target', 'drafts', 'quotes_board') then v := app.mask_phones(v); end if;
  return v;$n$);
-- two ends of one statement: the first change alone does not parse
set check_function_bodies = off;
select pg_temp.patch_fn('app.chat_inbox(uuid, jsonb)'::regprocedure, $o$return jsonb_build_object('chats'$o$, $n$return app.phones_seen(p_by, jsonb_build_object('chats'$n$);
select pg_temp.patch_fn('app.chat_inbox(uuid, jsonb)'::regprocedure, $o$limit least(greatest(coalesce((p ->> 'limit')::int, 100), 1), 200)) q), '[]'::jsonb));$o$, $n$limit least(greatest(coalesce((p ->> 'limit')::int, 100), 1), 200)) q), '[]'::jsonb)));$n$);
select pg_temp.patch_fn('app.chat_thread(uuid, jsonb)'::regprocedure, $o$return jsonb_build_object('id', c.id$o$, $n$return app.phones_seen(p_by, jsonb_build_object('id', c.id$n$);
select pg_temp.patch_fn('app.chat_thread(uuid, jsonb)'::regprocedure, $o$coalesce((p ->> 'after')::bigint, 0), true));$o$, $n$coalesce((p ->> 'after')::bigint, 0), true)));$n$);
select pg_temp.patch_fn('app.agent_overview(uuid)'::regprocedure, $o$return jsonb_build_object('admin', v_admin$o$, $n$return app.phones_seen(p_staff, jsonb_build_object('admin', v_admin$n$);
select pg_temp.patch_fn('app.agent_overview(uuid)'::regprocedure, $o$order by i.created_at desc limit 80) q));$o$, $n$order by i.created_at desc limit 80) q)));$n$);
set check_function_bodies = on;
-- Who sees a number hidden does not find its digits by trying parts of it: only the whole number finds its owner.
create function app.phone_find(p_digits text) returns boolean language sql stable set search_path = app, pg_temp as $$
  select length(p_digits) = 10 or length(p_digits) >= 4 and coalesce(app.phone_full(app._inbox_role(app.me())), true) $$;
select pg_temp.patch_fn('app._inbox_find(text)'::regprocedure, $o$length(q.n) >= 4 and regexp_replace(a.phone$o$, $n$app.phone_find(q.n) and regexp_replace(a.phone$n$);
select pg_temp.patch_fn('app._inbox_find(text)'::regprocedure, $o$length(q.n) >= 4 and regexp_replace(l.phone$o$, $n$app.phone_find(q.n) and regexp_replace(l.phone$n$);
select pg_temp.patch_fn('app.d_desk_search(jsonb)'::regprocedure, $o$and length(regexp_replace(v_q, '\D', '', 'g')) >= 4 then$o$, $n$and app.phone_find(right(regexp_replace(v_q, '\D', '', 'g'), 10)) then$n$);
select pg_temp.patch_fn('app._inbox_list(uuid, text, text, integer, app.inbox_at[], integer)'::regprocedure, $o$lower(concat_ws(' ', h.name, h.email, h.phone, h.words))$o$,
  $n$lower(case when (select app.phone_full(app._inbox_role(p_staff)) or length(regexp_replace(p_q, '\D', '', 'g')) between 10 and 11) then concat_ws(' ', h.name, h.email, h.phone, h.words) else concat_ws(' ', h.name, h.email, app.mask_phone_text(h.words)) end)$n$);
-- A call and an opened number follow the page they are on: who may not open the record gets neither.
create function app.phone_may(p_kind text) returns void language plpgsql stable security definer set search_path = app, pg_temp as $$
declare v_name text := case p_kind when 'lead' then 'lead' when 'account' then 'account' when 'request' then 'request' when 'ask' then 'sourcing' end; v_role text := current_setting('app.staff_role', true);
begin
  if v_name is null then raise exception 'There is no phone number to call.' using errcode = 'P0001'; end if;
  if v_role is distinct from 'admin' and exists (select 1 from app.door_role r where r.name = v_name and not coalesce(v_role = any (r.roles), false)) then raise exception 'Your role cannot do this.' using errcode = '42501'; end if;
  perform app.door_area_check(app.me(), v_name, false, coalesce((select owner from app.staff where id = app.me()), false));
end $$;
select pg_temp.patch_fn('app.d_call_target(jsonb)'::regprocedure, $o$  if p ->> 'kind' = 'lead' then$o$, $n$  perform app.phone_may(p ->> 'kind');
  if p ->> 'kind' = 'ask' then   -- the renter of a request that was passed on (Rental businesses)
    select jsonb_build_object('phone', y.renter_phone, 'name', a.name, 'about', jsonb_build_object('kind', 'account', 'id', a.id)) into v
      from app.item_ask y join app.account a on a.id = y.renter_id where y.chain_id = app.uuid_of(p, 'id') and y.renter_phone is not null order by y.created_at desc limit 1;
  elsif p ->> 'kind' = 'lead' then$n$);
create function app.d_phone_show(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v jsonb := app.d_call_target(p); v_max integer := coalesce(app.setting_int('phone_show_daily'), 40);
begin
  perform pg_advisory_xact_lock(hashtextextended('phone_show:' || app.me(), 0));
  if not app.phone_full(current_setting('app.staff_role', true)) and (select count(*) from app.audit_log g where g.actor = app.me()::text and g.action = 'phone.show' and g.at > now() - interval '24 hours') >= v_max then
    raise exception 'You opened % phone numbers today. Use Call, or ask an Admin.', v_max using errcode = 'P0001';
  end if;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'phone.show', p ->> 'id', jsonb_build_object('kind', p ->> 'kind', 'side', p ->> 'side'));
  return jsonb_build_object('phone', v ->> 'phone');
end $$;
insert into app.door_allow (call, name) values ('staff_do', 'phone_show');
insert into app.door_area (name, area) values ('phone_show', 'users');
select pg_temp.patch_fn('app.audit_skips(text)'::regprocedure, $o$'mail_customer')$o$, $n$'mail_customer', 'phone_show', 'lister_document_file')$n$);

-- ======== 2. View as: an Admin looks at a member's account and can change nothing
alter table app.act_as add column mode text not null default 'act' check (mode in ('act', 'view')), add column seen text[] not null default '{}';
select pg_temp.patch_fn('app.d_act_as_start(jsonb)'::regprocedure, $o$v_reason text := btrim(left(coalesce(p ->> 'reason', ''), 300));$o$, $n$v_reason text := btrim(left(coalesce(p ->> 'reason', ''), 300)); v_mode text := case when p ->> 'mode' = 'view' then 'view' else 'act' end;
  v_min integer := case when p ->> 'mode' = 'view' then least(greatest(coalesce(app.setting_int('view_as_minutes'), 15), 1), 60) else coalesce(app.setting_int('act_as_minutes'), 30) end;$n$);
select pg_temp.patch_fn('app.d_act_as_start(jsonb)'::regprocedure, $o$token_hash, reason, expires_at) values (app.me(), a.id, p ->> 'token_hash', v_reason, now() + make_interval(mins => coalesce(app.setting_int('act_as_minutes'), 30)))$o$,
  $n$token_hash, reason, expires_at, mode) values (app.me(), a.id, p ->> 'token_hash', v_reason, now() + make_interval(mins => v_min), v_mode)$n$);
select pg_temp.patch_fn('app.d_act_as_start(jsonb)'::regprocedure, $o$'act_as.start', a.id::text, jsonb_build_object('reason', v_reason, 'session', v_id)$o$, $n$case v_mode when 'view' then 'view_as.start' else 'act_as.start' end, a.id::text, jsonb_build_object('reason', v_reason, 'session', v_id, 'minutes', v_min)$n$);
select pg_temp.patch_fn('app.d_act_as_start(jsonb)'::regprocedure, $o$'minutes', coalesce(app.setting_int('act_as_minutes'), 30)$o$, $n$'minutes', v_min, 'mode', v_mode$n$);
-- a window that only looks never passes as one that acts
select pg_temp.patch_fn('app.act_as_guard(text, jsonb)'::regprocedure, $o$and ended_at is null and expires_at > now()$o$, $n$and ended_at is null and expires_at > now() and mode = 'act'$n$);
select pg_temp.patch_fn('app.api_act_as_get(jsonb)'::regprocedure, $o$'expires_at', x.expires_at,$o$, $n$'expires_at', x.expires_at, 'mode', x.mode,$n$);
select pg_temp.patch_fn('app.d_act_as_log(jsonb)'::regprocedure, $o$'calls', (select$o$, $n$'mode', x.mode, 'pages', cardinality(x.seen), 'calls', (select$n$);
create function app.view_as_guard(p_name text, p jsonb) returns void language plpgsql security definer set search_path = app, pg_temp as $$
declare x app.act_as;
begin
  select * into x from app.act_as where staff_id = app.uuid_of(p, '_view_as') and account_id = app.uuid_of(p, '_view_account') and mode = 'view' and ended_at is null and expires_at > now()
    and exists (select 1 from app.staff s where s.id = staff_id and s.active and (s.role = 'admin' or s.owner)) order by started_at desc limit 1;
  if x.id is null then raise exception 'Looking at this account has ended. Open it again from the staff portal.' using errcode = '42501'; end if;
  if not p_name = any (x.seen) then   -- each kind of read is in the log once for a visit
    update app.act_as set seen = seen || p_name where id = x.id and not p_name = any (seen);
    insert into app.audit_log (actor, action, subject, detail) values (x.staff_id::text, 'view_as.' || p_name, x.account_id::text, jsonb_build_object('session', x.id));
  end if;
end $$;
-- While somebody looks, the call runs in a transaction that cannot write: Postgres itself refuses every insert, update and delete, in any
-- function it reaches, also in one that is written later.
select pg_temp.patch_fn('app.api(text, jsonb)'::regprocedure, $o$  execute format('select app.%I($1)', 'api_' || p_name)$o$, $n$  if p ? '_view_as' then
    perform app.view_as_guard(p_name, p);
    perform set_config('transaction_read_only', 'on', true);
    begin
      execute format('select app.%I($1)', 'api_' || p_name) using p - '_view_as' - '_view_account' into v;
    exception when read_only_sql_transaction then raise exception 'You are only looking at this account. Nothing was changed.' using errcode = '42501';
    end;
    return v;
  end if;
  execute format('select app.%I($1)', 'api_' || p_name)$n$);

-- this page gives a member their code to share when it first opens, and locks the row for that: not while somebody only looks
select pg_temp.patch_fn('app.api_my_discounts(jsonb)'::regprocedure, $o$  select * into a from app.account where id = app.uuid_of(p, 'account_id') for update;$o$,
  $n$  if current_setting('transaction_read_only') = 'off' then perform 1 from app.account where id = app.uuid_of(p, 'account_id') for update; end if;
  select * into a from app.account where id = app.uuid_of(p, 'account_id');$n$);
select pg_temp.patch_fn('app.api_my_discounts(jsonb)'::regprocedure, $o$app.setting_bool('referral_on') and a.referral_code is null then$o$, $n$app.setting_bool('referral_on') and a.referral_code is null and current_setting('transaction_read_only') = 'off' then$n$);
select pg_temp.patch_fn('app.api_my_discounts(jsonb)'::regprocedure, $o$case when app.setting_bool('referral_on') then jsonb_build_object('code'$o$, $n$case when app.setting_bool('referral_on') and a.referral_code is not null then jsonb_build_object('code'$n$);

-- ======== 3. One account, several sign-in addresses, and a changed sign-in address
-- An address here was proven by a link that was opened in its inbox. Signing in with it opens this account.
create table app.account_alias (
  email         text primary key check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]{2,}$'),
  account_id    uuid not null references app.account (id) on delete cascade,
  password_hash text,   -- the password of the account it came from, until a new password is chosen
  added_at      timestamptz not null default now()
);
create index account_alias_account on app.account_alias (account_id);
create table app.email_link (
  id         uuid primary key default gen_random_uuid(),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  account_id uuid not null references app.account (id) on delete cascade,
  email      text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at    timestamptz
);
create index email_link_account on app.email_link (account_id);
-- what a join did: who asked, what moved, what stayed on the closed account, and how that account looked before
create table app.account_merge (
  id          uuid primary key default gen_random_uuid(),
  keep_id     uuid not null references app.account (id) on delete cascade,
  other_id    uuid not null references app.account (id) on delete cascade,
  by_staff    uuid references app.staff (id) on delete set null,
  reason      text check (length(reason) <= 300),
  moved       jsonb not null default '{}',
  stayed      jsonb not null default '{}',
  before      jsonb not null default '{}',
  at          timestamptz not null default now(),
  check (keep_id <> other_id)
);
create index account_merge_keep on app.account_merge (keep_id, at desc);
create unique index account_merge_other on app.account_merge (other_id);
create index account_merge_staff on app.account_merge (by_staff);
alter table app.account_alias enable row level security;
alter table app.email_link enable row level security;
alter table app.account_merge enable row level security;
revoke all on app.account_alias, app.email_link, app.account_merge from public, anon, authenticated;
grant select, insert, update, delete on app.account_alias, app.email_link, app.account_merge to service_role;
alter table app.account add column merged_into uuid references app.account (id) on delete set null;
create index account_merged_into on app.account (merged_into) where merged_into is not null;

-- one address belongs to one account, as its main address or as a second one
create function app.account_email_one() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('account-email:' || new.email, 0));
  if tg_table_name = 'account' and exists (select 1 from app.account_alias x where x.email = new.email)
    or tg_table_name = 'account_alias' and exists (select 1 from app.account x where x.email = new.email) then
    raise exception 'An account with this email address already exists. Sign in instead.' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger account_email_one before insert or update of email on app.account for each row execute function app.account_email_one();
create trigger account_alias_one before insert or update of email on app.account_alias for each row execute function app.account_email_one();
-- the main address of the account that a given address signs in to; an address nobody has comes back as it is
create function app.account_main_email(p_email text) returns text language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce((select a.email from app.account_alias x join app.account a on a.id = x.account_id where x.email = lower(btrim(p_email))), lower(btrim(p_email))) $$;

-- every place that finds a member by the address they typed
select pg_temp.patch_fn('app.api_account_lookup(jsonb)'::regprocedure, $o$select jsonb_build_object('id', id, 'password_hash', password_hash, 'suspended'$o$,
  $n$select jsonb_build_object('id', id, 'password_hash', coalesce((select x.password_hash from app.account_alias x where x.email = lower(btrim(p ->> 'email'))), password_hash), 'suspended'$n$);
select pg_temp.patch_fn('app.api_account_lookup(jsonb)'::regprocedure, $o$from app.account where email = lower(btrim(p ->> 'email'))$o$, $n$from app.account where email = app.account_main_email(p ->> 'email')$n$);
select pg_temp.patch_fn('app.api_almash_signin(jsonb)'::regprocedure, $o$where email = lower(btrim(p ->> 'email')) for update$o$, $n$where email = app.account_main_email(p ->> 'email') for update$n$);
select pg_temp.patch_fn('app.biz_claim_attach(uuid)'::regprocedure, $o$where email = c.email and id <> b.account_id$o$, $n$where email = app.account_main_email(c.email) and id <> b.account_id$n$);
select pg_temp.patch_fn('app.biz_claim_attach(uuid)'::regprocedure, $o$app.source_give(b.id, c.email)$o$, $n$app.source_give(b.id, app.account_main_email(c.email))$n$);
select pg_temp.patch_fn('app.api_int_customer(jsonb)'::regprocedure, $o$where email = lower(p ->> 'email')$o$, $n$where email = app.account_main_email(p ->> 'email')$n$);
select pg_temp.patch_fn('app._mail_people(text)'::regprocedure, $o$where a.email = p_address$o$, $n$where a.email = app.account_main_email(p_address)$n$);
select pg_temp.patch_fn('app.d_book_now(jsonb)'::regprocedure, $o$where email = lower(btrim(coalesce(p ->> 'renter_email', '')))$o$, $n$where email = app.account_main_email(coalesce(p ->> 'renter_email', ''))$n$);
do $$ declare f regprocedure; begin
  for f in select oid::regprocedure from pg_proc where pronamespace = 'app'::regnamespace and proname = 'ask_renter' loop
    perform pg_temp.patch_fn(f, 'from app.account where email = v_email and deleted_at is null', 'from app.account where email = app.account_main_email(v_email) and deleted_at is null');
  end loop;
  for f in select oid::regprocedure from pg_proc where pronamespace = 'app'::regnamespace and proname = 'unsubscribe' loop
    perform pg_temp.patch_fn(f, 'update app.account set marketing_email = false where email = v', 'update app.account set marketing_email = false where email = app.account_main_email(v)');
  end loop;
end $$;
-- a new password is the password of every address
select pg_temp.patch_fn('app.api_password_set(jsonb)'::regprocedure, $o$       k as (delete from app.account_device$o$, $n$       s as (update app.account_alias set password_hash = null where account_id in (select id from u) and password_hash is not null),
       k as (delete from app.account_device$n$);
-- the balance of sponsored listings follows its owner; a line of it still never changes
select pg_temp.patch_fn('app.ad_ledger_no_change()'::regprocedure, $o$begin raise exception$o$, $n$begin
  if tg_op = 'UPDATE' and current_setting('app.account_join', true) = new.account_id::text and to_jsonb(new) - 'account_id' = to_jsonb(old) - 'account_id' then return new; end if;
  raise exception$n$);

-- Why two accounts cannot be joined now; no row: they can. `team`: our team may still do it (the page says what happens then).
create function app.account_join_stops(p_keep uuid, p_other uuid) returns table (code text, say text, team boolean) language sql stable security definer set search_path = app, pg_temp as $$
  with k as (select * from app.account where id = p_keep), o as (select * from app.account where id = p_other)
  select x.code, x.say, x.team from k, o, lateral (values
    ('same', 'Choose two different accounts.', false, k.id = o.id),
    ('closed', 'One of the accounts is closed. Write to us and we look at it.', false, k.suspended_at is not null or o.suspended_at is not null or k.deleted_at is not null or o.deleted_at is not null or k.fraud_at is not null or o.fraud_at is not null),
    ('confirm', 'Confirm the email address of this account first.', false, k.email_verified_at is null),
    ('ours', 'The other account belongs to a shop page that is not claimed yet.', false, split_part(k.email, '@', 2) = 'sourced.ajar.rent' or split_part(o.email, '@', 2) = 'sourced.ajar.rent' or o.email like '%.invalid' or k.email like '%.invalid'),
    ('deletion', 'One of the accounts is waiting to be deleted. Withdraw that first.', false, exists (select 1 from app.account_deletion_request r where r.account_id in (k.id, o.id) and r.status = 'requested') or exists (select 1 from app.privacy_request r where r.account_id in (k.id, o.id) and r.status = 'open')),
    ('between', 'The two accounts rented from, bought from, invited or blocked each other, so they stay apart.', false, exists (select 1 from app.rent_request q where (q.renter_id, q.lister_id) in ((k.id, o.id), (o.id, k.id)))
      or exists (select 1 from app.sale_order q where (q.buyer_id, q.lister_id) in ((k.id, o.id), (o.id, k.id))) or exists (select 1 from app.member_block q where (q.blocker_id, q.blocked_id) in ((k.id, o.id), (o.id, k.id)))
      or exists (select 1 from app.referral q where (q.member_id, q.friend_id) in ((k.id, o.id), (o.id, k.id))) or exists (select 1 from app.item_ask q where (q.renter_id, q.lister_id) in ((k.id, o.id), (o.id, k.id)))),
    ('paying', 'A payment of the other account is still open. Finish it or let it run out first.', false, exists (select 1 from app.payment_request r where r.party_id = o.id and r.status = 'open')),
    ('payout', 'A payout of the other account is on its way to the bank. Try again when it has arrived.', false, exists (select 1 from app.payout r where r.party_id = o.id and r.status = 'sending')),
    ('plans', 'Both accounts have the same kind of plan. End one of them first.', false, exists (select 1 from app.subscription a join app.subscription b on split_part(a.product, '_', 1) = split_part(b.product, '_', 1) where a.account_id = k.id and b.account_id = o.id and a.status <> 'ended' and b.status <> 'ended')),
    ('company', 'Both accounts are in the team of a business. Leave one of them first.', false, exists (select 1 from app.company_member where account_id = k.id) and exists (select 1 from app.company_member where account_id = o.id)),
    ('id', 'Both accounts have an ID check that is not decided yet. Wait for one of them.', false, exists (select 1 from app.id_check where account_id = k.id and status in ('draft', 'pending')) and exists (select 1 from app.id_check where account_id = o.id and status in ('draft', 'pending'))),
    ('card', 'Both accounts have a saved card, and the other one is used by a rental or a plan that is not over. Wait until that is done.', false, exists (select 1 from app.payment_customer where party_id = k.id) and exists (select 1 from app.payment_customer where party_id = o.id)
      and (exists (select 1 from app.subscription where account_id = o.id and status <> 'ended') or exists (select 1 from app.rent_request q where q.renter_id = o.id and q.status in ('accepted', 'confirmed', 'active', 'returned', 'disputed')))),
    ('shop', 'Both accounts have a shop with its own page on. Turn one of them off first.', false, exists (select 1 from app.shop where account_id = k.id and (store_on or custom_domain is not null)) and exists (select 1 from app.shop where account_id = o.id and (store_on or custom_domain is not null))),
    ('fees', 'The two accounts have different fees. Write to us and our team joins them.', true, (k.commission_bps, k.renter_fee_bps) is distinct from (o.commission_bps, o.renter_fee_bps))
  ) x(code, say, team, hit) where x.hit $$;
create function app.account_join_counts(p_account uuid) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('listings', (select count(*) from app.listing where account_id = p_account), 'rentals', (select count(*) from app.rent_request where p_account in (renter_id, lister_id)),
    'orders', (select count(*) from app.sale_order where p_account in (buyer_id, lister_id)), 'saved', (select count(*) from app.saved_listing where account_id = p_account),
    'wallet_cents', app.wallet_balance(p_account), 'ad_cents', app.ad_balance(p_account), 'currency', app.base_currency()) $$;
-- the columns that hold an account without a foreign key. The database test fails when a new one is in neither list.
create function app.account_soft_refs() returns table (tab text, col text) language sql immutable set search_path = pg_catalog, pg_temp as $$
  values ('payment_customer', 'party_id'), ('connect_account', 'party_id'), ('payout', 'party_id'), ('payout_bank', 'party_id'), ('payment_request', 'party_id'), ('payment', 'party_id'), ('payment_back', 'party_id'), ('sign_request', 'party_id'),
    ('document', 'party_id'), ('sign_doc_signer', 'party_id'), ('lead_capture', 'account_id'), ('biz_claim', 'account_id'), ('data_check_answer', 'subject_id'), ('data_check_reminder', 'subject_id'), ('step_pipeline', 'subject_id'), ('step_pipeline', 'owner_id'),
    ('step_override', 'subject_id'), ('guide_me_pref', 'person_id'), ('guide_me_run', 'person_id'), ('phone_thread', 'person_id') $$;

-- Joins two accounts of one person. Nothing is deleted except sign-ins: every row of the other account moves, and a row that the kept account has
-- already (the same saved listing, its own card) stays on the closed account and is counted. Called only after both addresses were proven, or by an Admin with a reason.
create function app.account_join(p_keep uuid, p_other uuid, p_staff uuid, p_reason text) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare k app.account; o app.account; r record; c record; v_say text; v_n integer; v_all integer; v_moved jsonb := '{}'; v_stayed jsonb := '{}'; v_merge uuid := gen_random_uuid(); v_lines jsonb; t tid; v_first text; v_months date[]; v_month date;
begin
  perform pg_advisory_xact_lock(hashtextextended('account-join', 0));
  perform 1 from app.account where id in (p_keep, p_other) order by id for update;
  select * into k from app.account where id = p_keep; select * into o from app.account where id = p_other;
  if k.id is null or o.id is null then raise exception 'That member was not found.' using errcode = 'P0001'; end if;
  select s.say into v_say from app.account_join_stops(p_keep, p_other) s where p_staff is null or not s.team limit 1;
  if v_say is not null then raise exception '%', v_say using errcode = 'P0001'; end if;
  -- an address nobody confirmed: whoever made that account loses it first, as with any other link (account_hand_over)
  if app.account_hand_over(o.id) then select * into o from app.account where id = o.id; end if;
  perform set_config('app.account_join', k.id::text, true);

  -- sign-ins end: the person signs in again, to one account
  delete from app.account_session where account_id = o.id; delete from app.account_device where account_id = o.id; delete from app.account_token where account_id = o.id;
  delete from app.push_device where account_id = o.id; delete from app.glance_phone where who = 'member:' || o.id;
  delete from app.email_link where account_id = o.id;
  update app.act_as set ended_at = now() where account_id = o.id and ended_at is null;
  -- their emails, chats and forms, and what staff did with them, before the records they belong to move
  perform app.inbox_moved(o.id::text, k.id::text);
  update app.inbox_state set conv = k.id::text where conv = o.id::text and not exists (select 1 from app.inbox_state y where y.conv = k.id::text);
  -- a lead finder: what they brought goes to the kept account, which finds leads for its own fee when it did already
  if exists (select 1 from app.lead_finder where account_id = o.id) then
    insert into app.lead_finder (account_id, fee_cents, active, added_by, created_at) select k.id, f.fee_cents, f.active, f.added_by, f.created_at from app.lead_finder f where f.account_id = o.id on conflict (account_id) do nothing;
    update app.finder_lead set account_id = k.id where account_id = o.id;
    update app.lead_finder set active = false where account_id = o.id;
  end if;
  -- an unsent statement is made again below, for both accounts as one; what was sent stays as it was sent, and the lister reads both
  select array_agg(distinct x.month order by x.month) into v_months from app.statement x where x.account_id in (k.id, o.id) and x.status = 'draft';
  delete from app.statement where account_id in (k.id, o.id) and status = 'draft';
  -- the bank account of the kept account goes on being the one that is paid
  if exists (select 1 from app.payout_bank where party_id = k.id and is_current) then update app.payout_bank set is_current = false where party_id = o.id and is_current; end if;
  -- the books: a balance moves with two lines of one entry, what was posted stays as it was
  select jsonb_agg(x) into v_lines from (select l.account_code, sum(l.debit_cents - l.credit_cents) as bal from app.journal_line l where l.party_id = o.id and l.account_code ~ '^[12]' group by l.account_code having sum(l.debit_cents - l.credit_cents) <> 0) b
    cross join lateral (values (jsonb_build_object('a', b.account_code, 'party', o.id, 'cents', -b.bal)), (jsonb_build_object('a', b.account_code, 'party', k.id, 'cents', b.bal))) y(x);
  if v_lines is not null then perform app.ledger_post('account_join:' || v_merge, 'account_join', app.toronto_today(), null, 'Two accounts of one member joined', v_lines, p_staff); end if;

  for c in select conrelid::regclass::text as tab, a.attname::text as col from pg_constraint f join pg_attribute a on a.attrelid = f.conrelid and a.attnum = f.conkey[1]
            where f.confrelid = 'app.account'::regclass and f.contype = 'f' and f.conrelid::regclass::text not in ('app.account', 'app.account_session', 'app.account_device', 'app.account_token', 'app.push_device', 'app.act_as', 'app.email_link', 'app.account_merge', 'app.statement', 'app.lead_finder')
           union all select 'app.' || s.tab, s.col from app.account_soft_refs() s order by 1, 2 loop
    execute format('select count(*) from %s where %I = $1', c.tab, c.col) into v_all using o.id;
    continue when v_all = 0;
    v_n := 0;
    begin
      execute format('update %s set %I = $1 where %I = $2', c.tab, c.col, c.col) using k.id, o.id;
      v_n := v_all;
    exception when unique_violation then
      for t in execute format('select ctid from %s where %I = $1', c.tab, c.col) using o.id loop
        begin
          execute format('update %s set %I = $1 where ctid = $2', c.tab, c.col) using k.id, t;
          v_n := v_n + 1;
        exception when unique_violation then null;
        end;
      end loop;
    end;
    v_first := replace(c.tab, 'app.', '') || '.' || c.col;
    if v_n > 0 then v_moved := v_moved || jsonb_build_object(v_first, v_n); end if;
    if v_n < v_all then v_stayed := v_stayed || jsonb_build_object(v_first, v_all - v_n); end if;
  end loop;
  -- places that keep the account as text
  update app.terms_ack x set who = 'a:' || k.id where x.who = 'a:' || o.id and not exists (select 1 from app.terms_ack y where y.notice_id = x.notice_id and y.who = 'a:' || k.id);
  update app.push_pref set who = 'a:' || k.id where who = 'a:' || o.id and not exists (select 1 from app.push_pref y where y.who = 'a:' || k.id);
  update app.todo x set subject = 'lister:' || k.id where x.subject = 'lister:' || o.id and not exists (select 1 from app.todo y where y.subject = 'lister:' || k.id and y.done_at is null);
  update app.todo set url = replace(url, o.id::text, k.id::text) where done_at is null and url like '%' || o.id || '%';
  update app.fee_change x set ref = k.id::text where x.scope = 'lister' and x.ref = o.id::text and x.applied_at is null and x.cancelled_at is null and not exists (select 1 from app.fee_change y where y.scope = 'lister' and y.ref = k.id::text and y.applied_at is null and y.cancelled_at is null);
  update app.promo_code set email = k.email where lower(email) = o.email and redeemed_at is null;

  -- the closed account gives its address, and what the kept account had not filled in
  insert into app.account_merge (id, keep_id, other_id, by_staff, reason, moved, stayed, before) values (v_merge, k.id, o.id, p_staff, left(p_reason, 300), v_moved, v_stayed,
    jsonb_build_object('email', o.email, 'name', o.name, 'phone', o.phone, 'bio', o.bio, 'lister_status', o.lister_status, 'lister_type', o.lister_type, 'lister_answers', o.lister_answers, 'rental_terms', o.rental_terms, 'commission_bps', o.commission_bps, 'renter_fee_bps', o.renter_fee_bps,
      'refund_to', o.refund_to, 'currency', o.currency, 'referral_code', o.referral_code, 'created_at', o.created_at));
  update app.account set email = 'joined-' || replace(o.id::text, '-', '') || '@deleted.invalid', password_hash = null, phone = null, phone_verified_at = null, referral_code = null, marketing_email = false, merged_into = k.id, deleted_at = now(), suspended_at = now(), suspended_reason = 'Joined with another account of the same person'
   where id = o.id;
  insert into app.account_alias (email, account_id, password_hash) values (o.email, k.id, o.password_hash);
  update app.account set merged_into = k.id where merged_into = o.id;
  update app.account set phone = coalesce(phone, o.phone), phone_verified_at = case when phone is null then o.phone_verified_at else phone_verified_at end, bio = coalesce(nullif(bio, ''), o.bio), place_id = coalesce(place_id, o.place_id), currency = coalesce(currency, o.currency),
      rental_terms = case when rental_terms = '' then o.rental_terms else rental_terms end, referral_code = coalesce(referral_code, o.referral_code), marketing_email = marketing_email and o.marketing_email,
      birth_month = coalesce(birth_month, o.birth_month), birth_day = case when birth_month is null then o.birth_day else birth_day end, birthday_set_at = coalesce(birthday_set_at, o.birthday_set_at), birthday_credit_year = greatest(birthday_credit_year, o.birthday_credit_year),
      person_only_at = coalesce(person_only_at, o.person_only_at), person_only_why = coalesce(person_only_why, o.person_only_why),
      lister_answers = case when lister_status = 'approved' or o.lister_status = 'none' then lister_answers else o.lister_answers || lister_answers end,
      lister_type = case when lister_status = 'approved' or o.lister_status <> 'approved' then coalesce(lister_type, o.lister_type) else o.lister_type end,
      lister_decided_at = case when lister_status <> 'approved' and o.lister_status = 'approved' then o.lister_decided_at else lister_decided_at end,
      lister_status = case when 'approved' in (lister_status, o.lister_status) then 'approved' when 'pending' in (lister_status, o.lister_status) then 'pending' when lister_status = 'none' then o.lister_status else lister_status end
   where id = k.id;
  perform set_config('app.account_join', '', true);
  foreach v_month in array coalesce(v_months, '{}') loop perform app.statement_draft(k.id, v_month, p_staff); end loop;
  insert into app.audit_log (actor, action, subject, detail) values (coalesce(p_staff, k.id)::text, 'account.join', k.id::text, jsonb_build_object('other', o.id, 'by', case when p_staff is null then 'member' else 'staff' end, 'reason', left(p_reason, 300), 'moved', v_moved, 'stayed', v_stayed));
  perform app.act('account', 'Two accounts of one member were joined', '/staff/accounts/' || k.id, 'joined', 'account', k.id::text);
  perform app.live_bump(array['listings', 'requests', 'messages', 'leads']);
  return jsonb_build_object('ok', true, 'moved', v_moved, 'stayed', v_stayed, 'notices', jsonb_build_array(
    jsonb_build_object('code', 'account_joined', 'to', jsonb_build_array(k.email, o.email), 'data', jsonb_build_object('first', app.first_name(k.name), 'main', k.email, 'other', o.email, 'by_team', p_staff is not null))));
end $$;

-- ---- statements of an account that others were joined to. The sent ones stay with the account they were sent to; together they are one
-- chain: an item is counted once, and what is carried is the sum of every line sent before, so it is right after any join.
create function app.account_all(p_account uuid) returns uuid[] language sql stable security definer set search_path = app, pg_temp as $$
  select array_agg(a.id) from app.account a where a.id = p_account or a.merged_into = p_account $$;
select pg_temp.patch_fn('app.statement_draft(uuid, date, uuid)'::regprocedure, $o$declare r record;$o$, $n$declare v_all uuid[] := app.account_all(p_account); r record;$n$);
select pg_temp.patch_fn('app.statement_draft(uuid, date, uuid)'::regprocedure, $o$where x.account_id = p_account$o$, $n$where x.account_id = any (v_all)$n$);
select pg_temp.patch_fn('app.statement_draft(uuid, date, uuid)'::regprocedure, $o$carried_cents = case when v_prev.id is null then coalesce((select sum(l.cents) from app.statement_line l where l.statement_id = s.id and l.before), 0) else v_prev.net_cents end$o$,
  $n$carried_cents = coalesce((select sum(l.cents) from app.statement_line l join app.statement x on x.id = l.statement_id where x.account_id = any (v_all) and x.currency = r.currency and (x.id <> s.id or l.before)), 0)$n$);
select pg_temp.patch_fn('app.api_statements(jsonb)'::regprocedure, $o$where s.account_id = app.uuid_of(p, 'account_id')$o$, $n$where s.account_id = any (app.account_all(app.uuid_of(p, 'account_id')))$n$);
select pg_temp.patch_fn('app.api_statement(jsonb)'::regprocedure, $o$s.account_id = app.uuid_of(p, 'account_id')$o$, $n$s.account_id = any (app.account_all(app.uuid_of(p, 'account_id')))$n$);

-- ---- the member's own page
create function app.api_emails(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('main', a.email, 'verified', a.email_verified_at is not null, 'has_password', a.password_hash is not null,
    'others', (select coalesce(jsonb_agg(jsonb_build_object('email', x.email, 'added_at', x.added_at, 'remove_from', x.added_at + interval '7 days', 'removable', x.added_at <= now() - interval '7 days') order by x.added_at desc), '[]') from app.account_alias x where x.account_id = a.id))
    from app.account a where a.id = app.uuid_of(p, 'account_id') $$;
-- The answer never says whether the address has an account: the link that goes to it does, to whoever reads that inbox.
create function app.api_email_ask(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare a app.account; v text := lower(btrim(coalesce(p ->> 'email', '')));
begin
  select * into a from app.account where id = app.uuid_of(p, 'account_id') and suspended_at is null;
  if a.id is null then raise exception 'Sign in to continue.' using errcode = 'P0001'; end if;
  if a.email_verified_at is null then raise exception 'Confirm the email address of this account first.' using errcode = 'P0001'; end if;
  if v !~ '^[^@\s]+@[^@\s]+\.[^@\s]{2,}$' or v ~ '(@sourced\.ajar\.rent|\.invalid)$' then raise exception 'Enter a valid email address.' using errcode = 'P0001'; end if;
  if v = a.email then raise exception 'That is the address you sign in with now.' using errcode = 'P0001'; end if;
  if (select count(*) from app.account_alias where account_id = a.id) >= 5 and not exists (select 1 from app.account_alias where email = v and account_id = a.id) then raise exception 'An account has six addresses at most. Remove one first.' using errcode = 'P0001'; end if;
  update app.email_link set expires_at = now() where account_id = a.id and used_at is null and expires_at > now();
  insert into app.email_link (token_hash, account_id, email, expires_at) values (p ->> 'token_hash', a.id, v, now() + interval '1 hour');
  insert into app.audit_log (actor, action, subject) values (a.id::text, 'account.email_ask', a.id::text);
  return jsonb_build_object('ok', true, 'email', v, 'first', app.first_name(a.name));
end $$;
create function app.email_link_of(p jsonb) returns app.email_link language sql stable security definer set search_path = app, pg_temp as $$
  select l from app.email_link l where l.token_hash = p ->> 'token_hash' and l.account_id = app.uuid_of(p, 'account_id') and l.used_at is null and l.expires_at > now() $$;
create function app.api_email_look(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare l app.email_link := app.email_link_of(p); a app.account; o app.account;
begin
  if l.id is null then return jsonb_build_object('ok', false); end if;
  select * into a from app.account where id = l.account_id;
  select * into o from app.account where email = app.account_main_email(l.email);
  return jsonb_build_object('ok', true, 'email', l.email, 'main', a.email, 'mine', o.id is not distinct from a.id and o.id is not null,
    'other', case when o.id is not null and o.id <> a.id then jsonb_build_object('name', o.name, 'since', o.created_at, 'has', app.account_join_counts(o.id), 'second', o.email <> l.email) end,
    'stop', case when o.id is not null and o.id <> a.id then coalesce((select s.say from app.account_join_stops(a.id, o.id) s limit 1), case when o.email <> l.email then 'This address is a second address of another account. Sign in there and join from that account, or write to us.' end) end);
end $$;
-- how: main (sign in with it from now on), second (keep it as well), join (the account behind it becomes part of this one)
create function app.api_email_use(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare l app.email_link := app.email_link_of(p); a app.account; o app.account; v_how text := p ->> 'how'; r jsonb; v_stop text;
begin
  if l.id is null then raise exception 'This link has expired or was already used. Ask for a new one.' using errcode = 'P0001'; end if;
  if v_how is null or v_how not in ('main', 'second', 'join') then raise exception 'Choose what to do with this address.' using errcode = 'P0001'; end if;
  update app.email_link set used_at = now() where id = l.id and used_at is null;
  if not found then raise exception 'This link has expired or was already used. Ask for a new one.' using errcode = 'P0001'; end if;
  select * into a from app.account where id = l.account_id and suspended_at is null for update;
  if a.id is null then raise exception 'Sign in to continue.' using errcode = 'P0001'; end if;
  select * into o from app.account where email = app.account_main_email(l.email);
  if o.id is not null and o.id <> a.id then
    if v_how <> 'join' then raise exception 'This address has an account of its own. Join the two accounts, or use another address.' using errcode = 'P0001'; end if;
    if o.email <> l.email then raise exception 'This address is a second address of another account. Sign in there and join from that account, or write to us.' using errcode = 'P0001'; end if;
    return app.account_join(a.id, o.id, null, 'The member proved both addresses');
  end if;
  if v_how = 'join' then raise exception 'There is no other account with this address.' using errcode = 'P0001'; end if;
  if v_how = 'second' then insert into app.account_alias (email, account_id) values (l.email, a.id) on conflict (email) do nothing;
  else
    delete from app.account_alias where email = l.email and account_id = a.id;
    update app.account set email = l.email where id = a.id;
    -- the old address goes on working for at least a week: who owns it can stop a change they did not ask for
    insert into app.account_alias (email, account_id) values (a.email, a.id);
    update app.promo_code set email = l.email where lower(email) = a.email and redeemed_at is null;
  end if;
  insert into app.audit_log (actor, action, subject, detail) values (a.id::text, 'account.email_' || v_how, a.id::text, '{}');
  perform app.act('account', case v_how when 'main' then 'A member changed their sign-in address' else 'A member added a sign-in address' end, '/staff/accounts/' || a.id, 'changed', 'account', a.id::text);
  return jsonb_build_object('ok', true, 'notices', jsonb_build_array(jsonb_build_object('code', 'account_email_changed', 'to', jsonb_build_array(a.email, l.email), 'data', jsonb_build_object('first', app.first_name(a.name), 'old', a.email, 'new', l.email, 'how', v_how))));
end $$;
create function app.api_email_remove(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare x app.account_alias;
begin
  select * into x from app.account_alias where email = lower(btrim(p ->> 'email')) and account_id = app.uuid_of(p, 'account_id') for update;
  if x.email is null then raise exception 'That address is not on your account.' using errcode = 'P0001'; end if;
  if x.added_at > now() - interval '7 days' then raise exception 'You can remove this address from %. Until then it stays, so its owner can stop a change they did not ask for.', to_char((x.added_at + interval '7 days') at time zone 'America/Toronto', 'FMMonth FMDD') using errcode = 'P0001'; end if;
  delete from app.account_alias where email = x.email;
  insert into app.audit_log (actor, action, subject, detail) values (x.account_id::text, 'account.email_remove', x.account_id::text, '{}');
  return jsonb_build_object('ok', true);
end $$;
insert into app.api_allow (name) values ('emails'), ('email_ask'), ('email_look'), ('email_use'), ('email_remove');
-- an Admin who acts as a member changes no address and joins nothing
select pg_temp.patch_fn('app.act_as_guard(text, jsonb)'::regprocedure, $o$'push_set_topics', 'terms_begin']$o$, $n$'push_set_topics', 'terms_begin', 'email_ask', 'email_use', 'email_remove', 'program_terms_begin', 'lister_document_add']$n$);

-- ---- an Admin, with a reason
create function app.d_account_join_look(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare k app.account; o app.account; v text := btrim(coalesce(p ->> 'other', ''));
begin
  perform app.need_role('admin');
  select * into k from app.account where id = app.uuid_of(p, 'id');
  select * into o from app.account where id = app.uuid_of(p, 'other') or email = app.account_main_email(v) limit 1;
  if k.id is null or o.id is null then return jsonb_build_object('found', false); end if;
  return jsonb_build_object('found', true, 'id', o.id, 'name', o.name, 'email', o.email, 'since', o.created_at, 'has', app.account_join_counts(o.id),
    'stop', (select s.say from app.account_join_stops(k.id, o.id) s where not s.team limit 1), 'fees', exists (select 1 from app.account_join_stops(k.id, o.id) s where s.code = 'fees'));
end $$;
create function app.d_account_join(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  perform app.need_role('admin');
  if length(btrim(coalesce(p ->> 'reason', ''))) < 10 then raise exception 'Write how you know that both accounts belong to one person (10 letters or more).' using errcode = 'P0001'; end if;
  return app.account_join(app.uuid_of(p, 'id'), app.uuid_of(p, 'other'), app.me(), btrim(p ->> 'reason'));
end $$;
insert into app.door_allow (call, name) values ('admin_read', 'account_join_look'), ('admin_do', 'account_join');
insert into app.door_area (name, area) values ('account_join_look', 'users'), ('account_join', 'users');


-- ======== 4. Documents a lister sends us: proof that an item is theirs, insurance, a business registration
create table app.lister_document (
  id           uuid primary key default gen_random_uuid(),
  account_id   uuid not null references app.account (id) on delete cascade,
  kind         text not null check (kind in ('ownership', 'insurance', 'business', 'other')),
  note         text check (length(note) <= 300),
  storage_key  text not null unique,
  content_type text not null,
  bytes        integer not null check (bytes > 0),
  status       text not null default 'sent' check (status in ('sent', 'approved', 'returned', 'withdrawn')),
  sent_at      timestamptz not null default now(),
  expires_on   date,
  reviewed_by  uuid references app.staff (id) on delete set null,
  reviewed_at  timestamptz,
  reason       text check (length(reason) <= 300),
  purge_after  timestamptz,
  purged_at    timestamptz,
  check (status <> 'returned' or reason is not null)
);
create index lister_document_account on app.lister_document (account_id, sent_at desc);
create index lister_document_by on app.lister_document (reviewed_by);
create index lister_document_open on app.lister_document (sent_at) where status = 'sent';
create index lister_document_expiry on app.lister_document (expires_on) where status = 'approved' and expires_on is not null;
alter table app.lister_document enable row level security;
revoke all on app.lister_document from public, anon, authenticated;
grant select, insert, update, delete on app.lister_document to service_role;
create function app.lister_document_json(d app.lister_document) returns jsonb language sql stable set search_path = app, pg_temp as $$
  select jsonb_build_object('id', d.id, 'kind', d.kind, 'note', d.note, 'status', case when d.status = 'approved' and d.expires_on < app.toronto_today() then 'expired' else d.status end, 'sent_at', d.sent_at, 'expires_on', d.expires_on, 'reviewed_at', d.reviewed_at, 'reason', d.reason,
    'type', d.content_type, 'file', d.purged_at is null) $$;
create function app.api_lister_document_add(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare a app.account; d app.lister_document; v_until date;
begin
  select * into a from app.account where id = app.uuid_of(p, 'account_id') and suspended_at is null;
  if a.id is null then raise exception 'Sign in to continue.' using errcode = 'P0001'; end if;
  if a.lister_status = 'none' then raise exception 'Documents are for listers. Set up your lister profile first.' using errcode = 'P0001'; end if;
  if coalesce(p ->> 'doc', '') not in ('ownership', 'insurance', 'business', 'other') then raise exception 'Choose what the document is.' using errcode = 'P0001'; end if;
  if (select count(*) from app.lister_document where account_id = a.id and status = 'sent') >= 10 then raise exception 'Ten documents are waiting for a look already. We answer those first.' using errcode = 'P0001'; end if;
  v_until := nullif(p ->> 'until', '')::date;
  if v_until < app.toronto_today() then raise exception 'That document has run out. Send one that is still good.' using errcode = 'P0001'; end if;
  insert into app.lister_document (account_id, kind, note, storage_key, content_type, bytes, expires_on)
    values (a.id, p ->> 'doc', nullif(left(btrim(coalesce(p ->> 'note', '')), 300), ''), p ->> 'key', p ->> 'content_type', (p ->> 'bytes')::integer, v_until) returning * into d;
  insert into app.todo (title, priority, source, kind, role, url, subject) values ('Check a document of ' || a.name, 2, 'lister_document', 'lister_document', 'support', '/staff/lister-documents?on=' || d.id, 'lister-doc:' || d.id)
    on conflict (subject) where done_at is null do nothing;
  perform app.live_bump(array['accounts']);
  return jsonb_build_object('document', app.lister_document_json(d));
exception when invalid_datetime_format or datetime_field_overflow then raise exception 'Enter the last day as on the document.' using errcode = 'P0001';
end $$;
create function app.api_lister_documents(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(app.lister_document_json(d) order by d.sent_at desc), '[]') from app.lister_document d where d.account_id = app.uuid_of(p, 'account_id') and d.status <> 'withdrawn' $$;
create function app.api_lister_document_file(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('key', d.storage_key, 'type', d.content_type) from app.lister_document d where d.id = app.uuid_of(p, 'id') and d.account_id = app.uuid_of(p, 'account_id') and d.purged_at is null $$;
-- taken back before anybody looked: the file goes with the next clean-up
create function app.api_lister_document_withdraw(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v uuid;
begin
  update app.lister_document set status = 'withdrawn', purge_after = now(), note = null where id = app.uuid_of(p, 'id') and account_id = app.uuid_of(p, 'account_id') and status in ('sent', 'returned') returning id into v;
  if v is null then raise exception 'That document cannot be taken back any more.' using errcode = 'P0001'; end if;
  update app.todo set done_at = now() where subject = 'lister-doc:' || v and done_at is null;
  return jsonb_build_object('ok', true);
end $$;
create function app.api_lister_document_purge(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if jsonb_typeof(p -> 'done') = 'array' then update app.lister_document set purged_at = now() where storage_key in (select jsonb_array_elements_text(p -> 'done')) and purge_after <= now() and purged_at is null; end if;
  return (select coalesce(jsonb_agg(storage_key), '[]') from (select storage_key from app.lister_document where purge_after <= now() and purged_at is null order by purge_after limit 100) x);
end $$;
insert into app.api_allow (name) values ('lister_document_add'), ('lister_documents'), ('lister_document_file'), ('lister_document_withdraw'), ('lister_document_purge');

create function app.d_lister_documents(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(app.lister_document_json(d) || jsonb_build_object('account_id', a.id, 'name', a.name, 'by', s.name) order by d.status = 'sent' desc, case when d.status = 'sent' then d.sent_at end, d.sent_at desc), '[]')
    from (select * from app.lister_document where status <> 'withdrawn' and (app.uuid_of(p, 'account_id') is null or account_id = app.uuid_of(p, 'account_id')) order by status = 'sent' desc, sent_at desc limit 200) d join app.account a on a.id = d.account_id left join app.staff s on s.id = d.reviewed_by $$;
-- each opening of a file is in the log with who opened it
create function app.d_lister_document_file(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare d app.lister_document;
begin
  select * into d from app.lister_document where id = app.uuid_of(p, 'id') and purged_at is null and status <> 'withdrawn';
  if d.id is null then raise exception 'That document is not here any more.' using errcode = 'P0001'; end if;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'lister_document.open', d.id::text, jsonb_build_object('account_id', d.account_id));
  return jsonb_build_object('key', d.storage_key, 'type', d.content_type);
end $$;
create function app.d_lister_document_decide(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare d app.lister_document; a app.account; v_ok boolean := p ->> 'action' = 'approve'; v_why text := nullif(btrim(left(coalesce(p ->> 'reason', ''), 300)), ''); v_until date;
begin
  select * into d from app.lister_document where id = app.uuid_of(p, 'id') for update;
  if d.id is null or d.status <> 'sent' then raise exception 'This document is not waiting for a look.' using errcode = 'P0001'; end if;
  if coalesce(p ->> 'action', '') not in ('approve', 'return') then raise exception 'Choose approve or send back.' using errcode = 'P0001'; end if;
  if not v_ok and length(coalesce(v_why, '')) < 3 then raise exception 'Say what to change; the lister reads it.' using errcode = 'P0001'; end if;
  v_until := case when p ? 'until' then nullif(p ->> 'until', '')::date else d.expires_on end;
  if v_ok and v_until < app.toronto_today() then raise exception 'That last day is in the past. Send the document back instead.' using errcode = 'P0001'; end if;
  if v_ok and d.kind = 'insurance' and v_until is null then raise exception 'Insurance has a last day. Read it on the document and fill it in.' using errcode = 'P0001'; end if;
  update app.lister_document set status = case when v_ok then 'approved' else 'returned' end, expires_on = v_until, reason = case when v_ok then null else v_why end, reviewed_by = app.me(), reviewed_at = now() where id = d.id;
  update app.todo set done_at = now() where subject = 'lister-doc:' || d.id and done_at is null;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'lister_document.' || case when v_ok then 'approve' else 'return' end, d.id::text, jsonb_build_object('account_id', d.account_id));
  select * into a from app.account where id = d.account_id;
  return jsonb_build_object('ok', true, 'notices', case when a.deleted_at is null then jsonb_build_array(jsonb_build_object('code', case when v_ok then 'lister_document_approved' else 'lister_document_returned' end, 'to', jsonb_build_array(a.email),
    'data', jsonb_build_object('first', app.first_name(a.name), 'kind', d.kind, 'reason', coalesce(v_why, ''), 'until', v_until))) else '[]'::jsonb end);
exception when invalid_datetime_format or datetime_field_overflow then raise exception 'Enter the last day as on the document.' using errcode = 'P0001';
end $$;
insert into app.door_allow (call, name) values ('staff_read', 'lister_documents'), ('staff_do', 'lister_document_file'), ('staff_do', 'lister_document_decide');
insert into app.door_role (name, roles) values ('lister_documents', '{support,trust_safety}'), ('lister_document_file', '{support,trust_safety}'), ('lister_document_decide', '{support,trust_safety}');
insert into app.door_area (name, area) values ('lister_documents', 'users'), ('lister_document_file', 'users'), ('lister_document_decide', 'users');
insert into app.todo_rule (src, role, url) values ('lister_document', 'support', '/staff/lister-documents');

-- erased with the account, and part of the copy a member asks for
select pg_temp.patch_fn('app.account_erase(uuid)'::regprocedure, $o$  delete from app.saved_listing where account_id = p_account;$o$, $n$  delete from app.greeting_send w using app.account_alias x where x.account_id = p_account and w.email = x.email;
  delete from app.promo_mail_send w using app.account_alias x where x.account_id = p_account and w.email = x.email;
  delete from app.lead_capture c using app.account_alias x where x.account_id = p_account and c.email = x.email;
  perform app.inbox_forget(x.email, p_account::text, null), app.biz_forget(x.email, null), app.sign_doc_email_gone(x.email) from app.account_alias x where x.account_id = p_account;
  delete from app.account_alias where account_id = p_account; delete from app.email_link where account_id = p_account;
  update app.account_merge set before = '{}', reason = null where keep_id = any (app.account_all(p_account)) or other_id = any (app.account_all(p_account));
  update app.shop set name = 'Deleted member', bio = '', tagline = null, store_on = false where account_id = any (app.account_all(p_account));
  update app.account set name = 'Deleted member', bio = null, lister_answers = '{}'::jsonb where merged_into = p_account;
  update app.lister_document set purge_after = now(), note = null where account_id = p_account and purged_at is null;
  delete from app.saved_listing where account_id = p_account;$n$);
select pg_temp.patch_fn('app.privacy_export(uuid)'::regprocedure, $o$    'made_at', now())$o$, $n$    'other_sign_in_addresses', (select coalesce(jsonb_agg(jsonb_build_object('email', x.email, 'added_at', x.added_at) order by x.added_at), '[]'::jsonb) from app.account_alias x where x.account_id = p_account),
    'documents_sent', (select coalesce(jsonb_agg(jsonb_build_object('kind', x.kind, 'sent_at', x.sent_at, 'state', x.status, 'good_until', x.expires_on, 'reason', x.reason) order by x.sent_at), '[]'::jsonb) from app.lister_document x where x.account_id = p_account),
    'made_at', now())$n$);

-- ======== 5. The program terms of listers, signed through kit esign (kind lister_terms): the same evidence, PDF and version rules as rental terms
-- DRAFT: this text is written by us and has to be read by a lawyer before lister_terms_on is set. An Admin publishes the next version on /admin/lister-terms.
insert into app.agreement_version (kind, version, title, body, body_sha256)
select 'lister_terms', 1, 'Ajar program terms for listers', b, app.sha256_hex(b) from (select $t$# Ajar program terms for listers

## Who these terms are between

These terms are between {{lister_name}} (the lister) and Ajar. They come on top of the Ajar terms of use. Each rental also has its own rental terms, between the lister and the renter.

## What the lister does

- Lists only items that are theirs, or that they may rent out, and describes and shows them as they are.
- Keeps each item safe, clean and working, and tells Ajar at once when an item is not safe.
- Keeps the prices, rules and calendar of each listing correct, and keeps to a booking once it is accepted.
- Sends proof of ownership or insurance when Ajar asks for it, and a new one before the old one runs out.
- Takes payment for a booking made on Ajar only through Ajar.
- Pays their own taxes, and keeps the insurance they want or need for their items.

## What Ajar does

- Shows the listings, takes the payments of renters and pays the lister their share, as the fees and the payout times on the website say at the time of the booking.
- Hears both sides before it decides on a claim.
- Keeps the personal details of the lister as the privacy policy says.

## When something changes

Ajar tells the lister about changed terms or changed fees at least {{change_days}} days before they apply, and asks for a new signature when these terms change. A booking keeps the terms and fees it was made with. A lister who does not agree can leave before the change applies.

## Leaving

- The lister can leave at any time: turn the listings off, or write to Ajar. No reason is needed and it costs nothing.
- Ajar can end the program for a lister with {{exit_days}} days of notice by email, and says why.
- Ajar can pause or close an account at once for fraud, danger to people, or a serious break of the terms. The lister hears why, and can ask for a second look.

## After leaving

- Bookings that were accepted are finished, or cancelled under the cancellation rules of the booking.
- Money the lister earned is paid out at the usual times, less refunds, claims and fees that are still open.
- What the law asks Ajar to keep, such as payment records, is kept for that time.

## Notices

Ajar writes to the email address of the account. The lister keeps that address working, and writes to Ajar through the help page or by answering an email of Ajar.

## Signing

The name typed below is the signature of the lister. A business is signed for by somebody who may do so. Ajar keeps a signed copy, and the lister can open it from their account at any time.$t$::text as b) x;

-- where a lister stands with the current text: the version they signed last, and whether a signature is asked for now
create function app.program_terms_of(p_account uuid) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  with c as (select id, version, title, published_at from app.agreement_version where kind = 'lister_terms' order by version desc limit 1),
  s as (select v.version, g.signed_at, q.document_id from app.sign_request q join app.agreement_version v on v.id = q.agreement_version_id and v.kind = 'lister_terms' join app.signature g on g.sign_request_id = q.id where q.party_id = p_account and q.status = 'signed' order by v.version desc, g.signed_at desc limit 1)
  select jsonb_build_object('on', coalesce(app.setting_bool('lister_terms_on'), false), 'lister', a.lister_status = 'approved', 'version', c.version, 'title', c.title, 'published_at', c.published_at, 'signed_version', s.version, 'signed_at', s.signed_at, 'document_id', s.document_id,
    'state', case when s.version = c.version then 'signed' when s.version is not null then 'again' else 'never' end, 'asked', coalesce(app.setting_bool('lister_terms_on'), false) and a.lister_status = 'approved' and a.suspended_at is null and s.version is distinct from c.version)
  from app.account a cross join c left join s on true where a.id = p_account $$;
create function app.api_program_terms(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$ select app.program_terms_of(app.uuid_of(p, 'account_id')) $$;
create function app.program_terms_fields(p_name text) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('lister_name', p_name, 'exit_days', coalesce(app.setting_int('lister_exit_days'), 30)::text, 'change_days', coalesce(app.setting_int('lister_change_days'), 30)::text) $$;
-- what the page shows and what is signed come from here, for the member who is signed in
create function app.api_program_terms_begin(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare a app.account; v jsonb;
begin
  select * into a from app.account where id = app.uuid_of(p, 'account_id') and suspended_at is null;
  if a.id is null or a.lister_status <> 'approved' then raise exception 'These terms are for approved listers.' using errcode = 'P0001'; end if;
  v := app.program_terms_of(a.id);
  if not (v ->> 'on')::boolean then raise exception 'There is nothing to sign.' using errcode = 'P0001'; end if;
  return v || jsonb_build_object('subject', 'lister-terms:' || a.id, 'party_id', a.id, 'signer_name', a.name, 'signer_email', a.email, 'fields', app.program_terms_fields(a.name));
end $$;
insert into app.api_allow (name) values ('program_terms'), ('program_terms_begin');
select pg_temp.patch_fn('app.api_document_access(jsonb)'::regprocedure, $o$   where d.id = app.uuid_of(p, 'id') and (app.uuid_of(p, 'account_id') in (q.renter_id, q.lister_id) or coalesce((p ->> 'staff')::boolean, false))), jsonb_build_object('ok', false))$o$,
  $n$   where d.id = app.uuid_of(p, 'id') and (app.uuid_of(p, 'account_id') in (q.renter_id, q.lister_id) or coalesce((p ->> 'staff')::boolean, false))),
    (select jsonb_build_object('ok', true, 'key', d.storage_key, 'content_type', d.content_type, 'filename', coalesce(d.filename, 'ajar-lister-terms.pdf')) from app.document d join app.sign_request s on s.document_id = d.id join app.agreement_version v on v.id = s.agreement_version_id and v.kind = 'lister_terms'
      where d.id = app.uuid_of(p, 'id') and (s.party_id = app.uuid_of(p, 'account_id') or coalesce((p ->> 'staff')::boolean, false))), jsonb_build_object('ok', false))$n$);
create function app.d_program_terms(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  with v as (select id, version, title, body, published_at, published_by from app.agreement_version where kind = 'lister_terms'), c as (select * from v order by version desc limit 1),
  l as (select a.id, a.name, app.program_terms_of(a.id) as t from app.account a where a.lister_status = 'approved' and a.suspended_at is null and a.deleted_at is null and split_part(a.email, '@', 2) <> 'sourced.ajar.rent')
  select jsonb_build_object('on', coalesce(app.setting_bool('lister_terms_on'), false), 'reminders', coalesce(app.setting_bool('lister_terms_reminders'), false), 'fields', app.program_terms_fields('The lister'),
    'current', (select jsonb_build_object('version', version, 'title', title, 'body', body, 'published_at', published_at) from c),
    'versions', (select jsonb_agg(jsonb_build_object('version', v.version, 'published_at', v.published_at, 'by', s.name, 'signed', (select count(*) from app.sign_request q where q.agreement_version_id = v.id and q.status = 'signed')) order by v.version desc) from v left join app.staff s on s.id = v.published_by),
    'counts', (select jsonb_build_object('signed', count(*) filter (where t ->> 'state' = 'signed'), 'again', count(*) filter (where t ->> 'state' = 'again'), 'never', count(*) filter (where t ->> 'state' = 'never')) from l),
    'listers', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'state', x.t ->> 'state', 'version', x.t -> 'signed_version', 'signed_at', x.t ->> 'signed_at', 'document_id', x.t ->> 'document_id') order by x.t ->> 'state' = 'signed', x.name), '[]') from (select * from l order by t ->> 'state' = 'signed', name limit 300) x)) $$;
create function app.d_program_terms_publish(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_body text := btrim(replace(coalesce(p ->> 'body', ''), E'\r\n', E'\n')); v_n integer; v_bad text; v_old text;
begin
  perform app.need_role('admin');
  perform pg_advisory_xact_lock(hashtextextended('lister_terms', 0));
  select body, version into v_old, v_n from app.agreement_version where kind = 'lister_terms' order by version desc limit 1;
  if length(v_body) < 200 then raise exception 'The text is too short to be the terms.' using errcode = 'P0001'; end if;
  if length(v_body) > 40000 then raise exception 'The text is too long (40,000 letters at most).' using errcode = 'P0001'; end if;
  if v_body = v_old then raise exception 'The text is the same as the one in use.' using errcode = 'P0001'; end if;
  select string_agg(distinct x[1], ', ') into v_bad from regexp_matches(v_body, '\{\{\s*([^}]*?)\s*\}\}', 'g') x where x[1] not in ('lister_name', 'exit_days', 'change_days');
  if v_bad is not null then raise exception 'These fields are not known: %. Use lister_name, exit_days and change_days.', v_bad using errcode = 'P0001'; end if;
  insert into app.agreement_version (kind, version, title, body, body_sha256, published_by) values ('lister_terms', v_n + 1, 'Ajar program terms for listers', v_body, app.sha256_hex(v_body), app.me());
  return jsonb_build_object('ok', true, 'version', v_n + 1);
end $$;
insert into app.door_allow (call, name) values ('admin_read', 'program_terms'), ('admin_do', 'program_terms_publish');
insert into app.door_area (name, area) values ('program_terms', 'settings'), ('program_terms_publish', 'settings');

-- the account page of staff: documents, terms, other sign-in addresses, joined accounts
select pg_temp.patch_fn('app.d_account(jsonb)'::regprocedure, $o$'email_stopped', app.email_stopped(a.email),$o$, $n$'email_stopped', app.email_stopped(a.email), 'terms', case when a.lister_status = 'approved' then app.program_terms_of(a.id) end,
    'documents', case when current_setting('app.staff_role', true) in ('admin', 'support', 'trust_safety') then (select coalesce(jsonb_agg(app.lister_document_json(x) order by x.sent_at desc), '[]'::jsonb) from app.lister_document x where x.account_id = a.id and x.status <> 'withdrawn') end,
    'emails', (select coalesce(jsonb_agg(x.email order by x.added_at), '[]'::jsonb) from app.account_alias x where x.account_id = a.id), 'merged_into', a.merged_into,
    'joined', (select coalesce(jsonb_agg(jsonb_build_object('at', x.at, 'by', s.name, 'reason', x.reason, 'moved', x.moved, 'stayed', x.stayed) order by x.at desc), '[]'::jsonb) from app.account_merge x left join app.staff s on s.id = x.by_staff where x.keep_id = a.id),$n$);

-- ======== 6. Prices of suppliers side by side (kit supplier-quotes), with the next step of each supplier and a clock on every answer we wait for
create function app.sourcing_may(p_role text) returns boolean language sql immutable set search_path = pg_catalog, pg_temp as $$ select p_role in ('admin', 'support', 'marketing') $$;
-- shops a renter's request went to in the last half year: they are in the list to choose from
create function app.sourcing_known() returns table (kind text, ref uuid, name text, contact_name text, contact_email text, contact_phone text) language sql stable security definer set search_path = app, pg_temp as $$
  select 'shop', b.id, b.name, null::text, b.email, b.phone from app.source_business b where b.opted_out_at is null and b.id in (select i.business_id from app.item_ask y join app.source_item i on i.id = y.item_id where y.created_at > now() - interval '180 days') order by b.name limit 200 $$;
create function app.sourcing_about(p_kind text, p_ref uuid) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('label', 'Lead: ' || coalesce(app.first_name(l.name), 'no name'), 'href', '/staff/leads/' || l.id) from app.lead l where p_kind = 'lead' and l.id = p_ref $$;
create function app.sourcing_said(p_what text, p_id uuid, p_staff uuid) returns void language sql security definer set search_path = app, pg_temp as $$
  select app.act('sourcing', left('Supplier quotes: ' || p_what, 300), '/staff/supplier-quotes', 'changed', 'supplier_quote', p_id::text); select app.live_bump(array['sourcing']) $$;
-- Supplier quotes side by side (kit supplier-quotes; reference platform REQ-1340): every price a supplier gave us, compared by
-- what we want to buy. After platform.sql.tmpl.
--   app.sourcing_item      what we want: a product, or a piece of work (work); requested false: a supplier offered it unasked
--   app.sourcing_supplier  who sells it and how they can be paid; kind and ref point at the business's own supplier row
--   app.sourcing_quote     one price of one supplier for one item, in the currency it was quoted in (never converted)
-- A quote is unverified until a person confirms the price on the page. What is missing is "not asked" or "no answer" (asked),
-- never a guess. The best price of an item is its lowest confirmed price among quotes of the same currency and the same terms
-- whose smallest order is not above what we want: a price at the door is never set against one with delivery.
-- Nothing here orders or pays anything.
--
-- The business writes BEFORE this file, over its own tables:
--   app.sourcing_may(p_role text) returns boolean                 may this role see and change supplier quotes? The only gate.
--   app.sourcing_known() returns table (kind text, ref uuid, name text, contact_name text, contact_email text, contact_phone text)
--       the suppliers it has already: they are in the list to choose from, and get a row here with their first quote
--   app.sourcing_about(p_kind text, p_ref uuid) returns jsonb     what an item is for (an order, a job): {"label", "href"}; null: no such thing
--   app.sourcing_said(p_what text, p_id uuid, p_staff uuid) returns void     its activity list and its live pages
-- and calls app.sourcing_door(name, p, staff, role) from its own door.

create table app.sourcing_supplier (
  id             uuid primary key default gen_random_uuid(),
  kind           text not null default 'other' check (kind ~ '^[a-z][a-z_]{1,30}$'),
  ref            uuid,
  name           text not null check (length(btrim(name)) between 2 and 160),
  url            text check (length(url) <= 1000 and url ~* '^https?://'),
  contact_name   text check (length(contact_name) <= 160),
  contact_email  text check (length(contact_email) <= 320),
  contact_phone  text check (length(contact_phone) <= 60),
  card           text not null default 'not_asked' check (card in ('yes', 'no', 'no_answer', 'not_asked')),
  other_payment  text check (length(other_payment) <= 300),
  next_action    text check (length(next_action) <= 300),
  next_action_on date,
  notes          text check (length(notes) <= 2000),
  created_by     uuid references app.staff (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create unique index sourcing_supplier_name on app.sourcing_supplier (lower(btrim(name)), kind);
create unique index sourcing_supplier_ref on app.sourcing_supplier (kind, ref) where ref is not null;
create index sourcing_supplier_by on app.sourcing_supplier (created_by);

create table app.sourcing_item (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (length(btrim(title)) between 2 and 200),
  work        boolean not null default false,
  requested   boolean not null default true,
  spec        text check (length(spec) <= 2000),
  quantity    integer check (quantity > 0),
  about_kind  text check (about_kind ~ '^[a-z][a-z_]{1,30}$'),
  about_ref   uuid,
  closed_at   timestamptz,
  created_by  uuid references app.staff (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check ((about_kind is null) = (about_ref is null))
);
create unique index sourcing_item_title on app.sourcing_item (lower(btrim(title))) where closed_at is null;
create index sourcing_item_about on app.sourcing_item (about_kind, about_ref) where about_ref is not null;
create index sourcing_item_by on app.sourcing_item (created_by);

create table app.sourcing_quote (
  id             uuid primary key default gen_random_uuid(),
  item_id        uuid not null references app.sourcing_item (id),
  supplier_id    uuid not null references app.sourcing_supplier (id),
  quoted_on      date,
  valid_until    date,
  currency       text check (currency ~ '^[A-Z]{3}$'),
  unit_price     numeric(14, 4) check (unit_price > 0),
  price_terms    text check (price_terms in ('all_in', 'exw', 'fob', 'cif', 'ddp', 'other')),
  moq            integer check (moq > 0),
  shipping       text check (length(shipping) <= 500),
  lead_time      text check (length(lead_time) <= 200),
  samples        text check (length(samples) <= 500),
  link           text check (length(link) <= 1000 and link ~* '^https?://'),
  notes          text check (length(notes) <= 2000),
  asked          text[] not null default '{}' check (asked <@ array['unit_price', 'price_terms', 'moq', 'shipping', 'lead_time', 'samples']),
  source_text    text check (length(source_text) <= 20000),
  file_key       text check (file_key ~ '^quotes/[0-9]{4}/[0-9]{2}/[0-9a-f-]{36}\.(jpg|png|pdf)$'),
  earlier        jsonb not null default '[]',   -- the files and messages this quote was read from before: nothing is lost
  verified_at    timestamptz,
  verified_by    uuid references app.staff (id) on delete set null,
  set_aside_at   timestamptz,
  set_aside_by   uuid references app.staff (id) on delete set null,
  set_aside_why  text check (length(set_aside_why) <= 300),
  created_by     uuid references app.staff (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  check ((unit_price is null) = (currency is null)),
  check (verified_at is null or unit_price is not null)
);
create index sourcing_quote_item on app.sourcing_quote (item_id);
create index sourcing_quote_supplier on app.sourcing_quote (supplier_id);
create index sourcing_quote_by on app.sourcing_quote (created_by);
create index sourcing_quote_verified_by on app.sourcing_quote (verified_by);
create index sourcing_quote_aside_by on app.sourcing_quote (set_aside_by);
create unique index sourcing_quote_same on app.sourcing_quote (item_id, supplier_id, currency, unit_price, coalesce(moq, 0), coalesce(price_terms, '')) where set_aside_at is null and unit_price is not null;
create unique index sourcing_quote_waiting on app.sourcing_quote (item_id, supplier_id) where set_aside_at is null and unit_price is null;

alter table app.sourcing_supplier enable row level security;
alter table app.sourcing_item enable row level security;
alter table app.sourcing_quote enable row level security;
revoke all on app.sourcing_supplier, app.sourcing_item, app.sourcing_quote from public, anon, authenticated;

-- a field of a save: the value given (empty clears it), or the one on file when the key is left out
create function app.sourcing_txt(p jsonb, p_key text, p_now text, p_max integer) returns text language sql immutable set search_path = pg_catalog, pg_temp as $$
  select case when p ? p_key then nullif(left(btrim(coalesce(p ->> p_key, '')), p_max), '') else p_now end $$;
create function app.sourcing_id(p jsonb, p_key text) returns uuid language plpgsql immutable set search_path = pg_catalog, pg_temp as $$
declare v text := nullif(btrim(coalesce(p ->> p_key, '')), '');
begin
  if v is null then return null; end if;
  if v !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then raise exception 'That link is not right. Open the page again.' using errcode = 'P0001'; end if;
  return v::uuid;
end $$;
create function app.sourcing_num(p jsonb, p_key text, p_what text) returns numeric language plpgsql immutable set search_path = pg_catalog, pg_temp as $$
begin
  return nullif(btrim(coalesce(p ->> p_key, '')), '')::numeric;
exception when others then raise exception '% is a number.', p_what using errcode = 'P0001';
end $$;
create function app.sourcing_day(p jsonb, p_key text, p_what text) returns date language plpgsql stable set search_path = pg_catalog, pg_temp as $$
begin
  return nullif(btrim(coalesce(p ->> p_key, '')), '')::date;
exception when others then raise exception '% is a date.', p_what using errcode = 'P0001';
end $$;

create function app.sourcing_quote_json(q app.sourcing_quote) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('id', q.id, 'item_id', i.id, 'supplier_id', s.id, 'supplier', s.name, 'kind', s.kind, 'supplier_url', s.url, 'card', s.card, 'other_payment', s.other_payment,
    'quoted_on', q.quoted_on, 'valid_until', q.valid_until, 'ended', q.valid_until < (now() at time zone 'America/Toronto')::date, 'currency', q.currency, 'unit_price', trim_scale(q.unit_price), 'price_terms', q.price_terms, 'moq', q.moq,
    'shipping', q.shipping, 'lead_time', q.lead_time, 'samples', q.samples, 'link', q.link, 'notes', q.notes, 'asked', to_jsonb(q.asked), 'file', q.file_key is not null, 'rev', extract(epoch from q.updated_at)::text,
    'verified', q.verified_at is not null,
    'best', q.verified_at is not null and q.price_terms in ('all_in', 'exw', 'fob', 'cif', 'ddp') and (q.valid_until < (now() at time zone 'America/Toronto')::date) is not true and (q.moq <= i.quantity) is not false and not exists (
      select 1 from app.sourcing_quote x where x.item_id = q.item_id and x.currency = q.currency and x.price_terms = q.price_terms and x.verified_at is not null and x.set_aside_at is null
         and (x.valid_until < (now() at time zone 'America/Toronto')::date) is not true and x.unit_price < q.unit_price and (x.moq <= i.quantity) is not false))
  from app.sourcing_item i, app.sourcing_supplier s where i.id = q.item_id and s.id = q.supplier_id $$;

create function app.sourcing_item_save(p jsonb, p_staff uuid) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare i app.sourcing_item; v_id uuid := app.sourcing_id(p, 'id'); v_n numeric := app.sourcing_num(p, 'quantity', 'How many'); v_kind text := app.sourcing_txt(p, 'about_kind', null, 31); v_ref uuid := app.sourcing_id(p, 'about_ref');
begin
  if v_id is not null then
    select * into i from app.sourcing_item where id = v_id for update;
    if i.id is null then raise exception 'That was not found. Open the page again.' using errcode = 'P0001'; end if;
    if p ? 'rev' and p ->> 'rev' is distinct from extract(epoch from i.updated_at)::text then raise exception 'Somebody changed it since you opened it. Close it and look again.' using errcode = 'P0001'; end if;
    if (p ->> 'work')::boolean is distinct from i.work and p ? 'work' and exists (select 1 from app.sourcing_quote where item_id = i.id) then raise exception 'It has quotes. Add a new one for the %.', case when i.work then 'product' else 'work' end using errcode = 'P0001'; end if;   -- a price for one is not a price for the job
  else
    i.requested := true; i.work := false;
  end if;
  i.title := app.sourcing_txt(p, 'title', i.title, 200);
  if length(coalesce(i.title, '')) < 2 then raise exception 'Say what we want to buy.' using errcode = 'P0001'; end if;
  if v_n is not null and (v_n <> trunc(v_n) or v_n not between 1 and 100000000) then raise exception 'How many is a whole number above zero.' using errcode = 'P0001'; end if;
  i.requested := coalesce((p ->> 'requested')::boolean, i.requested);
  i.work := coalesce((p ->> 'work')::boolean, i.work);
  i.spec := app.sourcing_txt(p, 'spec', i.spec, 2000);
  if p ? 'quantity' then i.quantity := v_n; end if;
  if p ? 'closed' then i.closed_at := case when (p ->> 'closed')::boolean then coalesce(i.closed_at, now()) end; end if;
  if v_id is null then
    if v_ref is not null and app.sourcing_about(v_kind, v_ref) is null then raise exception 'What this is for was not found. Open the page again.' using errcode = 'P0001'; end if;
    insert into app.sourcing_item (title, work, requested, spec, quantity, about_kind, about_ref, created_by)
      values (i.title, i.work, i.requested, i.spec, i.quantity, case when v_ref is not null then v_kind end, v_ref, p_staff) returning * into i;
    perform app.sourcing_said('asked for quotes: ' || i.title, i.id, p_staff);
  else
    update app.sourcing_item set title = i.title, work = i.work, requested = i.requested, spec = i.spec, quantity = i.quantity, closed_at = i.closed_at, updated_at = now() where id = i.id;
    perform app.sourcing_said('changed ' || i.title, i.id, p_staff);
  end if;
  return jsonb_build_object('ok', true, 'id', i.id);
exception when unique_violation then raise exception 'There is an open one with that name. Use it, or give this one another name.' using errcode = 'P0001';
end $$;

create function app.sourcing_supplier_save(p jsonb, p_staff uuid) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare s app.sourcing_supplier; v_id uuid := app.sourcing_id(p, 'id'); v_ref uuid := app.sourcing_id(p, 'ref'); k record;
begin
  if v_id is null and v_ref is null then   -- a name typed by hand that is one of our own
    v_ref := (select x.ref from app.sourcing_known() x where x.kind = p ->> 'kind' and lower(btrim(x.name)) = lower(btrim(p ->> 'name')) and not exists (select 1 from app.sourcing_supplier y where y.kind = x.kind and y.ref = x.ref) limit 1);
  end if;
  if v_id is not null then
    select * into s from app.sourcing_supplier where id = v_id for update;
    if s.id is null then raise exception 'That supplier was not found.' using errcode = 'P0001'; end if;
    if p ? 'rev' and p ->> 'rev' is distinct from extract(epoch from s.updated_at)::text then raise exception 'Somebody changed it since you opened it. Close it and look again.' using errcode = 'P0001'; end if;
  elsif v_ref is not null then   -- one the business has already
    select * into k from app.sourcing_known() x where x.kind = p ->> 'kind' and x.ref = v_ref;
    if k.ref is null then raise exception 'That supplier was not found.' using errcode = 'P0001'; end if;
    perform pg_advisory_xact_lock(hashtext('sourcing:' || v_ref));
    select * into s from app.sourcing_supplier where kind = k.kind and ref = v_ref for update;
    if s.id is null then   -- typed by hand earlier under the same name: that row becomes this supplier
      update app.sourcing_supplier set ref = k.ref where kind = k.kind and ref is null and lower(btrim(name)) = lower(btrim(k.name)) returning * into s;
    end if;
    if s.id is null then
      insert into app.sourcing_supplier (kind, ref, name, contact_name, contact_email, contact_phone, created_by)
        values (k.kind, k.ref, left(k.name, 160), left(k.contact_name, 160), left(k.contact_email, 320), left(k.contact_phone, 60), p_staff) returning * into s;
    end if;
  end if;
  s.kind := coalesce(app.sourcing_txt(p, 'kind', s.kind, 31), 'other');
  if s.kind !~ '^[a-z][a-z_]{1,30}$' then raise exception 'Choose what kind of supplier it is.' using errcode = 'P0001'; end if;
  s.name := app.sourcing_txt(p, 'name', s.name, 160);
  if length(coalesce(s.name, '')) < 2 then raise exception 'Give the supplier''s name.' using errcode = 'P0001'; end if;
  s.url := app.sourcing_txt(p, 'url', s.url, 1000);
  if s.url !~* '^https?://' then raise exception 'The supplier''s link starts with https://' using errcode = 'P0001'; end if;
  s.contact_name := app.sourcing_txt(p, 'contact_name', s.contact_name, 160);
  s.contact_email := lower(app.sourcing_txt(p, 'contact_email', s.contact_email, 320));
  s.contact_phone := app.sourcing_txt(p, 'contact_phone', s.contact_phone, 60);
  s.card := coalesce(app.sourcing_txt(p, 'card', s.card, 10), 'not_asked');
  if s.card not in ('yes', 'no', 'no_answer', 'not_asked') then raise exception 'Say whether they take a card.' using errcode = 'P0001'; end if;
  s.other_payment := app.sourcing_txt(p, 'other_payment', s.other_payment, 300);
  s.next_action := app.sourcing_txt(p, 'next_action', s.next_action, 300);
  if p ? 'next_action_on' then s.next_action_on := app.sourcing_day(p, 'next_action_on', 'The day of the next step'); end if;
  s.notes := app.sourcing_txt(p, 'notes', s.notes, 2000);
  if s.id is null then
    insert into app.sourcing_supplier (kind, name, url, contact_name, contact_email, contact_phone, card, other_payment, next_action, next_action_on, notes, created_by)
      values (s.kind, s.name, s.url, s.contact_name, s.contact_email, s.contact_phone, s.card, s.other_payment, s.next_action, s.next_action_on, s.notes, p_staff) returning * into s;
    perform app.sourcing_said('added the supplier ' || s.name, s.id, p_staff);
  else
    update app.sourcing_supplier set kind = s.kind, name = s.name, url = s.url, contact_name = s.contact_name, contact_email = s.contact_email, contact_phone = s.contact_phone, card = s.card,
      other_payment = s.other_payment, next_action = s.next_action, next_action_on = s.next_action_on, notes = s.notes, updated_at = now() where id = s.id;
  end if;
  return jsonb_build_object('ok', true, 'id', s.id);
exception when unique_violation then raise exception 'That supplier is already in the list.' using errcode = 'P0001';
end $$;

-- A quote added or changed. supplier_id is a supplier of the list; or ref and kind, one of the business's own; or supplier, a new
-- name (one already in the list under that name and kind is used). A changed price, currency, terms or smallest order,
-- another file or message, or a later last day takes the confirmation away. rev: the version the person opened; a newer one refuses the save. A price from a supplier we were waiting on fills the row that waits. file_key comes from the server only.
create function app.sourcing_quote_save(p jsonb, p_staff uuid) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare q app.sourcing_quote; o app.sourcing_quote; i app.sourcing_item; v_sup uuid := app.sourcing_id(p, 'supplier_id'); v_id uuid := app.sourcing_id(p, 'id'); v_pay jsonb; v_n numeric; v_name text;
begin
  if v_id is not null then
    select * into q from app.sourcing_quote where id = v_id for update;
    if q.id is null then raise exception 'That quote was not found.' using errcode = 'P0001'; end if;
    if q.set_aside_at is not null then raise exception 'That quote was set aside. Add a new one.' using errcode = 'P0001'; end if;
    if p ? 'rev' and p ->> 'rev' is distinct from extract(epoch from q.updated_at)::text then raise exception 'Somebody changed it since you opened it. Close it and look again.' using errcode = 'P0001'; end if;
  end if;
  select * into i from app.sourcing_item where id = coalesce(q.item_id, app.sourcing_id(p, 'item_id')) for share;
  if i.id is null then raise exception 'Choose what the quote is for.' using errcode = 'P0001'; end if;
  if q.id is null and i.closed_at is not null then raise exception '% is closed. Open it again to add a quote.', i.title using errcode = 'P0001'; end if;
  -- how they can be paid is often in the quote itself: kept on the supplier. "Not asked" never wipes an answer.
  v_pay := (select coalesce(jsonb_object_agg(k, v), '{}') from jsonb_each(p) e(k, v) where k in ('card', 'other_payment') and v not in ('"not_asked"', '""', 'null'));
  if q.id is not null then v_sup := q.supplier_id;
  elsif v_sup is null and app.sourcing_id(p, 'ref') is not null then v_sup := (app.sourcing_supplier_save(jsonb_build_object('ref', p ->> 'ref', 'kind', p ->> 'kind'), p_staff) ->> 'id')::uuid;
  elsif v_sup is null then
    v_name := app.sourcing_txt(p, 'supplier', null, 160);
    if v_name is null then raise exception 'Choose the supplier.' using errcode = 'P0001'; end if;
    select id into v_sup from app.sourcing_supplier where lower(btrim(name)) = lower(v_name) and kind = coalesce(app.sourcing_txt(p, 'kind', null, 31), 'other');
    if v_sup is null then v_sup := (app.sourcing_supplier_save(jsonb_build_object('name', v_name, 'kind', p ->> 'kind'), p_staff) ->> 'id')::uuid; end if;
  end if;
  if not exists (select 1 from app.sourcing_supplier where id = v_sup) then raise exception 'That supplier was not found.' using errcode = 'P0001'; end if;
  if v_pay <> '{}' then perform app.sourcing_supplier_save(v_pay || jsonb_build_object('id', v_sup), p_staff); end if;
  if q.id is null then select * into q from app.sourcing_quote where item_id = i.id and supplier_id = v_sup and set_aside_at is null and unit_price is null for update;
    if q.id is not null then p := (select coalesce(jsonb_object_agg(k, v), '{}') from jsonb_each(p) e(k, v) where v not in ('""', 'null')); end if;   -- what the waiting row says already stays
  end if;
  o := q;
  if p ? 'quoted_on' then q.quoted_on := app.sourcing_day(p, 'quoted_on', 'The day of the quote'); end if;
  if p ? 'valid_until' then q.valid_until := app.sourcing_day(p, 'valid_until', 'The last day of the price'); end if;
  if p ? 'unit_price' then q.unit_price := round(app.sourcing_num(p, 'unit_price', 'The price'), 4); end if;
  if p ? 'moq' then
    v_n := app.sourcing_num(p, 'moq', 'The smallest order');
    if v_n is not null and (v_n <> trunc(v_n) or v_n not between 1 and 100000000) then raise exception 'The smallest order is a whole number above zero.' using errcode = 'P0001'; end if;
    q.moq := v_n;
  end if;
  q.currency := upper(app.sourcing_txt(p, 'currency', q.currency, 3));
  q.price_terms := app.sourcing_txt(p, 'price_terms', q.price_terms, 10);
  q.shipping := app.sourcing_txt(p, 'shipping', q.shipping, 500);
  q.lead_time := app.sourcing_txt(p, 'lead_time', q.lead_time, 200);
  q.samples := app.sourcing_txt(p, 'samples', q.samples, 500);
  q.link := app.sourcing_txt(p, 'link', q.link, 1000);
  q.notes := app.sourcing_txt(p, 'notes', q.notes, 2000);
  q.source_text := app.sourcing_txt(p, 'source_text', q.source_text, 20000);
  q.file_key := app.sourcing_txt(p, 'file_key', q.file_key, 200);
  if i.work then q.price_terms := case when q.unit_price is not null then 'all_in' end; q.moq := null; q.shipping := null; q.samples := null; end if;   -- a piece of work has one price, everything in it
  if jsonb_typeof(p -> 'asked') = 'array' then q.asked := array(select distinct x from jsonb_array_elements_text(p -> 'asked') x order by x); end if;
  q.asked := coalesce(q.asked, '{}');
  if not q.asked <@ array['unit_price', 'price_terms', 'moq', 'shipping', 'lead_time', 'samples'] then raise exception 'Say which answers you wait for.' using errcode = 'P0001'; end if;
  if q.unit_price is null then
    q.currency := null;
    if not 'unit_price' = any (q.asked) then raise exception 'Give the price, or mark that you asked for it and have no answer yet.' using errcode = 'P0001'; end if;
  elsif q.unit_price <= 0 or q.unit_price > 1000000000 then raise exception 'The price is above zero.' using errcode = 'P0001';
  elsif coalesce(q.currency, '') !~ '^[A-Z]{3}$' then raise exception 'Choose the currency the supplier quoted in.' using errcode = 'P0001';
  end if;
  if q.price_terms not in ('all_in', 'exw', 'fob', 'cif', 'ddp', 'other') then raise exception 'Choose what the price includes.' using errcode = 'P0001'; end if;
  if q.link !~* '^https?://' then raise exception 'The link starts with https://' using errcode = 'P0001'; end if;
  if q.quoted_on > (now() at time zone 'America/Toronto')::date then raise exception 'The day of the quote is in the future.' using errcode = 'P0001'; end if;
  if q.valid_until < q.quoted_on then raise exception 'The price ends before the day of the quote.' using errcode = 'P0001'; end if;
  if (o.file_key, o.source_text) is distinct from (q.file_key, q.source_text) and (o.file_key is not null or o.source_text is not null) then
    q.earlier := q.earlier || jsonb_build_object('file_key', o.file_key, 'source_text', o.source_text, 'at', now()); end if;
  if (o.unit_price, o.currency, o.price_terms, o.moq, o.file_key, o.source_text) is distinct from (q.unit_price, q.currency, q.price_terms, q.moq, q.file_key, q.source_text)
    or coalesce(q.valid_until, 'infinity') > coalesce(o.valid_until, 'infinity') then q.verified_at := null; q.verified_by := null; end if;
  if q.id is null then
    insert into app.sourcing_quote (item_id, supplier_id, quoted_on, valid_until, currency, unit_price, price_terms, moq, shipping, lead_time, samples, link, notes, asked, source_text, file_key, created_by)
      values (i.id, v_sup, q.quoted_on, q.valid_until, q.currency, q.unit_price, q.price_terms, q.moq, q.shipping, q.lead_time, q.samples, q.link, q.notes, q.asked, q.source_text, q.file_key, p_staff) returning * into q;
  else
    update app.sourcing_quote set quoted_on = q.quoted_on, valid_until = q.valid_until, currency = q.currency, unit_price = q.unit_price, price_terms = q.price_terms, moq = q.moq, shipping = q.shipping, lead_time = q.lead_time,
      samples = q.samples, link = q.link, notes = q.notes, asked = q.asked, source_text = q.source_text, file_key = q.file_key, earlier = q.earlier, verified_at = q.verified_at, verified_by = q.verified_by, updated_at = now() where id = q.id;
  end if;
  perform app.sourcing_said(case when q.unit_price is null then 'waits for a quote: ' when o.id is null or o.unit_price is null then 'added a quote: ' else 'changed a quote: ' end || i.title, i.id, p_staff);
  return jsonb_build_object('ok', true, 'id', q.id);
exception when unique_violation then raise exception 'That quote is already in the list.' using errcode = 'P0001';
end $$;

create function app.sourcing_quote_confirm(p jsonb, p_staff uuid) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare q app.sourcing_quote;
begin
  select * into q from app.sourcing_quote where id = app.sourcing_id(p, 'id') and set_aside_at is null for update;
  if q.id is null then raise exception 'That quote was not found.' using errcode = 'P0001'; end if;
  if q.unit_price is null then raise exception 'There is no price to confirm.' using errcode = 'P0001'; end if;
  -- the price the person saw: one changed meanwhile is looked at again
  if (app.sourcing_num(p, 'unit_price', 'The price'), p ->> 'currency', p ->> 'price_terms', app.sourcing_num(p, 'moq', 'The smallest order')) is distinct from (q.unit_price, q.currency, q.price_terms, q.moq::numeric) then
    raise exception 'The quote changed. Look at it again.' using errcode = 'P0001'; end if;
  update app.sourcing_quote set verified_at = coalesce(verified_at, now()), verified_by = coalesce(verified_by, p_staff), updated_at = now() where id = q.id;
  perform app.sourcing_said('confirmed a price: ' || (select title from app.sourcing_item where id = q.item_id), q.item_id, p_staff);
  return jsonb_build_object('ok', true, 'id', q.id);
end $$;

create function app.sourcing_quote_aside(p jsonb, p_staff uuid) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_item uuid; v_why text := app.sourcing_txt(p, 'why', null, 300);
begin
  if v_why is null then raise exception 'Say why it is set aside.' using errcode = 'P0001'; end if;
  update app.sourcing_quote set set_aside_at = now(), set_aside_by = p_staff, set_aside_why = v_why, updated_at = now() where id = app.sourcing_id(p, 'id') and set_aside_at is null returning item_id into v_item;
  if v_item is null then raise exception 'That quote was not found.' using errcode = 'P0001'; end if;
  perform app.sourcing_said('set a quote aside: ' || (select title from app.sourcing_item where id = v_item), v_item, p_staff);
  return jsonb_build_object('ok', true);
end $$;

-- every item with its quotes side by side, the ones with no price yet first; then the suppliers, the business's own among them
create function app.sourcing_board(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'title', i.title, 'work', i.work, 'requested', i.requested, 'spec', i.spec, 'quantity', i.quantity, 'closed', i.closed_at is not null, 'rev', extract(epoch from i.updated_at)::text, 'needs_quote', n.needs,
        'about', case when i.about_ref is not null then app.sourcing_about(i.about_kind, i.about_ref) end,
        'quotes', coalesce((select jsonb_agg(app.sourcing_quote_json(q) order by q.unit_price is null, q.currency, q.price_terms, q.unit_price, q.created_at) from app.sourcing_quote q where q.item_id = i.id and q.set_aside_at is null), '[]'))
        order by i.closed_at is not null, n.needs desc, i.closed_at desc, lower(i.title))
      from (select * from app.sourcing_item x where x.closed_at is null union all (select * from app.sourcing_item x where x.closed_at is not null order by x.closed_at desc limit 50)) i
      cross join lateral (select i.requested and i.closed_at is null and not exists (select 1 from app.sourcing_quote q where q.item_id = i.id and q.set_aside_at is null and q.unit_price is not null) needs) n), '[]'),
    'suppliers', coalesce((select jsonb_agg(s.j order by lower(s.j ->> 'name')) from (
        select to_jsonb(x) - array['created_by', 'created_at', 'updated_at'] || jsonb_build_object('rev', extract(epoch from x.updated_at)::text, 'quotes', (select count(*) from app.sourcing_quote q where q.supplier_id = x.id and q.set_aside_at is null)) j from app.sourcing_supplier x
        union all
        select jsonb_build_object('id', null, 'kind', k.kind, 'ref', k.ref, 'name', k.name, 'url', null, 'contact_name', k.contact_name, 'contact_email', k.contact_email, 'contact_phone', k.contact_phone, 'card', 'not_asked',
          'other_payment', null, 'next_action', null, 'next_action_on', null, 'notes', null, 'quotes', 0)
          from app.sourcing_known() k where not exists (select 1 from app.sourcing_supplier x where x.kind = k.kind and x.ref = k.ref)) s), '[]')) $$;

-- The one way in, from the business's staff door.
create function app.sourcing_door(p_name text, p jsonb, p_staff uuid, p_role text) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if app.sourcing_may(coalesce(p_role, '')) is not true then raise exception 'You do not have access to supplier quotes.' using errcode = '42501'; end if;
  p := coalesce(p, '{}');
  return case p_name when 'sourcing' then app.sourcing_board(p)
    when 'sourcing_file' then (select jsonb_build_object('key', q.file_key) from app.sourcing_quote q where q.id = app.sourcing_id(p, 'id') and q.file_key is not null)
    when 'sourcing_item_save' then app.sourcing_item_save(p, p_staff) when 'sourcing_supplier_save' then app.sourcing_supplier_save(p, p_staff)
    when 'sourcing_quote_save' then app.sourcing_quote_save(p, p_staff) when 'sourcing_quote_confirm' then app.sourcing_quote_confirm(p, p_staff)
    when 'sourcing_quote_aside' then app.sourcing_quote_aside(p, p_staff) end;
end $$;

do $$ declare f regprocedure; begin
  for f in select oid::regprocedure from pg_proc where pronamespace = 'app'::regnamespace and proname like 'sourcing\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
grant select, insert, update, delete on app.sourcing_supplier, app.sourcing_item, app.sourcing_quote to service_role;

-- ---- Ajar: the door (the name sourcing is taken by Rental businesses), and what is due
create function app.sourcing_due() returns table (what text, subject text, supplier_id uuid, supplier text, item text, words text, due date) language sql stable security definer set search_path = app, pg_temp as $$
  select 'step', 'quote-step:' || s.id || ':' || s.next_action_on, s.id, s.name, null::text, coalesce(s.next_action, 'Next step'), s.next_action_on from app.sourcing_supplier s where s.next_action_on <= app.toronto_today()
  union all
  select 'reply', 'quote-reply:' || q.id, s.id, s.name, i.title, 'No answer about ' || i.title, (q.created_at at time zone 'America/Toronto')::date + coalesce(app.setting_int('quote_reply_days'), 2)
    from app.sourcing_quote q join app.sourcing_supplier s on s.id = q.supplier_id join app.sourcing_item i on i.id = q.item_id and i.closed_at is null
   where q.unit_price is null and q.set_aside_at is null and (q.created_at at time zone 'America/Toronto')::date + coalesce(app.setting_int('quote_reply_days'), 2) <= app.toronto_today() $$;
-- one To do each time something is due, closed by itself when it no longer is
create function app.sourcing_remind() returns integer language plpgsql security definer set search_path = app, pg_temp as $$
declare n integer;
begin
  update app.todo set done_at = now() where source = 'supplier_quotes' and done_at is null and subject not in (select d.subject from app.sourcing_due() d);
  insert into app.todo (title, priority, source, kind, role, url, subject, due)
    select left(d.supplier || ': ' || d.words, 200), 2, 'supplier_quotes', 'supplier_quotes', 'support', '/staff/supplier-quotes?on=' || d.supplier_id, d.subject, d.due from app.sourcing_due() d where not exists (select 1 from app.todo t where t.subject = d.subject)
    on conflict (subject) where done_at is null do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
insert into app.todo_rule (src, role, url) values ('supplier_quotes', 'support', '/staff/supplier-quotes');
create function app.d_quotes_board(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select app.sourcing_door('sourcing', p, app.me(), current_setting('app.staff_role', true)) || jsonb_build_object('due', (select coalesce(jsonb_agg(jsonb_build_object('what', d.what, 'id', d.supplier_id, 'supplier', d.supplier, 'words', d.words, 'due', d.due) order by d.due), '[]') from app.sourcing_due() d)) $$;
do $$ declare n text; begin
  foreach n in array array['sourcing_file', 'sourcing_item_save', 'sourcing_supplier_save', 'sourcing_quote_save', 'sourcing_quote_confirm', 'sourcing_quote_aside'] loop
    execute format('create function app.%I(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $f$ select app.sourcing_door(%L, p, app.me(), current_setting(''app.staff_role'', true)) $f$', 'd_' || n, n);
    insert into app.door_allow (call, name) values (case n when 'sourcing_file' then 'staff_read' else 'staff_do' end, n);
    insert into app.door_role (name, roles) values (n, '{support,marketing}');
    insert into app.door_area (name, area) values (n, 'listings');
  end loop;
end $$;
insert into app.door_allow (call, name) values ('staff_read', 'quotes_board');
insert into app.door_role (name, roles) values ('quotes_board', '{support,marketing}');
insert into app.door_area (name, area) values ('quotes_board', 'listings');

-- ======== 7. Once an hour: what is due, and two reminders that are off until an Admin turns them on
insert into app.push_code (code, topic, urgent, why) values
  ('account_email_confirm', null, false, 'a link for the inbox of the new address only'), ('account_email_changed', 'account', true, null), ('account_joined', 'account', true, null),
  ('lister_document_approved', 'account', false, null), ('lister_document_returned', 'account', true, null), ('lister_document_expiring', 'account', false, null), ('lister_terms_reminder', 'account', false, null);
create function app.people_rounds(p_now timestamptz default now()) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_n jsonb := '[]'; r record; v_hour integer := extract(hour from p_now at time zone 'America/Toronto'); v_day date := (p_now at time zone 'America/Toronto')::date; v_every integer := greatest(coalesce(app.setting_int('lister_terms_remind_days'), 7), 1);
begin
  perform pg_advisory_xact_lock(hashtextextended('app.people_rounds', 0));
  perform app.sourcing_remind();
  if v_hour not between 9 and 19 then return v_n; end if;
  if app.setting_bool('lister_document_reminders') then
    -- a newer good document of the same kind ends the reminder
    for r in select d.id, d.kind, d.expires_on, a.email, a.name, d.expires_on < v_day as over from app.lister_document d join app.account a on a.id = d.account_id
              where d.status = 'approved' and d.expires_on between v_day - 14 and v_day + coalesce(app.setting_int('lister_document_days'), 30) and a.suspended_at is null and a.deleted_at is null and a.person_only_at is null
                and not exists (select 1 from app.lister_document x where x.account_id = d.account_id and x.kind = d.kind and x.id <> d.id and (x.status = 'sent' or x.status = 'approved' and (x.expires_on is null or x.expires_on > d.expires_on))) loop
      continue when not app.notice_first('lister_document_expiring', r.id || case when r.over then ':over' else ':soon' end, r.email, p_now);
      v_n := v_n || jsonb_build_object('code', 'lister_document_expiring', 'to', jsonb_build_array(r.email), 'data', jsonb_build_object('first', app.first_name(r.name), 'kind', r.kind, 'until', r.expires_on, 'over', r.over));
    end loop;
  end if;
  if app.setting_bool('lister_terms_on') and app.setting_bool('lister_terms_reminders') then
    for r in select a.id, a.email, a.name, t.v from app.account a cross join lateral (select app.program_terms_of(a.id) as v) t
              where a.lister_status = 'approved' and a.suspended_at is null and a.deleted_at is null and a.person_only_at is null and a.email_verified_at is not null and split_part(a.email, '@', 2) <> 'sourced.ajar.rent' and (t.v ->> 'asked')::boolean
                and (select count(*) < 3 and coalesce(max((z.at at time zone 'America/Toronto')::date), '-infinity') <= v_day - v_every from app.notice_once z where z.code = 'lister_terms_reminder' and z.key like a.id || ':' || (t.v ->> 'version') || ':%') order by a.id limit 100 loop
      continue when not app.notice_first('lister_terms_reminder', r.id || ':' || (r.v ->> 'version') || ':' || v_day, r.email, p_now);
      v_n := v_n || jsonb_build_object('code', 'lister_terms_reminder', 'to', jsonb_build_array(r.email), 'data', jsonb_build_object('first', app.first_name(r.name), 'again', r.v ->> 'state' = 'again'));
    end loop;
  end if;
  return v_n;
end $$;
create function app.api_people_rounds(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$ select jsonb_build_object('notices', app.people_rounds()) $$;
insert into app.api_allow (name) values ('people_rounds');

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname in ('mask_phone_text', 'mask_phones', 'phone_full', 'phones_seen', 'phone_may', 'phone_find', 'd_phone_show', 'view_as_guard', 'account_email_one', 'account_main_email', 'account_join_stops', 'account_join_counts', 'account_soft_refs', 'account_join', 'account_all',
      'api_emails', 'api_email_ask', 'email_link_of', 'api_email_look', 'api_email_use', 'api_email_remove', 'd_account_join_look', 'd_account_join', 'lister_document_json', 'api_lister_document_add', 'api_lister_documents', 'api_lister_document_file', 'api_lister_document_withdraw', 'api_lister_document_purge',
      'd_lister_documents', 'd_lister_document_file', 'd_lister_document_decide', 'program_terms_of', 'api_program_terms', 'program_terms_fields', 'api_program_terms_begin', 'd_program_terms', 'd_program_terms_publish', 'sourcing_may', 'sourcing_known', 'sourcing_about', 'sourcing_said', 'sourcing_due', 'sourcing_remind', 'd_quotes_board',
      'd_sourcing_file', 'd_sourcing_item_save', 'd_sourcing_supplier_save', 'd_sourcing_quote_save', 'd_sourcing_quote_confirm', 'd_sourcing_quote_aside', 'people_rounds', 'api_people_rounds') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

update app.schema_marker set version = 291, applied_at = now();
