-- 0214 Documents to sign (REQ-112; reference platform REQ-1339). Staff upload any PDF, mark what is to be filled in, and send it to
-- one or more people. Each gets a private link, reads, fills in, agrees and signs, on a phone or a computer. When the last one has
-- signed, everyone gets the signed PDF with its certificate. The rental agreements of Ajar (0027) stay as they are.
-- The tables, the rules and the evidence come from the kit (sign-docs). A document belongs to a desk: Support and Trust and Safety
-- share theirs, Finance and Marketing have their own, an Admin sees all.
-- Test: db/tests/99_zzzzzzzzzzzzzzzzzzzz_documents_to_sign.sql.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

insert into app.setting (key, value, label, grp) values
  ('sign_link_days', '14', 'Days a link to sign a document works (1 to 90). A reminder starts it again.', 'documents'),
  ('sign_daily_emails', '60', 'Most emails to people who sign, for each staff member in a day. An Admin has no limit.', 'documents');
-- a document an Admin made for somebody who is not on file is an Admin's own work
insert into app.todo_rule (src, admin_only) values ('sign_doc', 'The document belongs to an Admin.');

create function app.sign_doc_may(p_desk text, p_role text) returns boolean language sql immutable set search_path = app, pg_temp as $$
  select coalesce(p_role = 'admin' or (p_role in ('support', 'trust_safety') and p_desk in ('support', 'trust_safety')) or (p_role in ('finance', 'marketing') and p_desk = p_role), false) $$;
-- the same people each role finds on its other pages: Accounts for Support, Trust and Safety and Finance; Rental businesses for
-- Support and Marketing. A business that asked us not to write again is not on the list.
create function app.sign_people(p_role text) returns table (kind text, id uuid, name text, email text, phone text, business text, desk text, at timestamptz) language sql stable security definer set search_path = app, pg_temp as $$
  select 'account', a.id, a.name, a.email, a.phone, s.name, case when p_role = 'admin' then 'support' else p_role end, a.created_at
    from app.account a left join app.shop s on s.account_id = a.id where p_role in ('admin', 'support', 'trust_safety', 'finance') and a.deleted_at is null and coalesce(a.name, '') <> ''
  union all
  select 'business', b.id, b.name, b.email, b.phone, b.name, case when p_role = 'admin' then 'support' else p_role end, b.imported_at
    from app.source_business b where p_role in ('admin', 'support', 'marketing') and b.email is not null and b.opted_out_at is null $$;
create function app.sign_doc_setting(p_key text) returns integer language sql stable security definer set search_path = app, pg_temp as $$ select app.setting_int('sign_' || p_key) $$;
-- every desk reads the activity list, so it says what happened and not who signed
create function app.sign_doc_said(p_id uuid, p_number text, p_what text, p_staff uuid) returns void language plpgsql security definer set search_path = app, pg_temp as $$
begin
  insert into app.activity (kind, summary, url, verb, object_kind, object_id, actor, actor_staff_id)
    values ('document', left(p_number || ': ' || regexp_replace(p_what, '^(signed|opened) by .*$', '\1'), 300), '/staff/documents/' || p_id, 'document', 'sign_doc', p_id::text, p_staff::text, p_staff);
end $$;
create function app.sign_doc_todo(p_id uuid, p_title text, p_desk text) returns void language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if exists (select 1 from app.todo where subject = 'sign_doc:' || p_id and title = p_title and done_at is null) then return; end if;
  insert into app.todo (title, priority, source, kind, role, url, subject) values (p_title, 2, 'sign_doc', 'sign_doc', p_desk, '/staff/documents/' || p_id, 'sign_doc:' || p_id);
end $$;

-- ================================================================ from the kit: sign-docs.sql.tmpl
-- Documents to sign (kit sign-docs; reference platform REQ-1339): staff upload any PDF, place what is to be filled in, and send
-- it to one or more people. Each gets a private link, reads, fills in, agrees and signs. When the last one has signed, everyone
-- gets the signed PDF with its certificate. After platform.sql.tmpl. It stands alone: it does not need esign.sql.tmpl (that one
-- is for the business's own agreements).
--
-- What never changes:
--   * a document that was sent keeps its file, title, places and signers. To change it: withdraw it, or make a new one from it.
--   * a signature is append only and carries the time of the database, never a time somebody typed. Nothing here replaces,
--     cancels or closes another document: a new document for a longer or later period stands beside the earlier one, and what
--     was signed for a period stays signed for it.
--   * once one person has signed, the document can be withdrawn only with a written reason, and those who signed are told.
--   * the emails about a signed copy or a withdrawal are written with the change itself and tried again until they are on their way.
--   * only the SHA-256 of a link is kept. A wrong, ended or withdrawn link always gives the same answer: nothing.
--
-- Placeholder: America/Toronto. The business writes BEFORE this file, over its own tables:
--   app.sign_people(p_role text) returns table (kind text, id uuid, name text, email text, phone text, business text, desk text, at timestamptz)
--       the people this role may pick; desk: the desk the document then belongs to
--   app.sign_doc_may(p_desk text, p_role text) returns boolean     may this role see and work on documents of that desk? The only gate.
--   app.sign_doc_setting(p_key text) returns integer               link_days (14), daily_emails (60, for a sender who is not an Admin)
--   app.sign_doc_said(p_id uuid, p_number text, p_what text, p_staff uuid) returns void      its activity list and its live pages
--   app.sign_doc_todo(p_id uuid, p_title text, p_desk text) returns void                     one To do for that desk
-- and calls app.sign_docs_door(name, p, staff, role) from its own door, app.sign_doc_party_moved when two people are merged, and
-- app.sign_doc_party_gone when a person deletes their account.

create sequence app.sign_doc_number start 1001;
create table app.sign_doc (
  id            uuid primary key default gen_random_uuid(),
  number        text not null unique default 'DOC-' || nextval('app.sign_doc_number'),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default clock_timestamp(),
  created_by    uuid references app.staff (id) on delete set null,
  title         text not null check (length(btrim(title)) between 2 and 100),
  status        text not null default 'draft' check (status in ('draft', 'sent', 'signed', 'withdrawn')),
  desk          text not null check (desk ~ '^[a-z_]{2,30}$'),
  file_key      text not null check (file_key ~ '^sign/[0-9]{4}/[0-9]{2}/[0-9a-f-]{36}\.pdf$'),
  file_sha256   text not null check (file_sha256 ~ '^[0-9a-f]{64}$'),
  bytes         bigint not null check (bytes between 1 and 15728640),
  pages         integer not null check (pages between 1 and 60),
  fields        jsonb not null default '[]'::jsonb,
  -- the PDF everybody reads and signs: the upload with our own values printed on it
  sent_key      text check (sent_key ~ '^sign/[0-9]{4}/[0-9]{2}/[0-9a-f-]{36}\.pdf$'),
  sent_sha256   text check (sent_sha256 ~ '^[0-9a-f]{64}$'),
  old_keys      text[] not null default '{}',   -- PDFs of earlier sendings, taken back before anybody signed
  after_note    text check (length(after_note) <= 200),
  from_id       uuid references app.sign_doc (id) on delete set null,   -- made from this earlier one
  sent_at       timestamptz,
  signed_at     timestamptz,
  withdrawn_at  timestamptz,
  withdrawn_why text check (length(withdrawn_why) <= 300),
  -- the signed copy: made after the last signature by the tick, tried again when it fails
  copy_key      text,
  copy_sha256   text check (copy_sha256 ~ '^[0-9a-f]{64}$'),
  filed_at      timestamptz,
  copy_tries    integer not null default 0,
  copy_after    timestamptz,
  copy_error    text,
  files_gone_at timestamptz,
  check (status not in ('sent', 'signed') or (sent_key is not null and sent_sha256 is not null and sent_at is not null)),
  check ((status = 'signed') = (signed_at is not null)),
  check (filed_at is null or (copy_key is not null and copy_sha256 is not null))
);
create index sign_doc_created_at on app.sign_doc (created_at desc);
create index sign_doc_created_by on app.sign_doc (created_by);
create index sign_doc_from on app.sign_doc (from_id);
create index sign_doc_to_file on app.sign_doc (signed_at) where status = 'signed' and filed_at is null;
comment on table app.sign_doc is 'A PDF sent to one or more people to fill in and sign (kit sign-docs)';

create table app.sign_doc_signer (
  id           uuid primary key default gen_random_uuid(),
  doc_id       uuid not null references app.sign_doc (id) on delete cascade,
  place        smallint not null check (place between 0 and 9),
  party_kind   text not null default 'other' check (party_kind ~ '^[a-z_]{2,30}$'),
  party_id     uuid,
  name         text not null check (length(btrim(name)) between 2 and 120),
  email        text not null check (email = lower(email) and length(email) <= 200 and email ~ '^[^@[:space:]<>"]+@[^@[:space:]<>"]+\.[^@[:space:]<>"]+$'),
  link_hashes  text[] not null default '{}',
  link_until   timestamptz,
  told_at      timestamptz,
  told_count   integer not null default 0,
  opened_at    timestamptz,
  signed_at    timestamptz,
  answers      jsonb not null default '{}'::jsonb,
  unique (doc_id, place),
  unique (doc_id, email, name),
  check ((party_kind = 'other') = (party_id is null))
);
create index sign_doc_signer_links on app.sign_doc_signer using gin (link_hashes);
create index sign_doc_signer_party on app.sign_doc_signer (party_id) where party_id is not null;
comment on table app.sign_doc_signer is 'The people who sign a document. Only hashes of their private links are kept';

-- the emails that went out, for the daily limit of a sender
create table app.sign_doc_mail (
  id       bigint generated always as identity primary key,
  at       timestamptz not null default now(),
  staff_id uuid,
  doc_id   uuid not null references app.sign_doc (id) on delete cascade
);
create index sign_doc_mail_staff on app.sign_doc_mail (staff_id, at);
create index sign_doc_mail_doc on app.sign_doc_mail (doc_id);

-- emails that must arrive (the signed copy, a withdrawal): written with the change itself, tried again until they are on their way
create table app.sign_doc_notice (
  id        bigint generated always as identity primary key,
  doc_id    uuid not null references app.sign_doc (id) on delete cascade,
  signer_id uuid references app.sign_doc_signer (id) on delete cascade,   -- null: the staff member who made the document
  code      text not null check (code in ('document_signed', 'document_withdrawn', 'staff_document_signed')),
  tries     integer not null default 0,
  try_at    timestamptz not null default now(),
  sent_at   timestamptz
);
create index sign_doc_notice_due on app.sign_doc_notice (try_at) where sent_at is null;
create index sign_doc_notice_doc on app.sign_doc_notice (doc_id);
create index sign_doc_notice_signer on app.sign_doc_notice (signer_id);

-- the evidence: one row per signature, append only, each carrying the hash of the one before it
create table app.sign_doc_signature (
  id              bigint generated always as identity primary key,
  signer_id       uuid not null unique references app.sign_doc_signer (id),
  doc_id          uuid not null references app.sign_doc (id),
  number          text not null,
  signed_at       timestamptz not null,
  signer_name     text not null,
  signer_email    text not null,
  method          text not null check (method in ('typed', 'drawn')),
  signed_name     text not null,
  drawn_key       text,
  drawn_sha256    text check (drawn_sha256 ~ '^[0-9a-f]{64}$'),
  consent_text    text not null check (length(consent_text) >= 10),
  file_sha256     text not null check (file_sha256 ~ '^[0-9a-f]{64}$'),
  answers_sha256  text not null check (answers_sha256 ~ '^[0-9a-f]{64}$'),
  ip              text,
  user_agent      text,
  previous_sha256 text,
  evidence_sha256 text not null check (evidence_sha256 ~ '^[0-9a-f]{64}$'),
  check (method <> 'drawn' or (drawn_key is not null and drawn_sha256 is not null))
);
create index sign_doc_signature_doc on app.sign_doc_signature (doc_id);

create function app.sign_sha(p text) returns text language sql immutable set search_path = '' as $$ select encode(sha256(convert_to(p, 'UTF8')), 'hex') $$;
create function app.sign_evidence(s app.sign_doc_signature) returns text language sql immutable set search_path = app, pg_temp as $$
  select app.sign_sha(jsonb_build_array(coalesce(s.previous_sha256, ''), s.signer_id, s.doc_id, s.number, to_char(s.signed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), s.signer_name, s.signer_email, s.method, s.signed_name,
    coalesce(s.drawn_key, ''), coalesce(s.drawn_sha256, ''), s.consent_text, s.file_sha256, s.answers_sha256, coalesce(s.ip, ''), coalesce(s.user_agent, ''))::text) $$;
-- the first signature that does not follow from the one before it, or whose answers or document are not the ones that were signed
-- (null: nothing was changed or taken out)
create function app.sign_docs_chain_check() returns bigint language plpgsql stable security definer set search_path = app, pg_temp as $$
declare s app.sign_doc_signature; v_prev text;
begin
  for s in select * from app.sign_doc_signature order by id loop
    if s.previous_sha256 is distinct from v_prev or s.evidence_sha256 <> app.sign_evidence(s)
      or not exists (select 1 from app.sign_doc_signer p join app.sign_doc d on d.id = p.doc_id where p.id = s.signer_id and d.id = s.doc_id and p.signed_at = s.signed_at and app.sign_sha(p.answers::text) = s.answers_sha256 and d.sent_sha256 = s.file_sha256) then return s.id; end if;
    v_prev := s.evidence_sha256;
  end loop;
  return null;
end $$;

/* once a day: a broken chain becomes an Admin's To do */
create function app.sign_docs_chain_watch() returns bigint language plpgsql security definer set search_path = app, pg_temp as $$
declare v bigint := app.sign_docs_chain_check(); s app.sign_doc_signature;
begin
  if v is not null then select * into s from app.sign_doc_signature where id = v; perform app.sign_doc_todo(s.doc_id, s.number || ': its signature record does not match any more. Compare it with a backup.', 'admin'); end if;
  return v;
end $$;

-- ------------------------------------------------------------------ what never changes
create function app.sign_doc_guard() returns trigger language plpgsql set search_path = '' as $$
declare v_signed constant text[] := array['updated_at', 'created_by', 'from_id', 'copy_key', 'copy_sha256', 'filed_at', 'copy_tries', 'copy_after', 'copy_error']; v_sent constant text[] := v_signed || array['status', 'signed_at', 'withdrawn_at', 'withdrawn_why', 'files_gone_at'];
begin
  if tg_op = 'TRUNCATE' then raise exception 'A document that was sent cannot be changed or deleted.' using errcode = 'P0001'; end if;
  if tg_op = 'DELETE' then
    if old.status = 'signed' or exists (select 1 from app.sign_doc_signature g where g.doc_id = old.id) then raise exception 'A signed document cannot be changed or deleted.' using errcode = 'P0001'; end if;
    return old;
  end if;
  if old.status = 'signed' and ((to_jsonb(new) - v_signed) is distinct from (to_jsonb(old) - v_signed) or (old.filed_at is not null and (new.copy_key, new.copy_sha256, new.filed_at) is distinct from (old.copy_key, old.copy_sha256, old.filed_at))) then
    raise exception 'A signed document cannot be changed or deleted.' using errcode = 'P0001';
  end if;
  -- on its way, or withdrawn after somebody signed: nothing of what they read may change
  if (old.status = 'sent' and new.status <> 'draft' or exists (select 1 from app.sign_doc_signature g where g.doc_id = old.id)) and ((to_jsonb(new) - v_sent) is distinct from (to_jsonb(old) - v_sent) or new.status = 'draft') then
    raise exception 'A document that was sent cannot be changed.' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger sign_doc_guard before update or delete on app.sign_doc for each row execute function app.sign_doc_guard();
create trigger sign_doc_guard_all before truncate on app.sign_doc for each statement execute function app.sign_doc_guard();
create function app.sign_doc_signer_guard() returns trigger language plpgsql set search_path = '' as $$
declare v_free constant text[] := array['link_hashes', 'party_id', 'party_kind'];
begin
  if tg_op = 'TRUNCATE' or (old.signed_at is not null and (tg_op = 'DELETE' or (to_jsonb(new) - v_free) is distinct from (to_jsonb(old) - v_free))) then raise exception 'A signature cannot be changed or deleted.' using errcode = 'P0001'; end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger sign_doc_signer_guard before update or delete on app.sign_doc_signer for each row execute function app.sign_doc_signer_guard();
create trigger sign_doc_signer_guard_all before truncate on app.sign_doc_signer for each statement execute function app.sign_doc_signer_guard();
create function app.sign_doc_signature_guard() returns trigger language plpgsql set search_path = '' as $$ begin raise exception 'A signature cannot be changed or deleted.' using errcode = 'P0001'; end $$;
create trigger sign_doc_signature_guard before update or delete on app.sign_doc_signature for each row execute function app.sign_doc_signature_guard();
create trigger sign_doc_signature_guard_all before truncate on app.sign_doc_signature for each statement execute function app.sign_doc_signature_guard();

-- ------------------------------------------------------------------ reading
create function app.sign_doc_get(p_id text, p_role text, p_lock boolean default true) returns app.sign_doc language plpgsql security definer set search_path = app, pg_temp as $$
declare d app.sign_doc;
begin
  if coalesce(p_id, '') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then raise exception 'That document was not found.' using errcode = 'P0001'; end if;
  if p_lock then select * into d from app.sign_doc where id = p_id::uuid for update; else select * into d from app.sign_doc where id = p_id::uuid; end if;
  if d.id is null or app.sign_doc_may(d.desk, p_role) is not true then raise exception 'That document was not found.' using errcode = 'P0001'; end if;
  return d;
end $$;
-- expired: nobody who still has to sign has a link that works
create function app.sign_doc_state(d app.sign_doc) returns text language sql stable security definer set search_path = app, pg_temp as $$
  select case when d.status <> 'sent' then d.status
    when not exists (select 1 from app.sign_doc_signer s where s.doc_id = d.id and s.signed_at is null and s.link_until > now()) then 'expired'
    when exists (select 1 from app.sign_doc_signer s where s.doc_id = d.id and s.signed_at is not null) then 'part'
    when exists (select 1 from app.sign_doc_signer s where s.doc_id = d.id and s.opened_at is not null) then 'opened' else 'sent' end $$;
create function app.sign_signer_json(s app.sign_doc_signer, d app.sign_doc) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('id', s.id, 'place', s.place, 'name', s.name, 'email', s.email, 'party_kind', s.party_kind, 'party_id', s.party_id, 'opened_at', s.opened_at, 'signed_at', s.signed_at, 'told_at', s.told_at, 'told_count', s.told_count,
    'link_until', s.link_until, 'ended', d.status = 'sent' and s.signed_at is null and s.link_until <= now(),
    -- one email a day at most, except for a link that ended or an email that did not go out
    'can_remind', d.status = 'sent' and s.signed_at is null and s.email <> 'deleted@example.test' and (s.told_at is null or (s.told_at at time zone 'America/Toronto')::date < (now() at time zone 'America/Toronto')::date or s.link_until <= now()) and s.told_count < 10) $$;
create function app.sign_docs_list(p jsonb, p_role text) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(x order by at desc), '[]') from (
    select d.created_at as at, jsonb_build_object('id', d.id, 'number', d.number, 'title', d.title, 'state', app.sign_doc_state(d), 'created_at', d.created_at, 'sent_at', d.sent_at, 'signed_at', d.signed_at, 'withdrawn_at', d.withdrawn_at, 'filed', d.filed_at is not null,
      'signers', (select coalesce(jsonb_agg(app.sign_signer_json(s, d) order by s.place), '[]') from app.sign_doc_signer s where s.doc_id = d.id)) x
    from app.sign_doc d, (select '%' || replace(replace(replace(lower(btrim(left(coalesce(p ->> 'q', ''), 60))), '\', '\\'), '%', '\%'), '_', '\_') || '%' as q) f
    where app.sign_doc_may(d.desk, p_role) and (d.status <> 'withdrawn' or d.sent_at is not null)
      and (f.q = '%%' or lower(d.number || ' ' || d.title) like f.q or exists (select 1 from app.sign_doc_signer s where s.doc_id = d.id and lower(s.name || ' ' || s.email) like f.q))
      and (nullif(p ->> 'party_id', '') is null or exists (select 1 from app.sign_doc_signer s where s.doc_id = d.id and s.party_id::text = p ->> 'party_id'))
    order by d.created_at desc limit greatest(1, least(coalesce((p ->> 'limit')::integer, 200), 300))) s $$;
create function app.sign_doc_view(p jsonb, p_role text) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare d app.sign_doc := app.sign_doc_get(p ->> 'id', p_role, false);
begin
  return jsonb_build_object('id', d.id, 'number', d.number, 'title', d.title, 'state', app.sign_doc_state(d), 'pages', d.pages, 'fields', d.fields, 'after_note', d.after_note, 'created_at', d.created_at, 'updated_at', d.updated_at, 'sent_at', d.sent_at,
    'signed_at', d.signed_at, 'withdrawn_at', d.withdrawn_at, 'withdrawn_why', d.withdrawn_why, 'filed', d.filed_at is not null, 'files_gone', d.files_gone_at is not null, 'by', (select s.name from app.staff s where s.id = d.created_by),
    'any_signed', exists (select 1 from app.sign_doc_signer s where s.doc_id = d.id and s.signed_at is not null), 'from', (select jsonb_build_object('id', o.id, 'number', o.number) from app.sign_doc o where o.id = d.from_id and app.sign_doc_may(o.desk, p_role)),
    'signers', (select coalesce(jsonb_agg(app.sign_signer_json(s, d) || jsonb_build_object('known', (select jsonb_build_object('phone', x.phone, 'business', x.business) from app.sign_people(p_role) x where x.kind = s.party_kind and x.id = s.party_id limit 1)) order by s.place), '[]')
      from app.sign_doc_signer s where s.doc_id = d.id));
end $$;
create function app.sign_people_find(p jsonb, p_role text) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare v text := lower(btrim(left(coalesce(p ->> 'q', ''), 60)));
begin
  if length(v) < 2 then return '[]'::jsonb; end if;
  v := '%' || replace(replace(replace(v, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  return (select coalesce(jsonb_agg(jsonb_build_object('kind', x.kind, 'id', x.id, 'name', x.name, 'email', x.email, 'business', x.business)), '[]') from (
    select * from app.sign_people(p_role) q where lower(concat_ws(' ', q.name, q.business, q.email)) like v order by q.at desc nulls last limit 8) x);
end $$;
/* where the stored file is, for the server only: the signed copy, or the PDF as it stands */
create function app.sign_doc_file_of(p jsonb, p_role text) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare d app.sign_doc := app.sign_doc_get(p ->> 'id', p_role, false);
begin
  if d.files_gone_at is not null then return null; end if;
  if p ->> 'what' = 'signed' then return case when d.filed_at is not null then jsonb_build_object('key', d.copy_key, 'sha256', d.copy_sha256, 'name', d.number || '-signed') end; end if;
  if p ->> 'what' = 'upload' then return jsonb_build_object('key', d.file_key, 'sha256', d.file_sha256, 'name', d.number); end if;
  return jsonb_build_object('key', coalesce(d.sent_key, d.file_key), 'sha256', coalesce(d.sent_sha256, d.file_sha256), 'name', d.number);
end $$;

-- ------------------------------------------------------------------ writing
-- Titles and names go into emails in our name: one line, and nothing an email program turns into a link.
create function app.sign_plain(p_text text, p_what text) returns text language plpgsql immutable set search_path = app, pg_temp as $$
declare v text := btrim(regexp_replace(regexp_replace(coalesce(p_text, ''), '[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]', '', 'g'), '[[:cntrl:][:space:]]+', ' ', 'g'));
begin
  if v ~* '://|www\.|[<>{}@]|[[:alnum:]][.\u3002\uFF0E\uFF61\u2024][[:alpha:]]{2,}|[0-9]{1,3}(\.[0-9]{1,3}){3}' then raise exception 'Write the % without a link, a web address or brackets. Put a space after a dot.', p_what using errcode = 'P0001'; end if;
  return v;
end $$;
/* sets the signers of a draft; answers the desk a new document belongs to: the one of its first signer on file, else p_desk.
   Somebody who is on the document already may stay, also when a colleague of the same desk could not have picked them. */
create function app.sign_signers_set(p_doc uuid, p jsonb, p_role text, p_desk text) returns text language plpgsql security definer set search_path = app, pg_temp as $$
declare j jsonb; n integer := 0; v_name text; v_email text; v_kind text; v_desk text; v_first text; v_party uuid; v_had text[] := array(select s.party_kind || ':' || s.party_id from app.sign_doc_signer s where s.doc_id = p_doc and s.party_id is not null);
begin
  if jsonb_typeof(p) is distinct from 'array' or jsonb_array_length(p) not between 1 and 10 then raise exception 'Name 1 to 10 people who sign.' using errcode = 'P0001'; end if;
  delete from app.sign_doc_signer where doc_id = p_doc;
  for j in select value from jsonb_array_elements(p) loop
    v_name := app.sign_plain(j ->> 'name', 'name'); v_email := lower(btrim(coalesce(j ->> 'email', ''))); v_kind := coalesce(nullif(j ->> 'party_kind', ''), 'other'); v_party := null;
    if length(v_name) not between 2 and 120 then raise exception 'Enter the full name of everyone who signs.' using errcode = 'P0001'; end if;
    if length(v_email) > 200 or v_email !~ '^[^@[:space:]<>"]+@[^@[:space:]<>"]+\.[^@[:space:]<>"]+$' then raise exception 'Enter the email of %.', v_name using errcode = 'P0001'; end if;
    if exists (select 1 from app.sign_doc_signer s where s.doc_id = p_doc and s.email = v_email and lower(s.name) = lower(v_name)) then raise exception '% is on the list twice.', v_name using errcode = 'P0001'; end if;
    if v_kind <> 'other' then
      select x.id, x.desk into v_party, v_desk from app.sign_people(p_role) x where x.kind = v_kind and x.id::text = j ->> 'party_id' limit 1;
      if v_party is null and v_kind || ':' || (j ->> 'party_id') = any (v_had) then v_party := (j ->> 'party_id')::uuid; end if;
      if v_party is null then raise exception 'You cannot send a document to % from the list. Type their name and email instead.', v_name using errcode = 'P0001'; end if;
      v_first := coalesce(v_first, v_desk);
    end if;
    insert into app.sign_doc_signer (doc_id, place, party_kind, party_id, name, email) values (p_doc, n, v_kind, v_party, v_name, v_email);
    n := n + 1;
  end loop;
  return coalesce(v_first, p_desk);
end $$;
/* places on the pages: a box in parts of its page from the top left, what goes in it, and who fills it: us, or signer number n */
create function app.sign_fields_check(p jsonb, p_pages integer, p_signers integer) returns void language plpgsql immutable set search_path = app, pg_temp as $$
declare f jsonb; k text; c_bad constant text := 'One of the places on the page is not complete. Remove it and add it again.';
begin
  if jsonb_typeof(p) is distinct from 'array' then raise exception 'The places on the page could not be read. Reload the page and try again.' using errcode = 'P0001'; end if;
  if jsonb_array_length(p) > 120 then raise exception 'A document takes up to 120 places. Remove some.' using errcode = 'P0001'; end if;
  for f in select value from jsonb_array_elements(p) loop
    if coalesce(f ->> 'id', '') !~ '^[a-z0-9]{1,12}$' or coalesce(f ->> 'kind', '') not in ('signature', 'initials', 'name', 'date', 'text', 'check') or coalesce(f ->> 'who', '') not in ('us', 'signer')
      or (f ->> 'who' = 'us' and f ->> 'kind' not in ('text', 'check')) or length(coalesce(f ->> 'label', '')) > 80 or length(coalesce(f ->> 'value', '')) > 500
      or (f ? 'n' and coalesce(f ->> 'n', '') !~ '^[0-9]$') then raise exception '%', c_bad using errcode = 'P0001'; end if;
    if f ->> 'who' = 'signer' and coalesce((f ->> 'n')::integer, 0) >= p_signers then raise exception 'A place belongs to somebody who is not on the list of signers. Choose who fills it in.' using errcode = 'P0001'; end if;
    foreach k in array array['page', 'x', 'y', 'w', 'h'] loop
      if jsonb_typeof(f -> k) is distinct from 'number' then raise exception '%', c_bad using errcode = 'P0001'; end if;
    end loop;
    if (f ->> 'page')::numeric not between 1 and p_pages or (f ->> 'page')::numeric % 1 <> 0 or (f ->> 'x')::numeric < 0 or (f ->> 'y')::numeric < 0 or (f ->> 'w')::numeric < 0.005 or (f ->> 'h')::numeric < 0.004
      or (f ->> 'x')::numeric + (f ->> 'w')::numeric > 1.001 or (f ->> 'y')::numeric + (f ->> 'h')::numeric > 1.001 then raise exception 'One of the places is outside its page. Move it back.' using errcode = 'P0001'; end if;
  end loop;
  if (select count(distinct x ->> 'id') <> count(*) from jsonb_array_elements(p) x) then raise exception 'Two places have the same name. Reload the page and try again.' using errcode = 'P0001'; end if;
end $$;
create function app.sign_doc_new(p jsonb, p_staff uuid, p_role text) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare d app.sign_doc; v_title text := app.sign_plain(p ->> 'title', 'title'); v_desk text;
begin
  if length(v_title) not between 2 and 100 then raise exception 'Give the document a title of up to 100 letters.' using errcode = 'P0001'; end if;
  if app.sign_doc_may(p_role, p_role) is not true then raise exception 'You do not have access to documents to sign.' using errcode = '42501'; end if;
  insert into app.sign_doc (created_by, title, desk, file_key, file_sha256, bytes, pages) values (p_staff, v_title, p_role, p ->> 'file_key', p ->> 'file_sha256', (p ->> 'bytes')::bigint, (p ->> 'pages')::integer) returning * into d;
  v_desk := app.sign_signers_set(d.id, p -> 'signers', p_role, p_role);
  update app.sign_doc set desk = v_desk where id = d.id;
  perform app.sign_doc_said(d.id, d.number, 'uploaded', p_staff);
  return jsonb_build_object('ok', true, 'id', d.id);
end $$;
create function app.sign_doc_save(p jsonb, p_staff uuid, p_role text) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare d app.sign_doc := app.sign_doc_get(p ->> 'id', p_role); v_title text; v_fields jsonb := coalesce(p -> 'fields', d.fields);
begin
  if d.status <> 'draft' then raise exception 'This document is sent, so it cannot be changed. Withdraw it, or make a new one from it.' using errcode = 'P0001'; end if;
  if p ? 'title' then
    v_title := app.sign_plain(p ->> 'title', 'title');
    if length(v_title) not between 2 and 100 then raise exception 'Give the document a title of up to 100 letters.' using errcode = 'P0001'; end if;
  end if;
  -- the desk stays the one of its upload, whoever works on it
  if p ? 'signers' then perform app.sign_signers_set(d.id, p -> 'signers', p_role, d.desk); end if;
  perform app.sign_fields_check(v_fields, d.pages, (select count(*)::integer from app.sign_doc_signer where doc_id = d.id));
  update app.sign_doc set title = coalesce(v_title, title), fields = v_fields, after_note = case when p ? 'after_note' then nullif(left(btrim(p ->> 'after_note'), 200), '') else after_note end, updated_at = clock_timestamp()
    where id = d.id returning * into d;
  return jsonb_build_object('ok', true, 'updated_at', d.updated_at);
end $$;

/* a fresh private link beside the ones they have: all work until the same day. The link itself is only in the answer. */
create function app.sign_signer_link(p_signer uuid) returns text language plpgsql security definer set search_path = app, pg_temp as $$
declare v text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  update app.sign_doc_signer set link_hashes = (link_hashes || app.sign_sha(v))[greatest(1, cardinality(link_hashes) - 18):] where id = p_signer;
  return v;
end $$;
create function app.sign_mail(p_signer uuid, p_code text) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare s app.sign_doc_signer; d app.sign_doc; v text := app.sign_signer_link(p_signer);
begin
  select * into s from app.sign_doc_signer where id = p_signer; select * into d from app.sign_doc where id = s.doc_id;
  return jsonb_build_object('code', p_code, 'to', s.email, 'dedupe', p_code || ':' || s.id || ':' || left(app.sign_sha(v), 12), 'signer', s.id,
    'vars', jsonb_build_object('name', s.name, 'number', d.number, 'title', d.title, 'path', '/sign/' || v, 'due_on', to_char(s.link_until at time zone 'America/Toronto', 'YYYY-MM-DD')));
end $$;
/* emails these signers their link; a link that ended starts again. The daily limit holds for everyone but an Admin. */
create function app.sign_doc_tell(d app.sign_doc, p_signers uuid[], p_code text, p_staff uuid, p_role text) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare s uuid; v jsonb := '[]'; v_max integer := coalesce(app.sign_doc_setting('daily_emails'), 60); v_days integer := greatest(1, least(coalesce(app.sign_doc_setting('link_days'), 14), 90));
begin
  if p_role <> 'admin' then
    perform pg_advisory_xact_lock(hashtextextended('sign_doc:' || coalesce(p_staff::text, ''), 0));
    if (select count(*) from app.sign_doc_mail where staff_id = p_staff and at > now() - interval '1 day') + cardinality(p_signers) > v_max then raise exception 'You reached today''s limit of % emails to people who sign. Go on tomorrow, or ask an Admin.', v_max using errcode = 'P0001'; end if;
  end if;
  foreach s in array p_signers loop
    -- a link that ended does not come back to life: the old ones go before the end moves
    update app.sign_doc_signer set link_hashes = case when link_until <= now() then '{}' else link_hashes end where id = s;
    update app.sign_doc_signer set link_until = case when link_until > now() then link_until else now() + make_interval(days => v_days) end, told_at = now(), told_count = told_count + 1 where id = s;
    insert into app.sign_doc_mail (staff_id, doc_id) values (p_staff, d.id);
    v := v || jsonb_build_array(app.sign_mail(s, p_code));
  end loop;
  return v;
end $$;
/* p: id, updated_at (the draft the PDF was made from), sent_key, sent_sha256 */
create function app.sign_doc_send(p jsonb, p_staff uuid, p_role text) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare d app.sign_doc := app.sign_doc_get(p ->> 'id', p_role); s app.sign_doc_signer; v_mail jsonb;
begin
  if d.status <> 'draft' then raise exception 'This document is sent already.' using errcode = 'P0001'; end if;
  if d.updated_at is distinct from (p ->> 'updated_at')::timestamptz then raise exception 'Someone changed this document just now. Look at it again, then send it.' using errcode = 'P0001'; end if;
  perform app.sign_fields_check(d.fields, d.pages, (select count(*)::integer from app.sign_doc_signer where doc_id = d.id));
  for s in select * from app.sign_doc_signer where doc_id = d.id order by place loop
    if s.email = 'deleted@example.test' then raise exception 'Somebody on the list deleted their account. Name another person.' using errcode = 'P0001'; end if;
    if not exists (select 1 from jsonb_array_elements(d.fields) f where f ->> 'kind' = 'signature' and coalesce((f ->> 'n')::integer, 0) = s.place) then raise exception 'Add a place for the signature of %.', s.name using errcode = 'P0001'; end if;
  end loop;
  if exists (select 1 from jsonb_array_elements(d.fields) f where f ->> 'who' = 'us' and f ->> 'kind' = 'text' and btrim(coalesce(f ->> 'value', '')) = '') then raise exception 'Fill in the places that are ours, or give them to a signer.' using errcode = 'P0001'; end if;
  update app.sign_doc set status = 'sent', sent_at = now(), sent_key = p ->> 'sent_key', sent_sha256 = p ->> 'sent_sha256', withdrawn_at = null, withdrawn_why = null, updated_at = clock_timestamp() where id = d.id returning * into d;
  v_mail := app.sign_doc_tell(d, (select array_agg(id order by place) from app.sign_doc_signer where doc_id = d.id), 'document_to_sign', p_staff, p_role);
  perform app.sign_doc_said(d.id, d.number, 'sent to be signed', p_staff);
  return jsonb_build_object('ok', true, 'mail', v_mail);
end $$;
/* what: remind (signer: one, or everyone who may be reminded), link (signer), withdraw (note), reopen, copy */
create function app.sign_doc_act(p jsonb, p_staff uuid, p_role text) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare d app.sign_doc := app.sign_doc_get(p ->> 'id', p_role); n app.sign_doc; s app.sign_doc_signer; v_what text := p ->> 'what'; v_state text := app.sign_doc_state(d); v_to uuid[]; v_note text := nullif(left(btrim(coalesce(p ->> 'note', '')), 300), '');
  v_mail jsonb; v_any boolean := exists (select 1 from app.sign_doc_signature g where g.doc_id = d.id);
begin
  -- its PDFs are on their way out (sign_files_due), so nothing new is made from it
  if v_what in ('reopen', 'copy') and d.status = 'withdrawn' and not v_any and exists (select 1 from app.sign_doc_signer x where x.doc_id = d.id and x.email = 'deleted@example.test') then
    raise exception 'The person deleted their account, so this document is closed. Upload it again for somebody else.' using errcode = 'P0001';
  end if;
  if v_what = 'remind' then
    if d.status <> 'sent' then raise exception 'This document is not waiting for a signature.' using errcode = 'P0001'; end if;
    select array_agg(x.id order by x.place) into v_to from app.sign_doc_signer x where x.doc_id = d.id and (app.sign_signer_json(x, d) ->> 'can_remind')::boolean and (nullif(p ->> 'signer', '') is null or x.id::text = p ->> 'signer');
    if v_to is null then raise exception 'They got an email about this today, or 10 in all. Remind them tomorrow, or call them.' using errcode = 'P0001'; end if;
    v_mail := app.sign_doc_tell(d, v_to, 'document_reminder', p_staff, p_role);
    perform app.sign_doc_said(d.id, d.number, 'reminder sent', p_staff);
    return jsonb_build_object('ok', true, 'mail', v_mail);
  elsif v_what = 'link' then
    select * into s from app.sign_doc_signer where doc_id = d.id and id::text = p ->> 'signer';
    if s.id is null or d.status <> 'sent' or s.signed_at is not null or s.link_until <= now() then raise exception 'This person has no link that works. Send them a reminder first.' using errcode = 'P0001'; end if;
    perform app.sign_doc_said(d.id, d.number, 'a link was copied', p_staff);
    return jsonb_build_object('ok', true, 'path', '/sign/' || app.sign_signer_link(s.id));
  elsif v_what = 'withdraw' then
    if d.status = 'signed' then raise exception 'Everyone has signed it, so it stays. For a change, make a new one from it.' using errcode = 'P0001'; end if;
    if d.status = 'withdrawn' then raise exception 'It is withdrawn already.' using errcode = 'P0001'; end if;
    if v_any and length(coalesce(v_note, '')) < 5 then raise exception 'Somebody has signed it already. Write why it is withdrawn: they are told.' using errcode = 'P0001'; end if;
    update app.sign_doc set status = 'withdrawn', withdrawn_at = now(), withdrawn_why = v_note, updated_at = clock_timestamp() where id = d.id;
    update app.sign_doc_signer set link_hashes = '{}' where doc_id = d.id;
    insert into app.sign_doc_notice (doc_id, signer_id, code) select d.id, x.id, 'document_withdrawn' from app.sign_doc_signer x where x.doc_id = d.id and x.signed_at is not null order by x.place;
    perform app.sign_doc_said(d.id, d.number, 'withdrawn', p_staff);
  elsif v_what = 'reopen' then
    if v_any then raise exception 'Somebody has signed it, so it cannot be changed. Make a new one from it.' using errcode = 'P0001'; end if;
    if v_state not in ('expired', 'withdrawn') then raise exception 'Withdraw it first, then change it.' using errcode = 'P0001'; end if;
    if d.files_gone_at is not null then raise exception 'Its PDF was deleted. Upload it again.' using errcode = 'P0001'; end if;
    update app.sign_doc_signer set link_hashes = '{}', link_until = null, told_at = null, told_count = 0, opened_at = null where doc_id = d.id;
    update app.sign_doc set status = 'draft', old_keys = array_remove(old_keys || sent_key, null), sent_key = null, sent_sha256 = null, sent_at = null, withdrawn_at = null, withdrawn_why = null, updated_at = clock_timestamp() where id = d.id;
    perform app.sign_doc_said(d.id, d.number, 'open again to change', p_staff);
  elsif v_what = 'copy' then
    -- a new draft beside this one: for a longer or later period, or after a change. The earlier one keeps standing.
    if d.files_gone_at is not null then raise exception 'Its PDF was deleted. Upload it again.' using errcode = 'P0001'; end if;
    insert into app.sign_doc (created_by, title, desk, file_key, file_sha256, bytes, pages, fields, after_note, from_id) values (p_staff, d.title, d.desk, d.file_key, d.file_sha256, d.bytes, d.pages, d.fields, d.after_note, d.id) returning * into n;
    insert into app.sign_doc_signer (doc_id, place, party_kind, party_id, name, email) select n.id, x.place, x.party_kind, x.party_id, x.name, x.email from app.sign_doc_signer x where x.doc_id = d.id;
    perform app.sign_doc_said(n.id, n.number, 'made from ' || d.number, p_staff);
    return jsonb_build_object('ok', true, 'id', n.id);
  else raise exception 'That choice is not available.' using errcode = 'P0001';
  end if;
  return jsonb_build_object('ok', true);
end $$;
/* these emails did not go out: they may be sent again at once */
create function app.sign_doc_untold(p_signers uuid[]) returns void language sql security definer set search_path = app, pg_temp as $$
  update app.sign_doc_signer set told_at = null, told_count = greatest(0, told_count - 1) where id = any (p_signers) and signed_at is null $$;

/* the one way in for staff. The business's own door has checked who they are; p_role is their role there ('admin' sees all) */
create function app.sign_docs_door(p_name text, p jsonb, p_staff uuid, p_role text) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if coalesce(p_role, '') = '' or app.sign_doc_may(p_role, p_role) is not true then raise exception 'You do not have access to documents to sign.' using errcode = '42501'; end if;
  return case p_name when 'sign_docs' then app.sign_docs_list(p, p_role) when 'sign_doc' then app.sign_doc_view(p, p_role) when 'sign_doc_file' then app.sign_doc_file_of(p, p_role) when 'sign_people' then app.sign_people_find(p, p_role)
    when 'sign_doc_new' then app.sign_doc_new(p, p_staff, p_role) when 'sign_doc_save' then app.sign_doc_save(p, p_staff, p_role) when 'sign_doc_send' then app.sign_doc_send(p, p_staff, p_role) when 'sign_doc_act' then app.sign_doc_act(p, p_staff, p_role) end;
end $$;

-- ------------------------------------------------------------------ the signer's page
create function app.sign_by_token(p_token text) returns app.sign_doc_signer language sql stable security definer set search_path = app, pg_temp as $$
  select s.* from app.sign_doc_signer s join app.sign_doc d on d.id = s.doc_id where p_token ~ '^[0-9a-f]{64}$' and s.link_hashes @> array[app.sign_sha(p_token)]
    and (d.status = 'sent' or (d.status = 'signed' and d.signed_at > now() - interval '60 days')) $$;
/* Opening the page is not yet "opened": mail programs open links too. The page says so once it has shown the PDF (p_seen). */
create function app.sign_page(p_token text, p_seen boolean default false) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare s app.sign_doc_signer := app.sign_by_token(p_token); d app.sign_doc;
begin
  if s.id is null then return null; end if;
  select * into d from app.sign_doc where id = s.doc_id;
  if s.signed_at is null and s.link_until <= now() then return jsonb_build_object('status', 'expired'); end if;
  if p_seen and s.opened_at is null and s.signed_at is null then
    update app.sign_doc_signer set opened_at = now() where id = s.id and opened_at is null and signed_at is null;
    if found then perform app.sign_doc_said(d.id, d.number, 'opened by ' || s.name, null); end if;
  end if;
  -- their own places only: the names, emails and answers of the others stay out of it
  return jsonb_build_object('status', case when s.signed_at is null then 'open' else 'signed' end, 'number', d.number, 'title', d.title, 'name', s.name, 'place', s.place, 'pages', d.pages, 'until', s.link_until, 'signed_at', s.signed_at, 'filed', d.filed_at is not null,
    'waiting', (select count(*) from app.sign_doc_signer x where x.doc_id = d.id and x.signed_at is null and x.id <> s.id), 'file_sha256', d.sent_sha256,
    'fields', case when s.signed_at is null then (select coalesce(jsonb_agg(f - 'value' order by o), '[]') from jsonb_array_elements(d.fields) with ordinality z(f, o) where f ->> 'who' = 'signer' and coalesce((f ->> 'n')::integer, 0) = s.place) else '[]'::jsonb end);
end $$;
/* for the server only: the PDF to read while it waits, the signed copy when everyone has signed */
create function app.sign_page_file(p_token text) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare s app.sign_doc_signer := app.sign_by_token(p_token); d app.sign_doc;
begin
  if s.id is null then return null; end if;
  select * into d from app.sign_doc where id = s.doc_id;
  if d.filed_at is not null then return jsonb_build_object('key', d.copy_key, 'sha256', d.copy_sha256, 'name', d.number || '-signed'); end if;
  if s.signed_at is null and s.link_until <= now() then return null; end if;
  return jsonb_build_object('key', d.sent_key, 'sha256', d.sent_sha256, 'name', d.number);
end $$;
/* p: method, signed_name, drawn_key, drawn_sha256, consent, consent_text, file_sha256 (of the PDF they read), values, ip, user_agent */
create function app.sign_sign(p_token text, p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare s app.sign_doc_signer := app.sign_by_token(p_token); d app.sign_doc; g app.sign_doc_signature; f jsonb; v jsonb := '{}'; t text; c constant text := '[^[:alnum:]]+'; v_gone constant text := 'This link does not work any more. Ask us for a new one.'; v_all boolean;
begin
  if s.id is null then raise exception '%', v_gone using errcode = 'P0001'; end if;
  -- the document first, then the person: two who sign at the same moment take turns, so the last one always completes it
  select * into d from app.sign_doc where id = s.doc_id for update;
  select * into s from app.sign_doc_signer where id = s.id for update;
  if s.signed_at is not null then return jsonb_build_object('ok', true, 'repeat', true); end if;
  if d.status <> 'sent' or s.link_until <= now() or not s.link_hashes @> array[app.sign_sha(p_token)] then raise exception '%', v_gone using errcode = 'P0001'; end if;
  if p ->> 'file_sha256' is distinct from d.sent_sha256 then raise exception 'This document has changed. Reload the page and read it again before you sign.' using errcode = 'P0001'; end if;
  if p -> 'consent' is distinct from 'true'::jsonb or length(coalesce(p ->> 'consent_text', '')) < 10 then raise exception 'Tick the box to agree to sign electronically.' using errcode = 'P0001'; end if;
  if coalesce(p ->> 'method', '') not in ('typed', 'drawn') or (p ->> 'method' = 'drawn' and coalesce(p ->> 'drawn_key', '') !~ '^sign/[0-9]{4}/[0-9]{2}/[0-9a-f-]{36}\.png$') or (p ->> 'method' = 'drawn' and coalesce(p ->> 'drawn_sha256', '') !~ '^[0-9a-f]{64}$') then raise exception 'Type your name or draw your signature.' using errcode = 'P0001'; end if;
  t := regexp_replace(lower(coalesce(p ->> 'signed_name', '')), c, '', 'g');
  if t = '' or t is distinct from regexp_replace(lower(s.name), c, '', 'g') then raise exception 'Type your full name as it appears on the document: %.', s.name using errcode = 'P0001'; end if;
  for f in select value from jsonb_array_elements(d.fields) where value ->> 'who' = 'signer' and value ->> 'kind' in ('text', 'check') and coalesce((value ->> 'n')::integer, 0) = s.place loop
    t := btrim(left(coalesce(p #>> array['values', f ->> 'id'], ''), 500));
    if t = '' and coalesce((f ->> 'required')::boolean, false) then raise exception 'Fill in %.', coalesce(nullif(f ->> 'label', ''), 'every place that is marked as needed') using errcode = 'P0001'; end if;
    if t <> '' then v := v || jsonb_build_object(f ->> 'id', t); end if;
  end loop;
  perform pg_advisory_xact_lock(hashtextextended('app.sign_doc_signature', 0));
  -- the time is the database's own clock at the moment of signing
  g.signer_id := s.id; g.doc_id := d.id; g.number := d.number; g.signed_at := clock_timestamp(); g.signer_name := s.name; g.signer_email := s.email; g.method := p ->> 'method'; g.signed_name := btrim(left(p ->> 'signed_name', 120));
  g.drawn_key := case when p ->> 'method' = 'drawn' then p ->> 'drawn_key' end; g.drawn_sha256 := case when p ->> 'method' = 'drawn' then p ->> 'drawn_sha256' end; g.consent_text := left(p ->> 'consent_text', 500); g.file_sha256 := d.sent_sha256; g.answers_sha256 := app.sign_sha(v::text); g.ip := left(p ->> 'ip', 64); g.user_agent := left(p ->> 'user_agent', 300);
  select evidence_sha256 into g.previous_sha256 from app.sign_doc_signature order by id desc limit 1;
  g.evidence_sha256 := app.sign_evidence(g);
  insert into app.sign_doc_signature (signer_id, doc_id, number, signed_at, signer_name, signer_email, method, signed_name, drawn_key, drawn_sha256, consent_text, file_sha256, answers_sha256, ip, user_agent, previous_sha256, evidence_sha256)
    values (g.signer_id, g.doc_id, g.number, g.signed_at, g.signer_name, g.signer_email, g.method, g.signed_name, g.drawn_key, g.drawn_sha256, g.consent_text, g.file_sha256, g.answers_sha256, g.ip, g.user_agent, g.previous_sha256, g.evidence_sha256);
  update app.sign_doc_signer set signed_at = g.signed_at, opened_at = coalesce(opened_at, g.signed_at), answers = v where id = s.id;
  v_all := not exists (select 1 from app.sign_doc_signer x where x.doc_id = d.id and x.signed_at is null);
  if v_all then
    update app.sign_doc set status = 'signed', signed_at = g.signed_at, updated_at = clock_timestamp() where id = d.id;
    if d.after_note is not null then perform app.sign_doc_todo(d.id, left(d.number || ' is signed: ' || d.after_note, 240), d.desk); end if;
  end if;
  perform app.sign_doc_said(d.id, d.number, 'signed by ' || s.name, null);
  return jsonb_build_object('ok', true, 'done', v_all);
end $$;

-- ------------------------------------------------------------------ the signed copy (the tick)
/* signed documents whose copy is not made yet: each is taken for 5 minutes, so two runs do not make it twice */
create function app.sign_copies_take(p_limit integer default 3) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v jsonb;
begin
  with due as (select id from app.sign_doc where status = 'signed' and filed_at is null and (copy_after is null or copy_after <= now()) order by signed_at limit greatest(1, least(p_limit, 20)) for update skip locked),
  t as (update app.sign_doc d set copy_after = now() + interval '5 minutes', copy_tries = d.copy_tries + 1 from due where d.id = due.id returning d.*)
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'number', t.number, 'title', t.title, 'sent_key', t.sent_key, 'sent_sha256', t.sent_sha256, 'signed_at', t.signed_at, 'fields', t.fields, 'tries', t.copy_tries,
    'signers', (select jsonb_agg(jsonb_build_object('place', s.place, 'name', g.signer_name, 'email', g.signer_email, 'opened_at', s.opened_at, 'signed_at', g.signed_at, 'method', g.method, 'signed_name', g.signed_name, 'drawn_key', g.drawn_key, 'drawn_sha256', g.drawn_sha256, 'answers', s.answers,
      'consent_text', g.consent_text, 'ip', g.ip, 'user_agent', g.user_agent, 'evidence_sha256', g.evidence_sha256) order by s.place) from app.sign_doc_signer s join app.sign_doc_signature g on g.signer_id = s.id where s.doc_id = t.id))), '[]') into v from t;
  return v;
end $$;
/* once: the copy is filed, and everyone who signed and the staff member who made it are to hear of it */
create function app.sign_copy_filed(p_id uuid, p_key text, p_sha256 text) returns boolean language plpgsql security definer set search_path = app, pg_temp as $$
declare d app.sign_doc;
begin
  update app.sign_doc set copy_key = p_key, copy_sha256 = p_sha256, filed_at = now(), copy_error = null where id = p_id and status = 'signed' and filed_at is null returning * into d;
  if d.id is null then return false; end if;
  insert into app.sign_doc_notice (doc_id, signer_id, code) select d.id, s.id, 'document_signed' from app.sign_doc_signer s where s.doc_id = d.id order by s.place;
  if d.created_by is not null then insert into app.sign_doc_notice (doc_id, code) values (d.id, 'staff_document_signed'); end if;
  perform app.sign_doc_said(d.id, d.number, 'signed copy ready', null);
  return true;
end $$;
/* the emails that are due. Each is taken for a while and comes back until the server says it is on its way (sign_notices_sent);
   the desk gets a To do when five tries failed, and after 10 it ends */
create function app.sign_notices_take(p_limit integer default 20) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare n app.sign_doc_notice; d app.sign_doc; s app.sign_doc_signer; w app.staff; m jsonb; v jsonb := '[]';
begin
  for n in select * from app.sign_doc_notice where sent_at is null and try_at <= now() and tries < 10 order by try_at, id limit greatest(1, least(p_limit, 50)) for update skip locked loop
    update app.sign_doc_notice set tries = tries + 1, try_at = now() + make_interval(mins => 5 * (tries + 1) * (tries + 1)) where id = n.id;
    select * into d from app.sign_doc where id = n.doc_id;
    if n.signer_id is null then
      select * into w from app.staff where id = d.created_by and active;
      -- they left since: nobody to tell
      if coalesce(w.email, '') = '' then update app.sign_doc_notice set sent_at = now() where id = n.id; continue; end if;
      m := jsonb_build_object('to', w.email, 'vars', jsonb_build_object('name', w.name, 'number', d.number, 'title', d.title, 'id', d.id));
    else
      select * into s from app.sign_doc_signer where id = n.signer_id;
      m := case when n.code = 'document_signed' then app.sign_mail(s.id, n.code) - 'signer' else jsonb_build_object('to', s.email, 'vars', jsonb_build_object('name', s.name, 'number', d.number, 'title', d.title, 'note', d.withdrawn_why)) end;
    end if;
    if n.tries = 5 then perform app.sign_doc_todo(d.id, left(d.number || ': an email to ' || (m #>> '{vars,name}') || ' does not go out. Call them.', 240), d.desk); end if;
    v := v || jsonb_build_array(m || jsonb_build_object('code', n.code, 'dedupe', n.code || ':' || n.id, 'notice', n.id));
  end loop;
  return v;
end $$;
create function app.sign_notices_sent(p_ids bigint[]) returns void language sql security definer set search_path = app, pg_temp as $$ update app.sign_doc_notice set sent_at = now() where id = any (p_ids) and sent_at is null $$;
/* tried again after 1, 5, 15 and then every 60 minutes; the desk gets a To do at the fifth failure. The signatures are safe. */
create function app.sign_copy_failed(p_id uuid, p_error text) returns void language plpgsql security definer set search_path = app, pg_temp as $$
declare d app.sign_doc;
begin
  update app.sign_doc set copy_error = left(p_error, 300), copy_after = now() + make_interval(mins => (array[1, 5, 15, 60])[least(greatest(copy_tries, 1), 4)]) where id = p_id and status = 'signed' and filed_at is null returning * into d;
  if d.copy_tries = 5 then perform app.sign_doc_todo(d.id, d.number || ': the signed PDF could not be made yet. The signatures are safe.', d.desk); end if;
end $$;

-- ------------------------------------------------------------------ people who were merged, or who deleted their account
create function app.sign_doc_party_moved(p_kind text, p_from uuid, p_to uuid) returns void language sql security definer set search_path = app, pg_temp as $$
  update app.sign_doc_signer set party_id = p_to where party_kind = p_kind and party_id = p_from $$;
/* What they signed stays, as the record of both sides. Their name and email leave everything they had not signed. When nobody has
   signed, that document is withdrawn; when somebody has, a person decides: the desk gets a To do, and a withdrawal then tells those
   who signed why. */
create function app.sign_doc_party_gone(p_kind text, p_id uuid) returns void language plpgsql security definer set search_path = app, pg_temp as $$
declare d app.sign_doc; v_any boolean;
begin
  for d in select x.* from app.sign_doc x where x.status <> 'signed' and exists (select 1 from app.sign_doc_signer s where s.doc_id = x.id and s.party_kind = p_kind and s.party_id = p_id and s.signed_at is null) for update loop
    v_any := exists (select 1 from app.sign_doc_signature g where g.doc_id = d.id);
    update app.sign_doc_signer set name = 'Deleted account ' || place, email = 'deleted@example.test', party_kind = 'other', party_id = null, link_hashes = '{}', link_until = least(link_until, now()) where doc_id = d.id and signed_at is null and party_kind = p_kind and party_id = p_id;
    if v_any then
      if d.status = 'sent' then perform app.sign_doc_todo(d.id, d.number || ': somebody who still had to sign deleted their account. Withdraw it, or make a new one from it.', d.desk); end if;
      continue;
    end if;
    if d.status <> 'withdrawn' then update app.sign_doc set status = 'withdrawn', withdrawn_at = now(), withdrawn_why = 'The account was deleted', updated_at = clock_timestamp() where id = d.id; end if;
    update app.sign_doc_signer set link_hashes = '{}' where doc_id = d.id;
    update app.sign_doc set fields = '[]', after_note = null where id = d.id;
  end loop;
end $$;
/* PDFs of those documents, when nobody signed and no document that stays uses the file: the tick deletes them, then says so */
create function app.sign_files_due() returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  with due as (select x.* from app.sign_doc x where x.status = 'withdrawn' and x.files_gone_at is null and exists (select 1 from app.sign_doc_signer s where s.doc_id = x.id and s.email = 'deleted@example.test')
    and not exists (select 1 from app.sign_doc_signature g where g.doc_id = x.id))
  select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'keys', (select coalesce(jsonb_agg(k), '[]') from unnest(array[d.file_key, d.sent_key] || d.old_keys) k where k is not null
    and not exists (select 1 from app.sign_doc o where o.files_gone_at is null and k = any (array[o.file_key, o.sent_key] || o.old_keys) and o.id not in (select id from due))))), '[]')
  from (select * from due order by updated_at limit 20) d $$;
create function app.sign_files_gone(p_ids uuid[]) returns void language sql security definer set search_path = app, pg_temp as $$ update app.sign_doc set files_gone_at = now() where id = any (p_ids) and status = 'withdrawn' and files_gone_at is null $$;

do $$ declare t text; f record; begin
  foreach t in array array['sign_doc', 'sign_doc_signer', 'sign_doc_mail', 'sign_doc_notice', 'sign_doc_signature'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated, service_role', t);
    execute format('grant select on app.%I to service_role', t);
  end loop;
  execute 'revoke all on sequence app.sign_doc_number from public, anon, authenticated, service_role';
  -- as everywhere in the kit: the server's role may read and call, writes go through the functions, and the public roles get
  -- nothing. A business whose server role has one door only takes the grants it does not use away again after this file.
  for f in select p.oid::regprocedure as sig, p.prorettype = 'trigger'::regtype as trig from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'app' and (p.proname like 'sign\_doc%' or p.proname = any (array['sign_sha', 'sign_evidence', 'sign_signer_json', 'sign_people', 'sign_people_find', 'sign_plain',
      'sign_signers_set', 'sign_fields_check', 'sign_signer_link', 'sign_mail', 'sign_by_token', 'sign_page', 'sign_page_file', 'sign_sign', 'sign_copies_take', 'sign_copy_filed', 'sign_copy_failed', 'sign_notices_take', 'sign_notices_sent', 'sign_files_due', 'sign_files_gone'])) loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f.sig);
    if not f.trig then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
end $$;

-- ================================================================ the doors
do $$ declare n text; begin
  foreach n in array array['sign_docs', 'sign_doc', 'sign_doc_file', 'sign_people', 'sign_doc_new', 'sign_doc_save', 'sign_doc_send', 'sign_doc_act'] loop
    execute format($f$create function app.%I(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $b$
      select app.sign_docs_door(%L, p, app.me(), current_setting('app.staff_role', true)) $b$ $f$, 'd_' || n, n);
    insert into app.door_allow (call, name) values (case when n in ('sign_docs', 'sign_doc', 'sign_doc_file', 'sign_people') then 'staff_read' else 'staff_do' end, n);
    insert into app.door_area (name, area) values (n, 'users');
  end loop;
end $$;
create function app.api_sign_page(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$ select app.sign_page(p ->> 'p_token', coalesce((p ->> 'p_seen')::boolean, false)) $$;
create function app.api_sign_page_file(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$ select app.sign_page_file(p ->> 'p_token') $$;
create function app.api_sign_sign(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$ select app.sign_sign(p ->> 'p_token', p -> 'p') $$;
create function app.api_sign_doc_untold(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  select '{"ok": true}'::jsonb from (select app.sign_doc_untold(array(select jsonb_array_elements_text(p -> 'p_signers'))::uuid[])) x $$;
create function app.api_sign_copies_take(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$ select app.sign_copies_take(coalesce((p ->> 'p_limit')::integer, 3)) $$;
create function app.api_sign_copy_filed(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$ select to_jsonb(app.sign_copy_filed((p ->> 'p_id')::uuid, p ->> 'p_key', p ->> 'p_sha256')) $$;
create function app.api_sign_copy_failed(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  select '{"ok": true}'::jsonb from (select app.sign_copy_failed((p ->> 'p_id')::uuid, p ->> 'p_error')) x $$;
create function app.api_sign_notices_take(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$ select app.sign_notices_take(coalesce((p ->> 'p_limit')::integer, 20)) $$;
create function app.api_sign_notices_sent(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  select '{"ok": true}'::jsonb from (select app.sign_notices_sent(array(select jsonb_array_elements_text(p -> 'p_ids'))::bigint[])) x $$;
create function app.api_sign_docs_chain_watch(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$ select to_jsonb(app.sign_docs_chain_watch()) $$;
create function app.api_sign_files_due(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$ select app.sign_files_due() $$;
create function app.api_sign_files_gone(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  select '{"ok": true}'::jsonb from (select app.sign_files_gone(array(select jsonb_array_elements_text(p -> 'p_ids'))::uuid[])) x $$;
insert into app.api_allow (name) values ('sign_page'), ('sign_page_file'), ('sign_sign'), ('sign_doc_untold'), ('sign_copies_take'), ('sign_copy_filed'), ('sign_copy_failed'), ('sign_notices_take'), ('sign_notices_sent'), ('sign_docs_chain_watch'), ('sign_files_due'), ('sign_files_gone');

insert into app.push_code (code, topic, urgent, why) select c, null, false, 'the link is private, so it goes by email only' from unnest(array['document_to_sign', 'document_reminder', 'document_signed', 'document_withdrawn']) c;

-- an address that bounced or complained gets nothing: the answer says so, and the page of the document shows it. The email is not
-- counted; a staff email that waits for the daily summary is.
select pg_temp.patch_fn('app.api_notify(jsonb)'::regprocedure, $o$      n := n + 1;$o$, $n$      if app.email_may_send(lower(r ->> 'to'), coalesce(r ->> 'category', 'transactional')) then n := n + 1; end if;$n$);
-- the link in these emails opens the document, so the outbox forgets it once the email is on its way
select pg_temp.patch_fn('app.api_outbox_result(jsonb)'::regprocedure, $o$      attempts = attempts +$o$, $n$      html = case when r ->> 'status' = 'sent' and template like 'document\_%' then '' else html end, body_text = case when r ->> 'status' = 'sent' and template like 'document\_%' then '' else body_text end,
      attempts = attempts +$n$);

-- a member's own copy of their data names the documents they signed or have to sign; a deleted account forgets the unsigned ones
select pg_temp.patch_fn('app.privacy_export(uuid)'::regprocedure, $o$    'made_at', now())$o$, $n$    'documents_to_sign', (select coalesce(jsonb_agg(jsonb_build_object('number', d.number, 'title', d.title, 'sent_at', d.sent_at, 'opened_at', s.opened_at, 'signed_at', s.signed_at, 'withdrawn_at', d.withdrawn_at) order by d.sent_at), '[]'::jsonb)
       from app.sign_doc_signer s join app.sign_doc d on d.id = s.doc_id where s.party_kind = 'account' and s.party_id = p_account and d.sent_at is not null),
    'made_at', now())$n$);
select pg_temp.patch_fn('app.account_erase(uuid)'::regprocedure, $o$  perform app.biz_claim_forget($o$, $n$  perform app.sign_doc_party_gone('account', p_account);
  perform app.sign_doc_party_gone('business', b.id) from app.source_business b where b.account_id = p_account;
  perform app.biz_claim_forget($n$);

-- the server reaches all of this through the two doors only
do $$ declare f regprocedure; t text; begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'app'::regnamespace and (p.proname like 'sign\_doc%' or p.proname like 'd\_sign\_%' or p.proname like 'api\_sign\_%'
      or p.proname in ('sign_sha', 'sign_evidence', 'sign_signer_json', 'sign_people', 'sign_people_find', 'sign_plain', 'sign_signers_set', 'sign_fields_check', 'sign_signer_link', 'sign_mail', 'sign_by_token', 'sign_page', 'sign_page_file', 'sign_sign',
        'sign_copies_take', 'sign_copy_filed', 'sign_copy_failed', 'sign_notices_take', 'sign_notices_sent', 'sign_files_due', 'sign_files_gone')) loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
  foreach t in array array['sign_doc', 'sign_doc_signer', 'sign_doc_mail', 'sign_doc_notice', 'sign_doc_signature'] loop execute format('revoke all on app.%I from public, anon, authenticated, service_role', t); end loop;
end $$;
update app.schema_marker set version = 214, applied_at = now();
