-- 0238 REQ-051: long looks and unsent requests are leads, and a claimed business hears of them, never of who (kit supplier-leads).
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ===== 1. what the kit asks of Ajar: the item a page shows. A query string or a trailing slash does not change it. =====
create function app.biz_about(p_about text) returns table (business_id uuid, item_id uuid, item text) language sql stable security definer set search_path = app, pg_temp as $$
  with p as (select rtrim(split_part(split_part(coalesce(p_about, ''), '?', 1), '#', 1), '/') as path)
  select b.id, i.id, i.title from p join app.source_item i on p.path = '/ask/' || i.id::text join app.source_business b on b.id = i.business_id where b.opted_out_at is null
  union all
  select (select s.id from app.source_business s where s.account_id = l.account_id and s.claimed_at is not null and s.opted_out_at is null order by s.claimed_at limit 1), l.id, l.title
    from p join app.listing l on p.path = '/listing/' || l.slug where l.status = 'published' $$;

-- whether this account runs the business: its own forms and looks are not interest
create function app.biz_own(p_business uuid, p_account uuid) returns boolean language sql stable security definer set search_path = app, pg_temp as $$
  select exists (select 1 from app.source_business s where s.id = p_business and s.account_id = p_account) $$;

-- ===== 2. the kit's part, as kit 0.108.2 ships it (packages/kit/src/sql/supplier-leads.sql.tmpl) =====
-- Kit supplier leads: a business we list hears that somebody is interested in its item, never who. Requests go through our own
-- site, so nothing here carries a name, an email address, a phone number or an account id.
-- Apply after leads.sql.tmpl. Placeholder: ajar\.rent, this site's host as a regular expression (boook\.ca): links to it stay.
-- The brand writes BEFORE this file:
--   app.biz_about(p_about text) returns table (business_id uuid, item_id uuid, item text)
--       the item a page path shows: no row when the page shows none; business_id null for an item of our own.
--   app.biz_own(p_business uuid, p_account uuid) returns boolean
--       whether this account runs the business: its own forms and looks are not interest.
-- Needs sql/patch-fn.sql.tmpl in the same migration.
-- What a business can read never follows from a contact somebody typed: a person is their signed-in account, else their browser.
-- So typing another person's address into a form shows the business nothing about that person.
-- and teaches app.lead_open the form 'long_look' (a person looked for a while and typed nothing).
-- The brand calls app.biz_forget when it erases a person, app.biz_lead_add when a request is sent, app.mask_contact on every text one side writes for the other, and
-- app.biz_lead_due from a job; whether and how a business is emailed is the brand's own rule.

-- ---------------------------------------------------------------- contact details never pass between the two sides
create or replace function app.mask_contact(p text) returns text language plpgsql immutable set search_path to 'app', 'pg_temp' as $$
declare t text := translate(regexp_replace(coalesce(p, ''), '[\u00AD\u200B-\u200F\u2060\uFEFF]', '', 'g'), '０１２３４５６７８９＠．٠١٢٣٤٥٦٧٨٩', '0123456789@.0123456789');
  d constant text := '(\d|zero|one|two|three|four|five|six|seven|eight|nine|oh)';
begin
  -- dates are not phone numbers: they step aside while the numbers are looked for
  t := regexp_replace(t, '\m(20\d\d)-(\d\d)-(\d\d)\M', E'\\1\x01\\2\x01\\3', 'g');
  t := regexp_replace(t, '[a-z0-9._%+-]+\s*(@|[(\[]\s*at\s*[)\]])\s*[a-z0-9-]+(\s*(\.|[(\[]\s*dot\s*[)\]]|\s+dot\s+)\s*[a-z0-9-]+)*(\s*(\.|[(\[]\s*dot\s*[)\]]|\s+dot\s+)\s*[a-z]{2,})', '[hidden]', 'gi');
  t := regexp_replace(t, '[a-z0-9._%+-]+\s+at\s+[a-z0-9-]+(\s+dot\s+[a-z0-9-]+)+', '[hidden]', 'gi');
  t := regexp_replace(t, '(https?://|\mwww\.)(?!(www\.)?ajar\.rent\M)[^\s<>"]+', '[hidden]', 'gi');
  t := regexp_replace(t, '\m[a-z0-9-]+(\.[a-z0-9-]+)*\.(com|ca|co|ly|net|org|io|me|biz|info|app|shop|store|link|xyz)\M(/[^\s<>"]*)?', '[hidden]', 'gi');
  t := regexp_replace(t, '\m[a-z0-9-]+\s+dot\s+(com|ca|net|org)\M', '[hidden]', 'gi');
  t := regexp_replace(t, '[a-z0-9._%+-]+\s*(@|[(\[]\s*at\s*[)\]])\s*(gmail|hotmail|outlook|yahoo|icloud|live)\M([.,]\s*[a-z]{2,4})?', '[hidden]', 'gi');
  t := regexp_replace(t, '(^|[\s:(])@[a-z0-9_.]{3,}', '\1[hidden]', 'gi');
  t := regexp_replace(t, '(\+?' || d || '[\s().,/_-]{0,5}){9,}' || d, '[hidden]', 'gi');
  return translate(t, E'\x01', '-');
end $$;

-- ---------------------------------------------------------------- what a business may hear
create table app.biz_lead (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid,                -- null: an item of our own, kept only so one person is counted once
  item_id     uuid not null,
  item        text not null,
  stage       text not null check (stage in ('request', 'unfinished', 'look')),
  -- fingerprints of the person's address and number, so one person is one lead however they are known; never handed out
  email_key   text,
  phone_key   text,
  from_date   date,
  to_date     date,
  quantity    integer,
  needs       text,
  at          timestamptz not null default now(),
  told_at     timestamptz,
  check (email_key is not null or phone_key is not null)
);
create index biz_lead_business on app.biz_lead (business_id, at desc);
create index biz_lead_item on app.biz_lead (item_id);
create index biz_lead_email on app.biz_lead (email_key);
create index biz_lead_phone on app.biz_lead (phone_key);
create index biz_lead_untold on app.biz_lead (business_id) where told_at is null;
-- when each business was last emailed: kept apart, so a row that goes away never earns a second email the same day
create table app.biz_told (business_id uuid primary key, at timestamptz not null);
alter table app.biz_lead enable row level security;
alter table app.biz_told enable row level security;
revoke all on app.biz_lead, app.biz_told from public, anon, authenticated;
grant select on app.biz_lead, app.biz_told to service_role;

create function app.biz_email_key(p text) returns text language sql immutable set search_path = app, pg_temp as $$
  select encode(sha256(convert_to(nullif(lower(btrim(p)), ''), 'UTF8')), 'hex') $$;
create function app.biz_phone_key(p text) returns text language sql immutable set search_path = app, pg_temp as $$
  select encode(sha256(convert_to(nullif(right(regexp_replace(coalesce(p, ''), '\D', '', 'g'), 10), ''), 'UTF8')), 'hex') $$;

-- p: business_id (null: our own item), item_id, item, stage, email, phone, from, to, quantity, needs. True when it is new. Interest
-- after a request is not told again. A request removes nothing: its address is typed, and anyone can type another person's.
create function app.biz_lead_add(p jsonb) returns boolean language plpgsql security definer set search_path = app, pg_temp as $$
declare v_item uuid := (p ->> 'item_id')::uuid; v_stage text := p ->> 'stage'; e text := app.biz_email_key(p ->> 'email'); f text := app.biz_phone_key(p ->> 'phone'); v_old text[];
begin
  if v_item is null or (e is null and f is null) then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended('app.biz_lead:' || v_item, 0));
  select array_agg(stage) into v_old from app.biz_lead where item_id = v_item and (email_key = e or phone_key = f);
  if v_stage <> 'request' and (v_old && array['request'] or v_old && array[v_stage] or (v_stage = 'look' and v_old && array['unfinished'])) then return false; end if;
  if v_stage = 'unfinished' then delete from app.biz_lead where item_id = v_item and email_key = e and stage = 'look'; end if;
  insert into app.biz_lead (business_id, item_id, item, stage, email_key, phone_key, from_date, to_date, quantity, needs)
    values ((p ->> 'business_id')::uuid, v_item, left(app.mask_contact(p ->> 'item'), 200), v_stage, e, f,
      nullif(p ->> 'from', '')::date, nullif(p ->> 'to', '')::date, (p ->> 'quantity')::integer, nullif(left(app.mask_contact(btrim(p ->> 'needs')), 2000), ''));
  return true;
end $$;

-- the business's own list: interest that did not become a request (requests have their own list in the brand). An unsent form shows
-- after half an hour, so one that is being filled in is never listed.
create function app.biz_leads(p_business uuid) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'item', x.item, 'stage', x.stage, 'from', x.from_date, 'to', x.to_date, 'quantity', x.quantity, 'needs', x.needs, 'at', x.at) order by x.at desc), '[]'::jsonb)
    from (select * from app.biz_lead where business_id = p_business and stage <> 'request' and (stage <> 'unfinished' or at < now() - interval '30 minutes') order by at desc limit 100) x $$;

-- businesses with news, each at most once a day; what is older than half a year goes. A brand whose email cannot be queued calls
-- app.biz_lead_undo, and the news comes again.
create function app.biz_lead_due(p_limit integer default 50) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v jsonb;
begin
  delete from app.biz_lead where at < now() - interval '180 days';
  with due as (
    select business_id from app.biz_lead x where x.business_id is not null and x.told_at is null and x.stage <> 'request' and x.at < now() - case when x.stage = 'unfinished' then interval '30 minutes' else interval '10 minutes' end
      and not exists (select 1 from app.biz_told t where t.business_id = x.business_id and t.at > now() - interval '1 day')
    group by business_id order by min(x.at) limit p_limit
  ), stamped as (
    insert into app.biz_told (business_id, at) select business_id, now() from due on conflict (business_id) do update set at = excluded.at returning business_id
  ), told as (
    update app.biz_lead l set told_at = now() from stamped s where l.business_id = s.business_id and l.told_at is null and l.stage <> 'request' and (l.stage <> 'unfinished' or l.at < now() - interval '30 minutes') returning l.business_id, l.item
  )
  select coalesce(jsonb_agg(jsonb_build_object('business_id', business_id, 'n', n, 'items', items)), '[]'::jsonb) into v
    from (select business_id, count(*) n, jsonb_agg(distinct item) items from told group by business_id) t;
  return v;
end $$;
create function app.biz_lead_undo(p_business uuid) returns void language sql security definer set search_path = app, pg_temp as $$
  update app.biz_lead set told_at = null where business_id = p_business and told_at = (select at from app.biz_told where business_id = p_business);
  delete from app.biz_told where business_id = p_business $$;
-- who a person is to a business: the signed-in account's address, else the browser. Never a typed address.
create function app.biz_key(p_account uuid, p_browser uuid) returns text language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(nullif(lower(app.lead_account(p_account) ->> 'email'), ''), 'guest:' || p_browser) $$;
-- a person who is erased is no longer anybody's news
create function app.biz_forget(p_email text, p_phone text) returns void language sql security definer set search_path = app, pg_temp as $$
  delete from app.biz_lead where email_key = app.biz_email_key(p_email) or phone_key = app.biz_phone_key(p_phone) $$;

-- ---------------------------------------------------------------- a form about an item was typed and not sent
create function app.biz_lead_unsent() returns trigger language plpgsql set search_path = app, pg_temp as $$
declare b record;
begin
  -- never in the way of the team's own lead
  begin
    select * into b from app.biz_about(new.about);
    if found and not coalesce(app.biz_own(b.business_id, new.account_id), false) then
      perform app.biz_lead_add(jsonb_build_object('business_id', b.business_id, 'item_id', b.item_id, 'item', b.item, 'stage', 'unfinished', 'email', app.biz_key(new.account_id, new.browser)));
      -- the half hour runs from the last thing typed
      update app.biz_lead set at = now() where item_id = b.item_id and stage = 'unfinished' and told_at is null and email_key = app.biz_email_key(app.biz_key(new.account_id, new.browser));
    end if;
  exception when others then raise warning 'biz_lead_unsent: not told (%)', sqlstate;
  end;
  return new;
end $$;
-- as it is typed, and not when the team's lead is made: whether that happens depends on the address typed
create trigger biz_lead_unsent after insert or update of about, account_id, typed_at on app.lead_capture for each row
  when (new.sent_at is null) execute function app.biz_lead_unsent();
-- the form went through (lead_form_done): it is not unfinished, and the look before it is not news either
create function app.biz_form_done(p_account uuid, p_browser uuid, p_about text) returns void language sql security definer set search_path = app, pg_temp as $$
  delete from app.biz_lead where stage <> 'request' and item_id in (select item_id from app.biz_about(p_about))
     and email_key in (app.biz_email_key(app.biz_key(p_account, p_browser)), app.biz_email_key('guest:' || p_browser)) $$;
-- what was typed is taken back or grows old: the unsent form goes with it, and a browser with nothing left is forgotten
create function app.biz_capture_gone() returns trigger language plpgsql set search_path = app, pg_temp as $$
begin
  if old.sent_at is null and not exists (select 1 from app.lead_capture where browser = old.browser and sent_at is null and about = old.about) then
    perform app.biz_form_done(old.account_id, old.browser, old.about);
  end if;
  if not exists (select 1 from app.lead_capture where browser = old.browser) then
    delete from app.biz_lead where email_key = app.biz_email_key('guest:' || old.browser) and stage <> 'request';
  end if;
  return old;
end $$;
create trigger biz_capture_gone after delete on app.lead_capture for each row execute function app.biz_capture_gone();
select pg_temp.patch_fn('app.lead_form_done(jsonb)'::regprocedure, $o$sent_at is null returning * into c;$o$,
  $n$sent_at is null returning * into c;
  if c.id is not null then perform app.biz_form_done(c.account_id, c.browser, c.about); end if;$n$);
-- a visitor who chose the least is forgotten, forms sent before or not
select pg_temp.patch_fn('app.lead_forget(jsonb)'::regprocedure, $o$  return jsonb_build_object('ok', true);$o$,
  $n$  delete from app.biz_lead where email_key = app.biz_email_key('guest:' || v_browser) and stage <> 'request';
  return jsonb_build_object('ok', true);$n$);

-- ---------------------------------------------------------------- somebody we know looked at one item for a while
-- p: browser, account_id, about (the page), visitor. Known: signed in, or this browser left a contact before. Nobody else is a
-- lead: there is no way to reach them. One lead per person and item.
create function app.lead_look(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare b record; v jsonb := '{}'; v_account uuid := nullif(p ->> 'account_id', '')::uuid; v_browser uuid := (p ->> 'browser')::uuid; v_key text; v_name text; v_email text; v_phone text; v_lead jsonb; v_who app.lead_who; v_no jsonb := jsonb_build_object('ok', false);
begin
  if app.lead_opt('capture_on') is distinct from 1 then return v_no; end if;
  select * into b from app.biz_about(p ->> 'about');
  if not found then return v_no; end if;
  if v_account is not null then v := coalesce(app.lead_account(v_account), '{}'); end if;
  v_name := v ->> 'name'; v_email := lower(nullif(v ->> 'email', '')); v_phone := nullif(v ->> 'phone', '');
  v_key := app.biz_key(v_account, v_browser);
  if coalesce(app.biz_own(b.business_id, v_account), false) then return v_no; end if;
  if v_email is null and v_phone is null then
    v_account := null;
    select x.name, x.email, x.phone into v_name, v_email, v_phone from app.lead_capture x where x.browser = v_browser and x.typed_at > now() - interval '90 days' order by x.typed_at desc limit 1;
  end if;
  if v_email is null and v_phone is null then return v_no; end if;
  -- counted before the limits, so a repeat look spends none of them
  if exists (select 1 from app.biz_lead x where x.item_id = b.item_id and x.email_key = app.biz_email_key(v_key)) then return v_no; end if;
  -- the browser mark is the visitor's to choose: the address it comes from has its own limit
  if not (app.rate_check('lead-look:' || v_browser, 20, '1 day') and app.rate_check('lead-look-from:' || coalesce(p ->> 'visitor', ''), 20, '1 day') and app.rate_check('lead-look', 300, '1 day')) then return v_no; end if;
  if not app.biz_lead_add(jsonb_build_object('business_id', b.business_id, 'item_id', b.item_id, 'item', b.item, 'stage', 'look', 'email', v_key)) then return v_no; end if;
  -- the business has its news; whether our team gets a lead depends on the contact, and the business never sees which
  v_who := row(v_name, v_email, v_phone, v_account, 'long_look', now() - interval '30 days')::app.lead_who;
  if app.lead_quiet(v_who) or app.lead_sent_since(v_who) then return v_no; end if;
  v_lead := app.lead_open(jsonb_build_object('name', v_name, 'email', v_email, 'phone', v_phone, 'source', 'unfinished_form', 'form', 'long_look', 'about', p ->> 'about', 'visitor', p ->> 'visitor', 'account_id', v_account));
  if (v_lead ->> 'new')::boolean then update app.lead set follow_up_at = now() + make_interval(mins => app.lead_opt('follow_minutes')) where id = (v_lead ->> 'id')::uuid; end if;
  return jsonb_build_object('ok', true) || v_lead;
end $$;

do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname in ('mask_contact', 'biz_email_key', 'biz_phone_key', 'biz_lead_add', 'biz_leads', 'biz_lead_due', 'biz_lead_undo', 'biz_forget', 'biz_capture_gone', 'biz_lead_unsent', 'biz_key', 'biz_form_done', 'biz_own', 'lead_look', 'biz_about') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- ===== 3. Ajar's wiring =====
select pg_temp.patch_fn('app.lead_open(jsonb)'::regprocedure, $o$else 'Started a form and did not send it' end$o$,
  $n$when p ->> 'form' = 'long_look' then 'Looked at an item for a while' else 'Started a form and did not send it' end$n$);
-- a lister who looks at their own listing is no lead; the listing may have no business behind it, so the kit cannot tell
create function app.api_lead_look(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  select case when exists (select 1 from app.biz_about(p ->> 'about') b join app.listing l on l.id = b.item_id where l.account_id = nullif(p ->> 'account_id', '')::uuid)
    then jsonb_build_object('ok', false) else app.lead_look(p) end $$;

-- a sent request ends the person's earlier interest in the item, and later looks are not told again
create function app.biz_lead_asked() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
declare a app.account; v_item uuid; v_business uuid; v_title text;
begin
 begin
  select * into a from app.account where id = new.renter_id;
  if tg_table_name = 'item_ask' then
    select i.id, i.business_id, i.title into v_item, v_business, v_title from app.source_item i where i.id = new.item_id;
  else
    select l.id, (select s.id from app.source_business s where s.account_id = l.account_id and s.claimed_at is not null limit 1), l.title into v_item, v_business, v_title from app.listing l where l.id = new.listing_id;
  end if;
  if v_item is not null then
    -- the renter is signed in, so this address is their own; a browser's rows go when its form is sent (app.biz_form_done)
    delete from app.biz_lead where item_id = v_item and stage <> 'request' and email_key = app.biz_email_key(a.email::text);
    perform app.biz_lead_add(jsonb_build_object('business_id', v_business, 'item_id', v_item, 'item', v_title, 'stage', 'request', 'email', a.email));
  end if;
 exception when others then raise warning 'biz_lead_asked: not noted (%)', sqlstate;
 end;
  return null;
end $$;
-- item_ask_create writes the phone number right after the row
create trigger biz_lead_asked after update of renter_phone on app.item_ask for each row when (new.renter_phone is not null and new.hop = 0) execute function app.biz_lead_asked();
create trigger biz_lead_asked after insert on app.rent_request for each row execute function app.biz_lead_asked();

select pg_temp.patch_fn('app.account_erase(uuid)'::regprocedure, $o$  delete from app.lead l using app.account a where a.id = p_account and l.source in ('unfinished_form', 'phone_box')$o$,
  $n$  perform app.biz_forget(email, phone) from app.account where id = p_account;
  delete from app.lead l using app.account a where a.id = p_account and l.source in ('unfinished_form', 'phone_box')$n$);

-- the business's own page lists the interest: the item, the kind and the time, nothing about the person
select pg_temp.patch_fn('app.leads_mine(jsonb)'::regprocedure, $o$    'from_me', coalesce($o$,
  $n$    'interest', coalesce((select jsonb_agg(x order by x ->> 'at' desc) from app.source_business s cross join lateral jsonb_array_elements(app.biz_leads(s.id)) x where s.account_id = app.uuid_of(p, 'account_id') and s.claimed_at is not null), '[]'::jsonb),
    'from_me', coalesce($n$);

-- at most one email a day, only to a business that claimed its page (a shop that has not joined gets nothing from us)
create function app.api_lead_interest_due(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare r record; o app.account; v jsonb := '[]';
begin
  for r in select (d ->> 'business_id')::uuid as business_id, (d ->> 'n')::integer as n, d -> 'items' as items from jsonb_array_elements(app.biz_lead_due(50)) d loop
    select a.* into o from app.source_business s join app.account a on a.id = s.account_id
     where s.id = r.business_id and s.claimed_at is not null and s.opted_out_at is null and a.suspended_at is null and a.deleted_at is null and not app.is_placeholder_email(a.email);
    if not found then continue; end if;
    insert into app.account_update (account_id, code, title, body, url) values (o.id, 'lister_interest', 'New interest in your items',
      left((select string_agg(x, ', ') from jsonb_array_elements_text(r.items) x), 400), '/account/leads');
    v := v || jsonb_build_array(jsonb_build_object('code', 'lister_interest', 'to', jsonb_build_array(o.email),
      'data', jsonb_build_object('role', 'lister', 'first', app.first_name(o.name), 'count', r.n, 'items', r.items)));
  end loop;
  return jsonb_build_object('notices', v);
end $$;
insert into app.push_code (code, topic, urgent, why) values ('lister_interest', 'requests', false, null);
insert into app.api_allow (name) values ('lead_look'), ('lead_interest_due');

do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname in ('api_lead_look', 'biz_lead_asked', 'api_lead_interest_due') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

update app.schema_marker set version = 238, applied_at = now();
