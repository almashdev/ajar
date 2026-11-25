-- 0081: the investor portal (kit sql/investor-portal.sql.tmpl; ported from carmacars supabase/migrations/4300_r50_investor_library.sql and 4301_r50_investor_library_notices.sql, docs/changes/0081_investor_portal.md).
-- Investor portal (kit investor/; reference platform release 50, 4300 and 4301). After platform.sql.tmpl.
--   investors        app.investor: the people an Admin lets into the portal (active, paused or ended)
--   sign-in          one-time links by email (30 minutes, used once) and sessions (14 days); the browser keeps only a
--                    random token, the database keeps its SHA-256, so a leaked database row signs nobody in
--   library          sections (business plan, financial forecast, pitch deck, feature decks, any an Admin adds), items
--                    and their versions: a replacement is a new version, never an overwrite. A PDF is kept in the row
--                    (at most 20 MB; private, backed up with the database, never in a public bucket); a deck may be an
--                    https link instead. Investors see the latest version; Admins see every version
--   notices          one portal notice per investor per version (the email is rendered by the server in the business's
--                    branding and queued through app.investor_mail_put)
-- One entry, the server only: app.investor(p_name, p). The server passes the staff id of the verified staff session
-- (`staff`) or the SHA-256 of the investor's session cookie (`session`), never anything the browser chose.
-- Replace app.staff (id uuid), s.active and (s.owner or s.role = 'admin') (conditions on alias s). A business whose
-- outbox is not app.notification_outbox replaces app.investor_mail_put (and one with its own audit writer app.investor_audit); one with its own investors table replaces
-- app.investor_by_session and app.investor_active_list (their contracts are in the comments above them).

create table app.investor (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (char_length(btrim(name)) between 2 and 120),
  email        text not null check (email ~ '^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$' and char_length(email) <= 254),
  status       text not null default 'active' check (status in ('active', 'paused', 'ended')),
  note         text check (char_length(note) <= 500),
  created_by   uuid references app.staff (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  last_seen_at timestamptz
);
create unique index investor_email_key on app.investor (lower(email));
create index investor_created_by_idx on app.investor (created_by) where created_by is not null;

create table app.investor_link (
  token_sha256 text primary key check (token_sha256 ~ '^[0-9a-f]{64}$'),
  investor_id  uuid not null references app.investor (id) on delete cascade,
  expires_at   timestamptz not null,
  used_at      timestamptz,
  created_at   timestamptz not null default now()
);
create index investor_link_investor_idx on app.investor_link (investor_id);

create table app.investor_session (
  token_sha256 text primary key check (token_sha256 ~ '^[0-9a-f]{64}$'),
  investor_id  uuid not null references app.investor (id) on delete cascade,
  expires_at   timestamptz not null,
  ended_at     timestamptz,
  created_at   timestamptz not null default now()
);
create index investor_session_investor_idx on app.investor_session (investor_id);

create table app.investor_library_kind (
  key         text primary key check (key ~ '^[a-z][a-z0-9_]{1,39}$'),
  label       text not null check (char_length(label) between 2 and 60),
  sort_order  integer not null default 100,
  created_by  uuid references app.staff (id) on delete set null,
  created_at  timestamptz not null default now()
);
create index investor_library_kind_created_by_idx on app.investor_library_kind (created_by) where created_by is not null;
insert into app.investor_library_kind (key, label, sort_order) values
  ('business_plan', 'Business plan', 10), ('financial_forecast', 'Financial forecast', 20),
  ('pitch_deck', 'Pitch deck', 30), ('feature_decks', 'Feature decks', 40);

create table app.investor_library_item (
  id              uuid primary key default gen_random_uuid(),
  kind            text not null references app.investor_library_kind (key) on update cascade,
  title           text not null check (char_length(btrim(title)) between 3 and 120),
  sort_order      integer not null default 100,
  current_version integer not null default 0 check (current_version >= 0),
  archived_at     timestamptz,
  created_by      uuid references app.staff (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index investor_library_item_kind_idx on app.investor_library_item (kind, sort_order);
create index investor_library_item_created_by_idx on app.investor_library_item (created_by) where created_by is not null;

create table app.investor_library_version (
  id           uuid primary key default gen_random_uuid(),
  item_id      uuid not null references app.investor_library_item (id) on delete cascade,
  version      integer not null check (version >= 1),
  file_kind    text not null check (file_kind in ('pdf', 'link')),
  bytes        bytea,
  size_bytes   integer check (size_bytes between 1 and 20971520),
  sha256       text check (sha256 ~ '^[0-9a-f]{64}$'),
  link_url     text check (link_url ~ '^https://[^\s<>"]{3,}$' and char_length(link_url) <= 500),
  note         text check (char_length(note) <= 500),
  uploaded_by  uuid references app.staff (id) on delete set null,
  created_at   timestamptz not null default now(),
  unique (item_id, version),
  check ((file_kind = 'pdf' and bytes is not null and size_bytes is not null and sha256 is not null and link_url is null)
      or (file_kind = 'link' and link_url is not null and bytes is null))
);
create index investor_library_version_uploaded_by_idx on app.investor_library_version (uploaded_by) where uploaded_by is not null;

create table app.investor_notice (
  id          uuid primary key default gen_random_uuid(),
  investor_id uuid not null references app.investor (id) on delete cascade,
  item_id     uuid not null references app.investor_library_item (id) on delete cascade,
  version     integer not null,
  title       text not null,
  created_at  timestamptz not null default now(),
  read_at     timestamptz,
  unique (investor_id, item_id, version)
);
create index investor_notice_item_idx on app.investor_notice (item_id);

alter table app.investor enable row level security;
alter table app.investor_link enable row level security;
alter table app.investor_session enable row level security;
alter table app.investor_library_kind enable row level security;
alter table app.investor_library_item enable row level security;
alter table app.investor_library_version enable row level security;
alter table app.investor_notice enable row level security;
revoke all on app.investor, app.investor_link, app.investor_session, app.investor_library_kind, app.investor_library_item,
  app.investor_library_version, app.investor_notice from public, anon, authenticated;

-- ------------------------------------------------------------------ who is asking
create function app.investor_assert_admin(p_staff uuid) returns void
language plpgsql stable security definer set search_path = app, public, pg_temp as $$
begin
  if p_staff is null or not exists (select 1 from app.staff s where s.id = p_staff and s.active and coalesce((s.owner or s.role = 'admin'), false)) then
    raise exception 'Only an Admin can manage investors.' using errcode = '42501';
  end if;
end $$;

-- The investor a session cookie belongs to (its SHA-256), or no row: the session is unknown, ended or expired, or the
-- investor is not active. Contract for a business that replaces it: returns (id uuid, name text, email text).
create function app.investor_by_session(p_session text) returns table (id uuid, name text, email text)
language plpgsql security definer set search_path = app, public, pg_temp as $$
begin
  return query
    select i.id, i.name, i.email from app.investor_session x join app.investor i on i.id = x.investor_id
     where x.token_sha256 = p_session and x.ended_at is null and x.expires_at > now() and i.status = 'active';
  update app.investor i set last_seen_at = now()
   where i.id = (select x.investor_id from app.investor_session x where x.token_sha256 = p_session)
     and (i.last_seen_at is null or i.last_seen_at < now() - interval '5 minutes');
end $$;

-- Every investor who is told about a new document. Contract: returns (id uuid, name text, email text).
create function app.investor_active_list() returns table (id uuid, name text, email text)
language sql stable security definer set search_path = app, public, pg_temp as $$
  select i.id, i.name, i.email from app.investor i where i.status = 'active' order by i.created_at
$$;

-- An email the server rendered in the business's branding, queued for the minute tick.
create function app.investor_mail_put(p_to text, p_subject text, p_html text, p_text text) returns void
language plpgsql security definer set search_path = app, public, pg_temp as $$
begin
  insert into app.notification_outbox (to_address, subject, html, body_text, category, template)
  values (p_to, left(p_subject, 200), p_html, p_text, 'account', 'investor');
end $$;

-- One audit row (actor: a staff id or 'investor:<id>'). A business with its own audit writer replaces the body.
create function app.investor_audit(p_actor text, p_action text, p_subject text, p_detail jsonb) returns void
language plpgsql security definer set search_path = app, public, pg_temp as $$
begin
  insert into app.audit_log (actor, action, subject, detail) values (p_actor, p_action, p_subject, coalesce(p_detail, '{}'::jsonb));
end $$;

-- ------------------------------------------------------------------ the library as JSON
create function app.investor_library_json(p_admin boolean) returns jsonb
language sql stable security definer set search_path = app, public, pg_temp as $$
  select jsonb_build_object('kinds', coalesce(jsonb_agg(jsonb_build_object('key', k.key, 'label', k.label, 'items', k.items) order by k.sort_order, k.label), '[]'::jsonb))
    from (
      select kk.key, kk.label, kk.sort_order, coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', i.id, 'title', i.title, 'kind', i.kind, 'version', v.version, 'file_kind', v.file_kind,
                 'updated_at', v.created_at, 'updated_on', (v.created_at at time zone 'America/Toronto')::date,
                 'link_url', case when v.file_kind = 'link' then v.link_url end, 'size_bytes', v.size_bytes)
               || case when p_admin then jsonb_build_object('archived', i.archived_at is not null, 'sort_order', i.sort_order,
                    'history', (select coalesce(jsonb_agg(jsonb_build_object('id', h.id, 'version', h.version, 'file_kind', h.file_kind,
                                  'link_url', h.link_url, 'size_bytes', h.size_bytes, 'note', h.note, 'created_at', h.created_at,
                                  'uploaded_by', (select s.name from app.staff s where s.id = h.uploaded_by)) order by h.version desc), '[]'::jsonb)
                                  from app.investor_library_version h where h.item_id = i.id)) else '{}'::jsonb end
               order by i.sort_order, i.title)
          from app.investor_library_item i
          join app.investor_library_version v on v.item_id = i.id and v.version = i.current_version
         where i.kind = kk.key and (p_admin or i.archived_at is null)), '[]'::jsonb) as items
        from app.investor_library_kind kk
    ) k
   where p_admin or jsonb_array_length(k.items) > 0
$$;

-- ------------------------------------------------------------------ writing (Admins)
-- p: item (a new version of it) or kind / kind_label + title (a new document); file_kind pdf (b64: the file, base64)
-- or link (link_url); note and sort_order optional. Returns the investors to tell (each told once per version).
create function app.investor_library_save(p_staff uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = app, public, pg_temp as $$
declare
  p_ jsonb := coalesce(p, '{}'::jsonb);
  i app.investor_library_item;
  v_kind text := nullif(btrim(p_ ->> 'kind'), '');
  v_label text := nullif(btrim(p_ ->> 'kind_label'), '');
  v_title text := nullif(btrim(p_ ->> 'title'), '');
  v_fk text := p_ ->> 'file_kind';
  v_bytes bytea;
  v_ver integer;
  v_new boolean := false;
  v_told jsonb := '[]'::jsonb;
  r record;
begin
  perform app.investor_assert_admin(p_staff);
  if v_fk is null or v_fk not in ('pdf', 'link') then raise exception 'Upload a PDF or give a link to the deck.' using errcode = '22023'; end if;
  if v_fk = 'link' and (coalesce(p_ ->> 'link_url', '') !~ '^https://[^\s<>"]{3,}$' or char_length(p_ ->> 'link_url') > 500) then
    raise exception 'The link must start with https://' using errcode = '22023';
  end if;
  if v_fk = 'pdf' then
    begin v_bytes := decode(coalesce(p_ ->> 'b64', ''), 'base64'); exception when others then v_bytes := null; end;
    if v_bytes is null or length(v_bytes) < 6 then raise exception 'Upload the PDF first.' using errcode = '22023'; end if;
    if substring(v_bytes from 1 for 5) <> '\x255044462d'::bytea then raise exception 'That file is not a PDF.' using errcode = '22023'; end if;
    if length(v_bytes) > 20971520 then raise exception 'The PDF must be under 20 MB.' using errcode = '22023'; end if;
  end if;
  if p_ ? 'item' then
    select * into i from app.investor_library_item where id = (p_ ->> 'item')::uuid for update;
    if i.id is null then raise exception 'No such document.' using errcode = 'P0002'; end if;
    if v_title is not null and v_title <> i.title then update app.investor_library_item set title = v_title, updated_at = now() where id = i.id; end if;
  else
    if v_title is null or char_length(v_title) < 3 then raise exception 'Give the document a title.' using errcode = '22023'; end if;
    if v_kind is null and v_label is not null then
      if char_length(v_label) not between 2 and 60 then raise exception 'Name the new section in 2 to 60 characters.' using errcode = '22023'; end if;
      v_kind := left(trim(both '_' from regexp_replace(lower(v_label), '[^a-z0-9]+', '_', 'g')), 38);
      if v_kind !~ '^[a-z]' then v_kind := 'k_' || v_kind; end if;
      insert into app.investor_library_kind (key, label, sort_order, created_by)
      values (v_kind, v_label, (select coalesce(max(sort_order), 0) + 10 from app.investor_library_kind), p_staff)
      on conflict (key) do nothing;
    end if;
    if v_kind is null or not exists (select 1 from app.investor_library_kind where key = v_kind) then raise exception 'Choose the section.' using errcode = '22023'; end if;
    insert into app.investor_library_item (kind, title, sort_order, created_by)
    values (v_kind, v_title, coalesce((p_ ->> 'sort_order')::integer, 100), p_staff) returning * into i;
    v_new := true;
  end if;
  v_ver := (select coalesce(max(version), 0) + 1 from app.investor_library_version where item_id = i.id);
  insert into app.investor_library_version (item_id, version, file_kind, bytes, size_bytes, sha256, link_url, note, uploaded_by)
  values (i.id, v_ver, v_fk, v_bytes, length(v_bytes), case when v_bytes is not null then encode(sha256(v_bytes), 'hex') end,
          case when v_fk = 'link' then p_ ->> 'link_url' end, nullif(left(btrim(coalesce(p_ ->> 'note', '')), 500), ''), p_staff);
  update app.investor_library_item set current_version = v_ver, archived_at = null, updated_at = now() where id = i.id returning * into i;
  for r in select a.id, a.name, a.email from app.investor_active_list() a loop
    insert into app.investor_notice (investor_id, item_id, version, title) values (r.id, i.id, v_ver, i.title) on conflict do nothing;
    if found then v_told := v_told || jsonb_build_object('id', r.id, 'name', r.name, 'email', r.email); end if;
  end loop;
  perform app.investor_audit(p_staff::text, 'investor_library_save', i.id::text, jsonb_build_object('version', v_ver, 'file_kind', v_fk, 'told', jsonb_array_length(v_told)));
  return jsonb_build_object('item', i.id, 'version', v_ver, 'new', v_new, 'title', i.title,
    'kind', (select label from app.investor_library_kind where key = i.kind), 'told', v_told);
end $$;

-- ------------------------------------------------------------------ the one entry
create function app.investor(p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = app, public, pg_temp as $$
declare
  p_ jsonb := coalesce(p, '{}'::jsonb);
  v_staff uuid;
  v_inv record;
  v_id uuid;
  v_ver app.investor_library_version;
  v_title text;
  v_email text;
  r jsonb;
begin
  -- ---------------------------------------------------------------- visitors (sign-in)
  if p_name = 'sign_in_request' then
    -- p: email, link_sha256, subject, html, text (rendered by the server with the link in it). The same answer whether
    -- or not the address is an investor's.
    v_email := lower(btrim(coalesce(p_ ->> 'email', '')));
    if v_email !~ '^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$' or coalesce(p_ ->> 'link_sha256', '') !~ '^[0-9a-f]{64}$' then
      raise exception 'Enter your email address.' using errcode = '22023';
    end if;
    if not app.rate_check('investor_sign_in:' || v_email, 5, '1 hour') or not app.rate_check('investor_sign_in', 200, '1 hour') then
      return jsonb_build_object('ok', true);
    end if;
    delete from app.investor_link where expires_at < now() - interval '1 day';
    select i.id, i.email into v_inv from app.investor i where lower(i.email) = v_email and i.status = 'active';
    if v_inv.id is not null then
      insert into app.investor_link (token_sha256, investor_id, expires_at) values (p_ ->> 'link_sha256', v_inv.id, now() + interval '30 minutes');
      perform app.investor_mail_put(v_inv.email, p_ ->> 'subject', p_ ->> 'html', p_ ->> 'text');
    end if;
    return jsonb_build_object('ok', true);
  elsif p_name = 'sign_in_use' then
    -- p: link_sha256 (from the emailed link), session_sha256 (the new cookie's)
    update app.investor_link l set used_at = now()
      from app.investor i
     where l.token_sha256 = p_ ->> 'link_sha256' and l.used_at is null and l.expires_at > now() and i.id = l.investor_id and i.status = 'active'
    returning l.investor_id into v_id;
    if v_id is null then return jsonb_build_object('ok', false); end if;
    if coalesce(p_ ->> 'session_sha256', '') !~ '^[0-9a-f]{64}$' then raise exception 'Bad session.' using errcode = '22023'; end if;
    delete from app.investor_session where investor_id = v_id and (expires_at < now() or ended_at is not null);
    insert into app.investor_session (token_sha256, investor_id, expires_at) values (p_ ->> 'session_sha256', v_id, now() + interval '14 days');
    perform app.investor_audit('investor:' || v_id, 'investor_sign_in', v_id::text, '{}'::jsonb);
    return jsonb_build_object('ok', true);
  elsif p_name = 'sign_out' then
    update app.investor_session set ended_at = now() where token_sha256 = p_ ->> 'session' and ended_at is null;
    return jsonb_build_object('ok', true);
  elsif p_name = 'file_signed' then
    -- p: version. Only after the server checked its own 5-minute signature on the link (kit storage signFileUrl), which
    -- it makes only for an investor whose session reads that version (library_file) or for an Admin.
    select * into v_ver from app.investor_library_version where id = (p_ ->> 'version')::uuid and file_kind = 'pdf';
    if v_ver.id is null then raise exception 'No such document.' using errcode = 'P0002'; end if;
    select title into v_title from app.investor_library_item where id = v_ver.item_id;
    return jsonb_build_object('title', v_title, 'version', v_ver.version, 'size_bytes', v_ver.size_bytes, 'b64', encode(v_ver.bytes, 'base64'));
  end if;

  -- ---------------------------------------------------------------- investors (a session)
  if p_name in ('me', 'library', 'library_file', 'notices_read') then
    select * into v_inv from app.investor_by_session(coalesce(p_ ->> 'session', '')) limit 1;
    if v_inv.id is null then raise exception 'Sign in to your investor portal.' using errcode = '42501'; end if;
    if p_name = 'me' then
      return jsonb_build_object('id', v_inv.id, 'name', v_inv.name, 'email', v_inv.email,
        'unread', (select count(*) from app.investor_notice n where n.investor_id = v_inv.id and n.read_at is null),
        'notices', (select coalesce(jsonb_agg(jsonb_build_object('item', n.item_id, 'version', n.version, 'title', n.title, 'at', n.created_at, 'read', n.read_at is not null) order by n.created_at desc), '[]'::jsonb)
                      from (select * from app.investor_notice n where n.investor_id = v_inv.id order by n.created_at desc limit 20) n));
    elsif p_name = 'library' then
      return app.investor_library_json(false);
    elsif p_name = 'notices_read' then
      update app.investor_notice set read_at = now() where investor_id = v_inv.id and read_at is null;
      return jsonb_build_object('ok', true);
    else
      select x.* into v_ver from app.investor_library_version x
        join app.investor_library_item i on i.id = x.item_id and x.version = i.current_version
       where i.id = (p_ ->> 'item')::uuid and i.archived_at is null;
      if v_ver.id is null then raise exception 'No such document.' using errcode = 'P0002'; end if;
      update app.investor_notice set read_at = now() where investor_id = v_inv.id and item_id = v_ver.item_id and read_at is null;
      select title into v_title from app.investor_library_item where id = v_ver.item_id;
      return jsonb_build_object('version_id', v_ver.id, 'version', v_ver.version, 'file_kind', v_ver.file_kind, 'link_url', v_ver.link_url, 'title', v_title);
    end if;
  end if;

  -- ---------------------------------------------------------------- Admins
  v_staff := nullif(p_ ->> 'staff', '')::uuid;
  perform app.investor_assert_admin(v_staff);
  if p_name = 'admin' then
    return jsonb_build_object('library', app.investor_library_json(true),
      'investors', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'email', i.email, 'status', i.status, 'note', i.note,
                      'created_at', i.created_at, 'last_seen_at', i.last_seen_at) order by i.status, i.name), '[]'::jsonb) from app.investor i));
  elsif p_name = 'investor_save' then
    -- p: id (to change one) or name + email (a new one); status, note
    if p_ ? 'id' then
      update app.investor i set
        name = coalesce(nullif(btrim(p_ ->> 'name'), ''), i.name),
        email = coalesce(nullif(lower(btrim(p_ ->> 'email')), ''), i.email),
        status = coalesce(nullif(p_ ->> 'status', ''), i.status),
        note = case when p_ ? 'note' then nullif(left(btrim(p_ ->> 'note'), 500), '') else i.note end,
        updated_at = now()
       where i.id = (p_ ->> 'id')::uuid returning i.id into v_id;
      if v_id is null then raise exception 'No such investor.' using errcode = 'P0002'; end if;
      if (select status from app.investor where id = v_id) <> 'active' then
        update app.investor_session set ended_at = now() where investor_id = v_id and ended_at is null;
      end if;
    else
      if exists (select 1 from app.investor where lower(email) = lower(btrim(coalesce(p_ ->> 'email', '')))) then
        raise exception 'That email already belongs to an investor.' using errcode = '23505';
      end if;
      insert into app.investor (name, email, note, created_by)
      values (btrim(coalesce(p_ ->> 'name', '')), lower(btrim(coalesce(p_ ->> 'email', ''))), nullif(left(btrim(coalesce(p_ ->> 'note', '')), 500), ''), v_staff)
      returning id into v_id;
    end if;
    perform app.investor_audit(v_staff::text, 'investor_save', v_id::text, jsonb_build_object('keys', (select jsonb_agg(k) from jsonb_object_keys(p_ - 'staff') k)));
    return (select jsonb_build_object('id', i.id, 'name', i.name, 'email', i.email, 'status', i.status) from app.investor i where i.id = v_id);
  elsif p_name = 'investor_link' then
    -- p: id, link_sha256, subject, html, text: an Admin sends an investor a sign-in link (the invitation)
    select i.id, i.email into v_inv from app.investor i where i.id = (p_ ->> 'id')::uuid and i.status = 'active';
    if v_inv.id is null then raise exception 'Only an active investor can be sent a sign-in link.' using errcode = '22023'; end if;
    if coalesce(p_ ->> 'link_sha256', '') !~ '^[0-9a-f]{64}$' then raise exception 'Bad link.' using errcode = '22023'; end if;
    insert into app.investor_link (token_sha256, investor_id, expires_at) values (p_ ->> 'link_sha256', v_inv.id, now() + interval '3 days');
    perform app.investor_mail_put(v_inv.email, p_ ->> 'subject', p_ ->> 'html', p_ ->> 'text');
    perform app.investor_audit(v_staff::text, 'investor_link', v_inv.id::text, '{}'::jsonb);
    return jsonb_build_object('ok', true);
  elsif p_name = 'library_save' then
    return app.investor_library_save(v_staff, p_ - 'staff');
  elsif p_name = 'library_archive' then
    update app.investor_library_item set archived_at = case when coalesce((p_ ->> 'archived')::boolean, true) then now() end, updated_at = now()
     where id = (p_ ->> 'item')::uuid returning id into v_id;
    if v_id is null then raise exception 'No such document.' using errcode = 'P0002'; end if;
    perform app.investor_audit(v_staff::text, 'investor_library_archive', v_id::text, jsonb_build_object('archived', coalesce((p_ ->> 'archived')::boolean, true)));
    return jsonb_build_object('item', v_id, 'archived', coalesce((p_ ->> 'archived')::boolean, true));
  elsif p_name = 'admin_version' then
    select * into v_ver from app.investor_library_version where id = (p_ ->> 'version')::uuid;
    if v_ver.id is null then raise exception 'No such document.' using errcode = 'P0002'; end if;
    return jsonb_build_object('version_id', v_ver.id, 'file_kind', v_ver.file_kind, 'link_url', v_ver.link_url, 'version', v_ver.version);
  elsif p_name = 'mail' then
    -- p: rows [{investor, subject, html, text}]: the document notices the server rendered; only to active investors
    for r in select * from jsonb_array_elements(coalesce(p_ -> 'rows', '[]'::jsonb)) loop
      select a.email into v_email from app.investor_active_list() a where a.id = (r ->> 'investor')::uuid;
      if v_email is not null then perform app.investor_mail_put(v_email, r ->> 'subject', r ->> 'html', r ->> 'text'); end if;
    end loop;
    return jsonb_build_object('ok', true);
  end if;
  raise exception 'That action is not available.' using errcode = '42883';
end $$;

-- Only the entry is callable, and only by the server; the functions behind it run as their owner from inside it.
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname in ('investor', 'investor_assert_admin', 'investor_by_session', 'investor_active_list',
              'investor_mail_put', 'investor_audit', 'investor_library_json', 'investor_library_save') loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f.sig);
  end loop;
end $$;
grant execute on function app.investor(text, jsonb) to service_role;

update app.schema_marker set version = 81, applied_at = now();
